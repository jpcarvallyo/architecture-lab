import { create } from "zustand";
import { activityFromCommit, type ActivityEntry, type ActivityKind, type ActivitySource } from "../domain/activity";
import { applyCommand } from "../domain/commands";
import { cloneArchitecture, createNode, emptyArchitecture } from "../domain/architecture";
import type { Architecture, ArchitectureCommand, InterviewMode } from "../domain/types";
import { GENERIC_ASSISTANT_REPLY, runOfflineAssistant } from "../ai/assistant";
import {
  createCandidateAuthorization,
  planCandidateMutation,
  questionOrNegation,
} from "../ai/authorization";
import { executeToolBatch, type ToolSession } from "../ai/tool-executor";
import { suggestedPrompts } from "../domain/activity";
import { requestModelReply } from "../ai/companion-client";
import { sanitizeInterviewReply } from "../ai/interview-guard";
import {
  buildCompanionContext,
  interviewAssistanceReply,
  interviewMustNotAdvise,
  isExplicitMutation,
  isSimulationRequest,
  matchPublicTest,
  requestsAssistance,
  simulationEvidenceReply,
} from "../ai/policy";
import { formalInterviewLocked, modeSwitchRequiresAbandon } from "../session/attempt-lock";
import { gradeAttempt, type GradeReport, type Justification } from "../grading/grade";
import { evaluateScenarioTest, isCurrentEngineEvidence, type TestOutcome } from "../grading/evaluate";
import { architectureForExplanation, evidenceIdentity, freshnessFor, mergePublicRun, publicSimulationDiagnostic, restoreActiveResultId } from "../ui/workspace-evidence";
import { listAttempts, loadAttempt, saveModelOptIn, type AttemptRecord } from "../persistence/db";
import { enqueueAttemptWrite, flushAttemptWrites, flushPersistence } from "../persistence/attempt-persistence";
import { parseConceptPath } from "../concepts/routes";
import { getScenario } from "../scenarios/catalog";
import type { Scenario } from "../scenarios/types";
import { createId } from "../domain/ids";

export type LabView = "dashboard" | "workspace" | "progress" | "concepts" | "report";

function nextActivity(
  activity: ActivityEntry[],
  before: Architecture,
  after: Architecture,
  source: ActivitySource,
  kind: ActivityKind,
): ActivityEntry[] {
  const entry = activityFromCommit({ before, after, source, kind });
  return entry ? [...activity, entry] : activity;
}

const emptyJustification = (): Justification => ({
  requirements: "",
  constraints: "",
  choices: "",
  alternatives: "",
  tradeoffs: "",
  evidence: "",
  reconsider: "",
  unresolved: "",
});

interface LabState {
  view: LabView;
  theme: "dark" | "light";
  mode: InterviewMode;
  scenarioId: string | null;
  architecture: Architecture;
  past: Architecture[];
  future: Architecture[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  connectFromId: string | null;
  conversation: Array<{ role: "user" | "assistant"; text: string }>;
  activity: ActivityEntry[];
  results: TestOutcome[];
  previousResults: TestOutcome[];
  evidenceKeys: Record<string, string>;
  testedArchitectures: Record<string, Architecture>;
  activeResultId: string | null;
  justification: Justification;
  report: GradeReport | null;
  attemptId: string | null;
  startedAt: string | null;
  userMutations: number;
  assistantMutations: number;
  attempts: AttemptRecord[];
  hintLevel: number;
  paletteOpen: boolean;
  collapsed: Record<string, boolean>;
  seed: number;
  stateGeneration: number;
  requestEpoch: number;
  activeRequestId: string | null;
  cancelledRequestIds: string[];
  consumedAuthorizationIds: string[];
  assistantPending: boolean;
  interviewLocked: boolean;
  reviewUnlocked: boolean;
  assistance: "independent" | "assisted";
  forkedFromAttemptId: string | null;
  modelOptIn: boolean;
  tutorStep: number;
  setView: (view: LabView) => void;
  setTheme: (theme: "dark" | "light") => void;
  setMode: (mode: InterviewMode) => void;
  togglePanel: (panel: string) => void;
  setPaletteOpen: (open: boolean) => void;
  refreshAttempts: () => Promise<void>;
  startScenario: (scenarioId: string, mode: InterviewMode) => Promise<void>;
  startSandbox: () => void;
  restoreSession: () => Promise<void>;
  abandonToTutor: () => Promise<void>;
  setModelOptIn: (modelOptIn: boolean) => void;
  dispatch: (command: ArchitectureCommand, source?: "user" | "assistant") => string | null;
  undo: () => void;
  redo: () => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  beginConnect: (id: string | null) => void;
  runTest: (testId: string) => void;
  runAllPublicTests: () => void;
  selectResult: (testId: string) => void;
  askAssistant: (message: string) => Promise<void>;
  cancelActiveRequest: () => void;
  setJustificationField: (key: keyof Justification, value: string) => void;
  submit: () => Promise<void>;
  revealHint: () => void;
  persist: () => Promise<void>;
}

function scenarioOf(id: string | null): Scenario | null {
  return id ? getScenario(id) ?? null : null;
}

function toolSessionOf(state: LabState): ToolSession {
  return {
    attemptId: state.attemptId,
    mode: state.mode,
    interviewLocked: state.interviewLocked,
    reviewUnlocked: state.reviewUnlocked,
    stateGeneration: state.stateGeneration,
    requestEpoch: state.requestEpoch,
    activeRequestId: state.activeRequestId,
    cancelledRequestIds: state.cancelledRequestIds,
    architecture: state.architecture,
    past: state.past,
    future: state.future,
    scenario: scenarioOf(state.scenarioId),
    seed: state.seed,
    results: state.results,
    evidenceKeys: state.evidenceKeys,
    activity: state.activity,
    userMutations: state.userMutations,
    assistantMutations: state.assistantMutations,
    consumedAuthorizationIds: state.consumedAuthorizationIds,
    pendingProposal: null,
  };
}

function bindingOf(state: LabState, requestId: string) {
  return {
    attemptId: state.attemptId,
    mode: state.mode,
    interviewLocked: state.interviewLocked,
    reviewUnlocked: state.reviewUnlocked,
    stateGeneration: state.stateGeneration,
    requestId,
    cancelled: state.cancelledRequestIds.includes(requestId),
    requestEpoch: state.requestEpoch,
  };
}

function sessionMatches(
  state: Pick<LabState, "attemptId" | "mode" | "interviewLocked" | "reviewUnlocked">,
  origin: Pick<LabState, "attemptId" | "mode" | "interviewLocked" | "reviewUnlocked">,
): boolean {
  return state.attemptId === origin.attemptId
    && state.mode === origin.mode
    && state.interviewLocked === origin.interviewLocked
    && state.reviewUnlocked === origin.reviewUnlocked;
}

function restoredResultId(attempt: AttemptRecord): string | null {
  const scenario = getScenario(attempt.scenarioId);
  return restoreActiveResultId({
    savedId: attempt.activeResultId,
    results: attempt.results,
    publicTestIds: scenario?.publicTests.map((test) => test.id) ?? [],
    hiddenTestIds: scenario?.hiddenTests.map((test) => test.id) ?? [],
    reportPresent: Boolean(attempt.report),
  });
}

function captureAttempt(state: LabState, abandonedAt: string | null = null): AttemptRecord | null {
  if (!state.attemptId || !state.scenarioId || !state.startedAt) return null;
  return {
    id: state.attemptId,
    scenarioId: state.scenarioId,
    mode: state.mode,
    startedAt: state.startedAt,
    updatedAt: new Date().toISOString(),
    architecture: state.architecture,
    revisions: [...state.past, state.architecture],
    conversation: state.conversation,
    activity: state.activity,
    results: state.results,
    evidenceKeys: state.evidenceKeys,
    testedArchitectures: state.testedArchitectures,
    activeResultId: state.activeResultId,
    justification: state.justification,
    report: state.report,
    userMutations: state.userMutations,
    assistantMutations: state.assistantMutations,
    completedAt: state.report ? new Date().toISOString() : null,
    bestScore: state.report?.overall ?? null,
    interviewLocked: state.interviewLocked,
    abandonedAt,
    forkedFromAttemptId: state.forkedFromAttemptId,
    assistance: state.assistance,
    stateGeneration: state.stateGeneration,
    consumedAuthorizationIds: state.consumedAuthorizationIds,
  };
}

async function flushScenarioWrites(scenarioId: string): Promise<void> {
  const attempts = await listAttempts();
  await Promise.all(attempts.filter((attempt) => attempt.scenarioId === scenarioId).map((attempt) => flushAttemptWrites(attempt.id)));
}

function drillArchitecture(scenarioId: string): Architecture {
  const architecture = emptyArchitecture();
  const place = (type: Parameters<typeof createNode>[0], x: number, y: number) => {
    const node = createNode(type, { x, y });
    architecture.nodes.push(node);
    return node.id;
  };
  const link = (source: string, target: string) => {
    architecture.edges.push({
      id: `edge_${architecture.edges.length + 1}`,
      source,
      target,
      kind: "sync",
      label: "",
      boundary: "none",
    });
  };
  if (scenarioId === "document-processing") {
    const client = place("client", 40, 80);
    const worker = place("worker", 280, 80);
    const db = place("postgres", 520, 80);
    link(client, worker);
    link(worker, db);
  } else if (scenarioId === "campaign-generation") {
    const client = place("client", 40, 80);
    const agent = place("agent-harness", 260, 80);
    const llm = place("llm-provider", 500, 80);
    const tools = place("tool-execution", 500, 240);
    link(client, agent);
    link(agent, llm);
    link(agent, tools);
  } else {
    const browser = place("browser-client", 40, 80);
    const app = place("react-app", 260, 80);
    const store = place("global-store", 500, 80);
    link(browser, app);
    link(app, store);
  }
  architecture.revision = 1;
  return architecture;
}

export const useLabStore = create<LabState>((set, get) => ({
  view: typeof window !== "undefined" && parseConceptPath(window.location.pathname).kind !== "none" ? "concepts" : "dashboard",
  theme: "dark",
  mode: "guided",
  scenarioId: null,
  architecture: emptyArchitecture(),
  past: [],
  future: [],
  selectedNodeId: null,
  selectedEdgeId: null,
  connectFromId: null,
  conversation: [],
  activity: [],
  results: [],
  previousResults: [],
  evidenceKeys: {},
  testedArchitectures: {},
  activeResultId: null,
  justification: emptyJustification(),
  report: null,
  attemptId: null,
  startedAt: null,
  userMutations: 0,
  assistantMutations: 0,
  attempts: [],
  hintLevel: 0,
  paletteOpen: false,
  collapsed: {},
  seed: 42,
  stateGeneration: 0,
  requestEpoch: 0,
  activeRequestId: null,
  cancelledRequestIds: [],
  consumedAuthorizationIds: [],
  assistantPending: false,
  interviewLocked: false,
  reviewUnlocked: false,
  assistance: "assisted",
  forkedFromAttemptId: null,
  modelOptIn: false,
  tutorStep: 0,
  setView: (view) => set({ view }),
  setTheme: (theme) => set({ theme }),
  setMode: (mode) => {
    if (modeSwitchRequiresAbandon(get().interviewLocked, get().reviewUnlocked)) return;
    set({ mode });
  },
  setModelOptIn: (modelOptIn) => {
    set({ modelOptIn });
    void saveModelOptIn(modelOptIn);
  },
  togglePanel: (panel) => set({ collapsed: { ...get().collapsed, [panel]: !get().collapsed[panel] } }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  refreshAttempts: async () => set({ attempts: await listAttempts() }),
  startScenario: async (scenarioId, mode) => {
    const scenario = getScenario(scenarioId);
    if (!scenario) return;
    await flushScenarioWrites(scenarioId);
    const attempts = await listAttempts();
    const lockedInterview = attempts
      .filter((attempt) => attempt.scenarioId === scenarioId && formalInterviewLocked(attempt))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const existing = lockedInterview ?? attempts
      .filter((attempt) => attempt.scenarioId === scenarioId && attempt.mode === mode && !attempt.completedAt && !attempt.abandonedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (existing) {
      const fresh = (await loadAttempt(existing.id)) ?? existing;
      set({
        view: "workspace",
        mode: fresh.mode,
        scenarioId,
        architecture: fresh.architecture,
        past: [],
        future: [],
        conversation: fresh.conversation,
        activity: fresh.activity ?? [],
        results: fresh.results,
        previousResults: [],
        activeResultId: restoredResultId(fresh),
        evidenceKeys: fresh.evidenceKeys ?? {},
        testedArchitectures: fresh.testedArchitectures ?? {},
        justification: fresh.justification ?? emptyJustification(),
        report: fresh.report,
        attemptId: fresh.id,
        startedAt: fresh.startedAt,
        userMutations: fresh.userMutations,
        assistantMutations: fresh.assistantMutations,
        selectedNodeId: null,
        hintLevel: 0,
        interviewLocked: formalInterviewLocked(fresh),
        reviewUnlocked: Boolean(fresh.report),
        assistance: fresh.assistance ?? (fresh.mode === "interview" ? "independent" : "assisted"),
        forkedFromAttemptId: fresh.forkedFromAttemptId ?? null,
        tutorStep: 0,
        stateGeneration: fresh.stateGeneration ?? 0,
        consumedAuthorizationIds: fresh.consumedAuthorizationIds ?? [],
        requestEpoch: get().requestEpoch + 1,
        activeRequestId: null,
        cancelledRequestIds: [],
        assistantPending: false,
      });
      return;
    }
    const architecture = mode === "drill" ? drillArchitecture(scenarioId) : (scenario.starterArchitecture ?? emptyArchitecture());
    set({
      view: "workspace",
      mode,
      scenarioId,
      architecture,
      past: [],
      future: [],
      conversation: [],
      activity: [],
      results: [],
      previousResults: [],
      activeResultId: null,
      evidenceKeys: {},
      testedArchitectures: {},
      justification: emptyJustification(),
      report: null,
      attemptId: createId("attempt"),
      startedAt: new Date().toISOString(),
      userMutations: 0,
      assistantMutations: 0,
      selectedNodeId: null,
      hintLevel: 0,
      interviewLocked: mode === "interview",
      reviewUnlocked: false,
      assistance: mode === "interview" ? "independent" : "assisted",
      forkedFromAttemptId: null,
      tutorStep: 0,
      stateGeneration: 0,
      consumedAuthorizationIds: [],
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      assistantPending: false,
    });
    await get().persist();
  },
  startSandbox: () =>
    set({
      view: "workspace",
      mode: "sandbox",
      scenarioId: null,
      architecture: emptyArchitecture(),
      past: [],
      future: [],
      conversation: [],
      activity: [],
      results: [],
      previousResults: [],
      activeResultId: null,
      evidenceKeys: {},
      testedArchitectures: {},
      report: null,
      attemptId: createId("attempt"),
      startedAt: new Date().toISOString(),
      justification: emptyJustification(),
      interviewLocked: false,
      reviewUnlocked: false,
      assistance: "assisted",
      forkedFromAttemptId: null,
      tutorStep: 0,
      stateGeneration: 0,
      consumedAuthorizationIds: [],
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      assistantPending: false,
    }),
  restoreSession: async () => {
    await flushPersistence();
    const attempts = await listAttempts();
    const open = attempts
      .filter((attempt) => formalInterviewLocked(attempt))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      ?? attempts
        .filter((attempt) => !attempt.completedAt && !attempt.abandonedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (!open) return;
    const conceptRoute = typeof window !== "undefined" && window.location.pathname.startsWith("/concepts");
    set({
      view: conceptRoute ? "concepts" : (open.report ? "report" : "workspace"),
      mode: open.mode,
      scenarioId: open.scenarioId,
      architecture: open.architecture,
      conversation: open.conversation,
      activity: open.activity ?? [],
      results: open.results,
      previousResults: [],
      activeResultId: restoredResultId(open),
      evidenceKeys: open.evidenceKeys ?? {},
      testedArchitectures: open.testedArchitectures ?? {},
      justification: open.justification ?? emptyJustification(),
      report: open.report,
      attemptId: open.id,
      startedAt: open.startedAt,
      userMutations: open.userMutations,
      assistantMutations: open.assistantMutations,
      interviewLocked: formalInterviewLocked(open),
      reviewUnlocked: Boolean(open.report),
      past: [],
      future: [],
      tutorStep: 0,
      assistance: open.assistance ?? (open.mode === "interview" ? "independent" : "assisted"),
      forkedFromAttemptId: open.forkedFromAttemptId ?? null,
      stateGeneration: open.stateGeneration ?? 0,
      consumedAuthorizationIds: open.consumedAuthorizationIds ?? [],
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      assistantPending: false,
    });
  },
  abandonToTutor: async () => {
    const state = get();
    if (!state.interviewLocked || !state.attemptId || !state.scenarioId) return;
    const abandoned = captureAttempt(state, new Date().toISOString());
    set({
      mode: "tutor",
      interviewLocked: false,
      reviewUnlocked: false,
      assistance: "assisted",
      forkedFromAttemptId: state.attemptId,
      attemptId: createId("attempt"),
      startedAt: new Date().toISOString(),
      conversation: [],
      activity: [],
      past: [],
      future: [],
      report: null,
      previousResults: [],
      activeResultId: null,
      evidenceKeys: {},
      testedArchitectures: {},
      userMutations: 0,
      assistantMutations: 0,
      tutorStep: 0,
      stateGeneration: 0,
      consumedAuthorizationIds: [],
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      assistantPending: false,
    });
    const tutorPersist = get().persist();
    if (abandoned) await enqueueAttemptWrite({ ...abandoned, interviewLocked: true });
    await tutorPersist;
  },
  dispatch: (command, source = "user") => {
    const current = get().architecture;
    const result = applyCommand(current, command);
    if (!result.ok) return result.error ?? "Command failed";
    if (result.architecture === current) return null;
    const layoutOnly = command.type === "move_component" || command.type === "layout_diagram";
    set({
      past: [...get().past, current],
      future: [],
      architecture: result.architecture,
      activity: nextActivity(get().activity, current, result.architecture, source === "assistant" ? "assistant" : "candidate", "mutation"),
      userMutations: get().userMutations + (source === "user" && !layoutOnly ? 1 : 0),
      assistantMutations: get().assistantMutations + (source === "assistant" ? 1 : 0),
      selectedNodeId: result.createdId && command.type === "add_component" ? result.createdId : get().selectedNodeId,
      stateGeneration: get().stateGeneration + 1,
    });
    void get().persist();
    return null;
  },
  undo: () => {
    const previous = get().past.at(-1);
    if (!previous) return;
    set({
      architecture: previous,
      activity: nextActivity(get().activity, get().architecture, previous, "candidate", "undo"),
      past: get().past.slice(0, -1),
      future: [get().architecture, ...get().future],
      stateGeneration: get().stateGeneration + 1,
    });
    void get().persist();
  },
  redo: () => {
    const next = get().future[0];
    if (!next) return;
    set({
      architecture: next,
      activity: nextActivity(get().activity, get().architecture, next, "candidate", "redo"),
      future: get().future.slice(1),
      past: [...get().past, get().architecture],
      stateGeneration: get().stateGeneration + 1,
    });
    void get().persist();
  },
  selectNode: (selectedNodeId) => set({ selectedNodeId, selectedEdgeId: null }),
  selectEdge: (selectedEdgeId) => set({ selectedEdgeId, selectedNodeId: null }),
  beginConnect: (connectFromId) => set({ connectFromId }),
  runTest: (testId) => {
    const scenario = scenarioOf(get().scenarioId);
    if (!scenario) return;
    const test = [...scenario.publicTests, ...scenario.hiddenTests].find((item) => item.id === testId);
    if (!test) return;
    if (test.visibility === "hidden" && !get().report) return;
    const outcome = evaluateScenarioTest(scenario, get().architecture, test, get().seed);
    set({
      previousResults: get().results,
      results: [...get().results.filter((result) => result.testId !== testId), outcome],
      evidenceKeys: { ...get().evidenceKeys, [testId]: evidenceIdentity(get().architecture, testId, get().seed, scenario.id) },
      testedArchitectures: { ...get().testedArchitectures, [testId]: cloneArchitecture(get().architecture) },
      activeResultId: outcome.testId,
    });
    void get().persist();
  },
  runAllPublicTests: () => {
    const scenario = scenarioOf(get().scenarioId);
    if (!scenario) return;
    const architecture = get().architecture;
    const seed = get().seed;
    const fresh = scenario.publicTests.map((test) => evaluateScenarioTest(scenario, architecture, test, seed));
    const merged = mergePublicRun(get().results, fresh);
    const evidenceKeys = { ...get().evidenceKeys };
    for (const test of scenario.publicTests) {
      evidenceKeys[test.id] = evidenceIdentity(architecture, test.id, seed, scenario.id);
    }
    const testedArchitectures = { ...get().testedArchitectures };
    for (const test of scenario.publicTests) {
      testedArchitectures[test.id] = cloneArchitecture(architecture);
    }
    set({ ...merged, evidenceKeys, testedArchitectures });
    void get().persist();
  },
  selectResult: (testId) => {
    set({ activeResultId: testId });
    void get().persist();
  },
  askAssistant: async (message) => {
    const state = get();
    const requestId = createId("req");
    const origin = {
      attemptId: state.attemptId,
      mode: state.mode,
      interviewLocked: state.interviewLocked,
      reviewUnlocked: state.reviewUnlocked,
      requestEpoch: state.requestEpoch,
    };
    const scenario = scenarioOf(state.scenarioId);
    const interviewLocked = state.interviewLocked && !state.reviewUnlocked;
    set({ activeRequestId: requestId, assistantPending: true });
    const requestStillCurrent = () => {
      const latest = get();
      return sessionMatches(latest, origin)
        && latest.requestEpoch === origin.requestEpoch
        && !latest.cancelledRequestIds.includes(requestId);
    };
    const finish = (reply: string) => {
      if (!requestStillCurrent()) return;
      const latest = get();
      const stillLocked = latest.interviewLocked && !latest.reviewUnlocked;
      let safeReply = stillLocked ? sanitizeInterviewReply(reply, interviewAssistanceReply(scenarioOf(latest.scenarioId))) : reply;
      if (stillLocked) {
        const blocked = safeReply.match(/^(.+ cannot connect to [^.]+)\./);
        if (blocked) safeReply = `${blocked[1]}.`;
      }
      const previousAssistant = [...latest.conversation].reverse().find((turn) => turn.role === "assistant")?.text;
      if (safeReply === GENERIC_ASSISTANT_REPLY && previousAssistant === GENERIC_ASSISTANT_REPLY) {
        const selectedLabel = latest.architecture.nodes.find((node) => node.id === latest.selectedNodeId)?.label ?? null;
        const prompts = suggestedPrompts({
          mode: latest.mode,
          interviewLocked: stillLocked,
          scenario: scenarioOf(latest.scenarioId),
          selectedLabel,
        });
        safeReply = `Try one of these: ${prompts.join("; ")}`;
      }
      const tutorHelp = !stillLocked && (requestsAssistance(message) || /hint|explain|why|stuck/i.test(message));
      set({
        conversation: [...latest.conversation, { role: "user", text: message }, { role: "assistant", text: safeReply }],
        tutorStep: tutorHelp ? latest.tutorStep + 1 : latest.tutorStep,
        assistantPending: latest.activeRequestId === requestId ? false : latest.assistantPending,
        activeRequestId: latest.activeRequestId === requestId ? null : latest.activeRequestId,
      });
      void get().persist();
    };

    const planned = planCandidateMutation(message, state.architecture, state.mode);
    if (planned.kind === "clarify") {
      finish(planned.reply);
      return;
    }
    if (planned.kind === "mutate") {
      const current = get();
      if (!current.attemptId || !requestStillCurrent()) {
        finish("Name the exact change again after the session is ready. I did not change the design.");
        return;
      }
      const authorization = createCandidateAuthorization({
        attemptId: current.attemptId,
        stateGeneration: current.stateGeneration,
        source: "candidate-command",
        mode: current.mode,
        operations: planned.operations,
      });
      const executed = executeToolBatch(toolSessionOf({ ...current, activeRequestId: requestId }), {
        caller: "offline",
        binding: bindingOf({ ...current, activeRequestId: requestId }, requestId),
        authorization,
        calls: planned.calls,
        activeRequestId: requestId,
      });
      if (executed.ok) {
        const created = executed.session.architecture.nodes.find((node) => !current.architecture.nodes.some((item) => item.id === node.id));
        set({
          architecture: executed.session.architecture,
          past: executed.session.past,
          future: executed.session.future,
          activity: executed.session.activity,
          userMutations: executed.session.userMutations,
          assistantMutations: executed.session.assistantMutations,
          stateGeneration: executed.session.stateGeneration,
          consumedAuthorizationIds: executed.session.consumedAuthorizationIds,
          selectedNodeId: created?.id ?? current.selectedNodeId,
        });
        finish(planned.reply);
      } else {
        finish(executed.error);
      }
      return;
    }
    if (
      interviewLocked
      && !questionOrNegation(message)
      && (isExplicitMutation(message) || /\b(connect|remove|delete)\b/i.test(message))
    ) {
      finish('The change was not exact. Use "Add <component>", "Connect <component> to <component>", "Remove <component>", or "Set 4 replicas on <component>".');
      return;
    }

    if (isSimulationRequest(message)) {
      const test = matchPublicTest(scenario, message) ?? (scenario && /public|peak|normal|failure/i.test(message) ? scenario.publicTests[0] : null);
      if (test) get().runTest(test.id);
      if (!requestStillCurrent()) return;
      const latest = get().results.find((result) => result.testId === test?.id) ?? null;
      const reply = simulationEvidenceReply(
        latest
          ? {
              name: latest.name,
              passed: latest.passed,
              throughput: latest.simulation?.throughput ?? null,
              p95Ms: latest.simulation?.p95Ms ?? null,
              errorRate: latest.simulation?.errorRate ?? null,
              diagnostic: publicSimulationDiagnostic(latest.simulation, latest.diagnostics, interviewLocked),
              failedChecks: latest.checks.filter((check) => !check.passed).map((check) => check.label),
            }
          : null,
      );
      finish(reply);
      return;
    }
    const reviewResults = state.reviewUnlocked && state.report
      ? [...state.results, ...state.report.hiddenResults.filter((result) => !state.results.some((item) => item.testId === result.testId))]
      : state.results;
    const explained = [...reviewResults].reverse().find((result) => result.visibility !== "hidden" || state.reviewUnlocked);
    const explainedCurrent = explained
      ? freshnessFor(explained.testId, state.evidenceKeys, state.architecture, state.seed, state.scenarioId ?? "", explained, scenario) === "current"
      : false;
    const offline = runOfflineAssistant({
      message,
      architecture: state.architecture,
      scenario,
      mode: state.mode,
      reviewUnlocked: state.reviewUnlocked,
      tutorStep: state.tutorStep,
      results: reviewResults,
      testedArchitecture: architectureForExplanation(
        state.architecture,
        explained ? state.testedArchitectures[explained.testId] : undefined,
        explainedCurrent,
      ),
    });
    const commandHandled = offline.mutations > 0
      || /^(add|connect|remove|set|increase)\b/i.test(message.trim())
      || /requirements|what does the prompt require|^inspect\b|list .*components|does this design make sense/i.test(message.trim());
    const interviewAdvice = interviewLocked && (requestsAssistance(message) || interviewMustNotAdvise(message));
    let reply = offline.reply;
    const changed = offline.architecture.revision !== state.architecture.revision;
    if (changed && questionOrNegation(message)) {
      reply = interviewLocked
        ? interviewAssistanceReply(scenario)
        : GENERIC_ASSISTANT_REPLY;
    } else if (changed) {
      const current = get();
      if (sessionMatches(current, origin) && current.architecture.revision === state.architecture.revision) {
        set({
          architecture: offline.architecture,
          activity: nextActivity(current.activity, state.architecture, offline.architecture, "assistant", "mutation"),
          past: [...current.past, state.architecture],
          assistantMutations: current.assistantMutations + offline.mutations,
          future: [],
          stateGeneration: current.stateGeneration + 1,
        });
        void get().persist();
      } else if (sessionMatches(current, origin)) {
        reply = "The architecture changed before that edit could be applied. I left the current graph in place.";
      }
    }
    if (!commandHandled && !interviewAdvice && state.modelOptIn) {
      const modeled = await requestModelReply({
        message,
        history: state.conversation,
        context: buildCompanionContext({
          mode: state.mode,
          reviewUnlocked: state.reviewUnlocked,
          scenario,
          architecture: state.architecture,
          recentDecisions: state.conversation.filter((turn) => turn.role === "user").map((turn) => turn.text),
          results: reviewResults,
        }),
      });
      if (!requestStillCurrent()) return;
      if (modeled) reply = modeled;
    }
    finish(reply);
  },
  cancelActiveRequest: () => {
    const requestId = get().activeRequestId;
    if (!requestId) return;
    set({
      cancelledRequestIds: [...get().cancelledRequestIds, requestId],
      activeRequestId: null,
      assistantPending: false,
    });
  },
  setJustificationField: (key, value) => set({ justification: { ...get().justification, [key]: value } }),
  submit: async () => {
    const scenario = scenarioOf(get().scenarioId);
    if (!scenario) return;
    const architecture = get().architecture;
    const seed = get().seed;
    const evidenceKeys = { ...get().evidenceKeys };
    const publicResults = scenario.publicTests.map((test) => {
      const existing = get().results.find((result) => result.testId === test.id && result.visibility === "public");
      const current = existing
        && isCurrentEngineEvidence(existing)
        && freshnessFor(test.id, evidenceKeys, architecture, seed, scenario.id, existing, scenario) === "current";
      if (current && existing) return existing;
      const fresh = evaluateScenarioTest(scenario, architecture, test, seed);
      evidenceKeys[test.id] = evidenceIdentity(architecture, test.id, seed, scenario.id);
      return fresh;
    });
    const report = gradeAttempt({
      scenario,
      architecture: get().architecture,
      justification: get().justification,
      publicResults,
      userMutations: get().userMutations,
      assistantMutations: get().assistantMutations,
      seed: get().seed,
      assistance: get().assistance,
      mode: get().mode,
    });
    const testedArchitectures = { ...get().testedArchitectures };
    for (const result of [...publicResults, ...report.hiddenResults]) {
      testedArchitectures[result.testId] = cloneArchitecture(architecture);
    }
    set({
      report,
      results: [...publicResults, ...report.hiddenResults],
      evidenceKeys,
      testedArchitectures,
      view: "report",
      reviewUnlocked: true,
      interviewLocked: false,
    });
    await get().persist();
  },
  revealHint: () => set({ hintLevel: get().hintLevel + 1 }),
  persist: async () => {
    const record = captureAttempt(get());
    if (!record) return;
    await enqueueAttemptWrite(record);
    set({ attempts: await listAttempts() });
  },
}));
