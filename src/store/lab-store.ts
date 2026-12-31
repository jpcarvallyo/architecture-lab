import { create } from "zustand";
import { activityFromCommit, type ActivityEntry, type ActivityKind, type ActivitySource } from "../domain/activity";
import { applyCommand } from "../domain/commands";
import { createNode, emptyArchitecture } from "../domain/architecture";
import type { Architecture, ArchitectureCommand, InterviewMode } from "../domain/types";
import { runOfflineAssistant } from "../ai/assistant";
import { createCandidateAuthorization, planCandidateMutation } from "../ai/authorization";
import { requestModelReply } from "../ai/companion-client";
import { sanitizeInterviewReply } from "../ai/interview-guard";
import {
  buildCompanionContext,
  interviewAssistanceReply,
  interviewMustNotAdvise,
  isSimulationRequest,
  matchPublicTest,
  requestsAssistance,
  simulationEvidenceReply,
} from "../ai/policy";
import {
  executeToolBatch,
  type RequestBinding,
  type ToolSession,
} from "../ai/tool-executor";
import { formalInterviewLocked, modeSwitchRequiresAbandon } from "../session/attempt-lock";
import { gradeAttempt, type GradeReport, type Justification } from "../grading/grade";
import { type TestOutcome } from "../grading/evaluate";
import {
  bindTestOutcome,
  evaluateBoundTest,
  findScenarioTest,
  resultIsStale,
  selectPublicResultsForGrade,
} from "../grading/result-identity";
import { listAttempts, loadAttempt, saveModelOptIn, type AttemptRecord } from "../persistence/db";
import { enqueueAttemptWrite, flushAttemptWrites, flushPersistence } from "../persistence/attempt-persistence";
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
  interviewLocked: boolean;
  reviewUnlocked: boolean;
  assistance: "independent" | "assisted";
  forkedFromAttemptId: string | null;
  modelOptIn: boolean;
  tutorStep: number;
  stateGeneration: number;
  requestEpoch: number;
  activeRequestId: string | null;
  cancelledRequestIds: string[];
  consumedAuthorizationIds: string[];
  assistantPending: boolean;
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

function sessionMatches(
  state: Pick<LabState, "attemptId" | "mode" | "interviewLocked" | "reviewUnlocked">,
  origin: Pick<LabState, "attemptId" | "mode" | "interviewLocked" | "reviewUnlocked">,
): boolean {
  return state.attemptId === origin.attemptId
    && state.mode === origin.mode
    && state.interviewLocked === origin.interviewLocked
    && state.reviewUnlocked === origin.reviewUnlocked;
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

function toolSessionOf(state: LabState): ToolSession {
  return {
    attemptId: state.attemptId,
    mode: state.mode,
    interviewLocked: state.interviewLocked,
    reviewUnlocked: state.reviewUnlocked,
    stateGeneration: state.stateGeneration,
    requestEpoch: state.requestEpoch,
    activeRequestId: state.activeRequestId,
    architecture: state.architecture,
    past: state.past,
    future: state.future,
    scenario: scenarioOf(state.scenarioId),
    seed: state.seed,
    results: state.results,
    activity: state.activity,
    userMutations: state.userMutations,
    assistantMutations: state.assistantMutations,
    consumedAuthorizationIds: state.consumedAuthorizationIds,
    pendingProposal: null,
  };
}

function bindingOf(state: LabState, requestId: string): RequestBinding {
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

function applyToolSession(session: ToolSession): Partial<LabState> {
  return {
    architecture: session.architecture,
    past: session.past,
    future: session.future,
    stateGeneration: session.stateGeneration,
    results: session.results,
    activity: session.activity,
    userMutations: session.userMutations,
    assistantMutations: session.assistantMutations,
    consumedAuthorizationIds: session.consumedAuthorizationIds,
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
  view: "dashboard",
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
  interviewLocked: false,
  reviewUnlocked: false,
  assistance: "assisted",
  forkedFromAttemptId: null,
  modelOptIn: false,
  tutorStep: 0,
  stateGeneration: 0,
  requestEpoch: 0,
  activeRequestId: null,
  cancelledRequestIds: [],
  consumedAuthorizationIds: [],
  assistantPending: false,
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
        requestEpoch: get().requestEpoch + 1,
        activeRequestId: null,
        cancelledRequestIds: [],
        consumedAuthorizationIds: fresh.consumedAuthorizationIds ?? [],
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
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      consumedAuthorizationIds: [],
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
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      consumedAuthorizationIds: [],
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
    set({
      view: open.report ? "report" : "workspace",
      mode: open.mode,
      scenarioId: open.scenarioId,
      architecture: open.architecture,
      conversation: open.conversation,
      activity: open.activity ?? [],
      results: open.results,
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
      requestEpoch: get().requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      consumedAuthorizationIds: open.consumedAuthorizationIds ?? [],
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
      userMutations: 0,
      assistantMutations: 0,
      tutorStep: 0,
      stateGeneration: 0,
      requestEpoch: state.requestEpoch + 1,
      activeRequestId: null,
      cancelledRequestIds: [],
      consumedAuthorizationIds: [],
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
      stateGeneration: get().stateGeneration + 1,
      activity: nextActivity(get().activity, current, result.architecture, source === "assistant" ? "assistant" : "candidate", "mutation"),
      userMutations: get().userMutations + (source === "user" && !layoutOnly ? 1 : 0),
      assistantMutations: get().assistantMutations + (source === "assistant" ? 1 : 0),
      selectedNodeId: result.createdId && command.type === "add_component" ? result.createdId : get().selectedNodeId,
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
    if (test.visibility === "hidden" && !get().reviewUnlocked) return;
    const outcome = evaluateBoundTest(scenario, get().architecture, test, get().seed, get().stateGeneration);
    set({
      previousResults: get().results,
      results: [...get().results.filter((result) => result.testId !== testId), outcome],
      activeResultId: outcome.testId,
    });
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
    set({ activeRequestId: requestId, assistantPending: true });
    const scenario = scenarioOf(state.scenarioId);
    const interviewLocked = state.interviewLocked && !state.reviewUnlocked;
    const finish = (reply: string) => {
      const latest = get();
      if (!sessionMatches(latest, origin) || latest.requestEpoch !== origin.requestEpoch) return;
      if (latest.cancelledRequestIds.includes(requestId)) return;
      const stillLocked = latest.interviewLocked && !latest.reviewUnlocked;
      const safeReply = stillLocked ? sanitizeInterviewReply(reply, interviewAssistanceReply(scenarioOf(latest.scenarioId))) : reply;
      const tutorHelp = !stillLocked && (requestsAssistance(message) || /hint|explain|why|stuck/i.test(message));
      set({
        conversation: [...latest.conversation, { role: "user", text: message }, { role: "assistant", text: safeReply }],
        tutorStep: tutorHelp ? latest.tutorStep + 1 : latest.tutorStep,
        assistantPending: latest.activeRequestId === requestId ? false : latest.assistantPending,
        activeRequestId: latest.activeRequestId === requestId ? null : latest.activeRequestId,
      });
      void get().persist();
    };

    if (isSimulationRequest(message)) {
      const namedHidden = scenario?.hiddenTests.find((test) => message.toLowerCase().includes(test.name.toLowerCase()) || message.toLowerCase().includes(test.id));
      const test = namedHidden ? null : (matchPublicTest(scenario, message) ?? (scenario && /public|peak|normal|failure/i.test(message) ? scenario.publicTests[0] : null));
      if (test && state.attemptId) {
        const current = get();
        const authorization = createCandidateAuthorization({
          attemptId: current.attemptId!,
          stateGeneration: current.stateGeneration,
          source: "candidate-command",
          mode: current.mode,
          operations: [{ tool: "run_simulation", targets: [], parameters: { testId: test.id } }],
        });
        const executed = executeToolBatch(toolSessionOf(current), {
          caller: "offline",
          binding: bindingOf(current, requestId),
          authorization,
          calls: [{ name: "run_simulation", args: { testId: test.id } }],
          activeRequestId: requestId,
        });
        if (executed.ok) {
          set({
            ...applyToolSession(executed.session),
            previousResults: current.results,
            activeResultId: test.id,
          });
        }
      }
      if (!sessionMatches(get(), origin) || get().requestEpoch !== origin.requestEpoch) return;
      const latest = get().results.find((result) => result.testId === test?.id) ?? null;
      finish(simulationEvidenceReply(
        latest
          ? {
              name: latest.name,
              passed: latest.passed,
              throughput: latest.simulation.throughput,
              p95Ms: latest.simulation.p95Ms,
              errorRate: latest.simulation.errorRate,
              failedChecks: latest.checks.filter((check) => !check.passed).map((check) => check.label),
            }
          : null,
      ));
      return;
    }

    const planned = planCandidateMutation(message, state.architecture, state.mode);
    if (planned.kind === "clarify") {
      finish(planned.reply);
      return;
    }
    if (planned.kind === "mutate" && state.attemptId) {
      const current = get();
      const authorization = createCandidateAuthorization({
        attemptId: current.attemptId!,
        stateGeneration: current.stateGeneration,
        source: "candidate-command",
        mode: current.mode,
        operations: planned.operations,
      });
      const executed = executeToolBatch(toolSessionOf(current), {
        caller: "offline",
        binding: bindingOf(current, requestId),
        authorization,
        calls: planned.calls,
        activeRequestId: requestId,
      });
      if (executed.ok) {
        set(applyToolSession(executed.session));
        finish(planned.reply);
      } else {
        finish(executed.error);
      }
      return;
    }

    const identity = {
      scenarioId: state.scenarioId,
      seed: state.seed,
      architecture: state.architecture,
      stateGeneration: state.stateGeneration,
      scenario,
    };
    const currentResults = state.results.filter((result) => !resultIsStale(result, identity));
    const reviewResults = state.reviewUnlocked && state.report
      ? [...currentResults, ...state.report.hiddenResults.filter((result) => !currentResults.some((item) => item.testId === result.testId) && !resultIsStale(result, identity))]
      : currentResults;
    const offline = runOfflineAssistant({
      message,
      architecture: state.architecture,
      scenario,
      mode: state.mode,
      reviewUnlocked: state.reviewUnlocked,
      tutorStep: state.tutorStep,
      results: reviewResults,
    });
    const commandHandled = /^(add|connect|remove|set|increase)\b/i.test(message.trim()) || /requirements|inspect architecture|list .*components/i.test(message);
    const interviewAdvice = interviewLocked && (requestsAssistance(message) || interviewMustNotAdvise(message));
    let reply = offline.reply;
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
          seed: state.seed,
          stateGeneration: state.stateGeneration,
        }),
      });
      if (!sessionMatches(get(), origin) || get().requestEpoch !== origin.requestEpoch) return;
      if (get().cancelledRequestIds.includes(requestId)) return;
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
    const state = get();
    const publicResults = selectPublicResultsForGrade({
      scenarioId: scenario.id,
      seed: state.seed,
      architecture: state.architecture,
      stateGeneration: state.stateGeneration,
      scenario,
    }, scenario, state.results);
    const report = gradeAttempt({
      scenario,
      architecture: state.architecture,
      justification: state.justification,
      publicResults,
      userMutations: state.userMutations,
      assistantMutations: state.assistantMutations,
      seed: state.seed,
      assistance: state.assistance,
      mode: state.mode,
    });
    const hiddenResults = report.hiddenResults.map((result) => {
      const test = findScenarioTest(scenario, result.testId);
      return test
        ? bindTestOutcome(result, {
            scenario,
            test,
            architecture: state.architecture,
            seed: state.seed,
            stateGeneration: state.stateGeneration,
          })
        : result;
    });
    set({
      report: { ...report, hiddenResults },
      results: [...publicResults, ...hiddenResults],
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
