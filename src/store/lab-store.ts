import { create } from "zustand";
import { applyCommand } from "../domain/commands";
import { createNode, emptyArchitecture } from "../domain/architecture";
import type { Architecture, ArchitectureCommand, InterviewMode } from "../domain/types";
import { runOfflineAssistant } from "../ai/assistant";
import { gradeAttempt, type GradeReport, type Justification } from "../grading/grade";
import { evaluateScenarioTest, type TestOutcome } from "../grading/evaluate";
import { latestAttemptForScenario, listAttempts, saveAttempt, type AttemptRecord } from "../persistence/db";
import { getScenario } from "../scenarios/catalog";
import type { Scenario } from "../scenarios/types";
import { createId } from "../domain/ids";

export type LabView = "dashboard" | "workspace" | "progress" | "concepts" | "report";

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
  setView: (view: LabView) => void;
  setTheme: (theme: "dark" | "light") => void;
  setMode: (mode: InterviewMode) => void;
  togglePanel: (panel: string) => void;
  setPaletteOpen: (open: boolean) => void;
  refreshAttempts: () => Promise<void>;
  startScenario: (scenarioId: string, mode: InterviewMode) => Promise<void>;
  startSandbox: () => void;
  dispatch: (command: ArchitectureCommand, source?: "user" | "assistant") => string | null;
  undo: () => void;
  redo: () => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  beginConnect: (id: string | null) => void;
  runTest: (testId: string) => void;
  askAssistant: (message: string) => void;
  setJustificationField: (key: keyof Justification, value: string) => void;
  submit: () => Promise<void>;
  revealHint: () => void;
  persist: () => Promise<void>;
}

function scenarioOf(id: string | null): Scenario | null {
  return id ? getScenario(id) ?? null : null;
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
  setView: (view) => set({ view }),
  setTheme: (theme) => set({ theme }),
  setMode: (mode) => set({ mode }),
  togglePanel: (panel) => set({ collapsed: { ...get().collapsed, [panel]: !get().collapsed[panel] } }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  refreshAttempts: async () => set({ attempts: await listAttempts() }),
  startScenario: async (scenarioId, mode) => {
    const scenario = getScenario(scenarioId);
    if (!scenario) return;
    const existing = await latestAttemptForScenario(scenarioId);
    if (existing && !existing.completedAt) {
      set({
        view: "workspace",
        mode: existing.mode,
        scenarioId,
        architecture: existing.architecture,
        past: [],
        future: [],
        conversation: existing.conversation,
        results: existing.results,
        justification: existing.justification ?? emptyJustification(),
        report: existing.report,
        attemptId: existing.id,
        startedAt: existing.startedAt,
        userMutations: existing.userMutations,
        assistantMutations: existing.assistantMutations,
        selectedNodeId: null,
        hintLevel: 0,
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
      results: [],
      report: null,
      attemptId: createId("attempt"),
      startedAt: new Date().toISOString(),
      justification: emptyJustification(),
    }),
  dispatch: (command, source = "user") => {
    const current = get().architecture;
    const result = applyCommand(current, command);
    if (!result.ok) return result.error ?? "Command failed";
    set({
      past: [...get().past, current],
      future: [],
      architecture: result.architecture,
      userMutations: get().userMutations + (source === "user" && command.type !== "move_component" ? 1 : 0),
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
      past: get().past.slice(0, -1),
      future: [get().architecture, ...get().future],
    });
    void get().persist();
  },
  redo: () => {
    const next = get().future[0];
    if (!next) return;
    set({
      architecture: next,
      future: get().future.slice(1),
      past: [...get().past, get().architecture],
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
      activeResultId: outcome.testId,
    });
    void get().persist();
  },
  askAssistant: (message) => {
    const turn = runOfflineAssistant({
      message,
      architecture: get().architecture,
      scenario: scenarioOf(get().scenarioId),
      mode: get().mode,
    });
    const changed = turn.architecture.revision !== get().architecture.revision;
    set({
      conversation: [...get().conversation, { role: "user", text: message }, { role: "assistant", text: turn.reply }],
      architecture: turn.architecture,
      past: changed ? [...get().past, get().architecture] : get().past,
      assistantMutations: get().assistantMutations + turn.mutations,
      future: changed ? [] : get().future,
    });
    void get().persist();
  },
  setJustificationField: (key, value) => set({ justification: { ...get().justification, [key]: value } }),
  submit: async () => {
    const scenario = scenarioOf(get().scenarioId);
    if (!scenario) return;
    const publicResults = scenario.publicTests.map((test) => {
      const existing = get().results.find((result) => result.testId === test.id);
      return existing ?? evaluateScenarioTest(scenario, get().architecture, test, get().seed);
    });
    const report = gradeAttempt({
      scenario,
      architecture: get().architecture,
      justification: get().justification,
      publicResults,
      userMutations: get().userMutations,
      assistantMutations: get().assistantMutations,
      seed: get().seed,
    });
    set({ report, results: publicResults, view: "report" });
    await get().persist();
  },
  revealHint: () => set({ hintLevel: get().hintLevel + 1 }),
  persist: async () => {
    const state = get();
    if (!state.attemptId || !state.scenarioId || !state.startedAt) return;
    const record: AttemptRecord = {
      id: state.attemptId,
      scenarioId: state.scenarioId,
      mode: state.mode,
      startedAt: state.startedAt,
      updatedAt: new Date().toISOString(),
      architecture: state.architecture,
      revisions: [...state.past, state.architecture],
      conversation: state.conversation,
      results: state.results,
      justification: state.justification,
      report: state.report,
      userMutations: state.userMutations,
      assistantMutations: state.assistantMutations,
      completedAt: state.report ? new Date().toISOString() : null,
      bestScore: state.report?.overall ?? null,
    };
    await saveAttempt(record);
    set({ attempts: await listAttempts() });
  },
}));
