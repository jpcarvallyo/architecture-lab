import { describe, expect, it } from "vitest";
import { createNode, emptyArchitecture } from "../domain/architecture";
import { suggestedPrompts } from "../domain/activity";
import type { InterviewMode } from "../domain/types";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import twoWorkers from "../../docs/design/fixtures/document-processing-2-workers.json";
import type { Architecture } from "../domain/types";
import { GENERIC_ASSISTANT_REPLY, runOfflineAssistant } from "./assistant";

const MODES: InterviewMode[] = ["guided", "tutor", "interview", "sandbox", "drill"];

function architectureWithWorker() {
  const architecture = emptyArchitecture();
  architecture.nodes.push({ ...createNode("worker", { x: 40, y: 40 }, "Background worker"), id: "worker-1" });
  return architecture;
}

describe("offline companion suggested prompts", () => {
  it("answers every suggested prompt through askAssistant in every mode", async () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");

    for (const mode of MODES) {
      for (const selectedLabel of [null, "Background worker"] as const) {
        const prompts = suggestedPrompts({
          mode,
          interviewLocked: mode === "interview",
          scenario: mode === "sandbox" ? null : scenario,
          selectedLabel,
        });
        for (const prompt of prompts) {
          useLabStore.setState({
            view: "workspace",
            mode,
            scenarioId: mode === "sandbox" ? null : scenario.id,
            architecture: architectureWithWorker(),
            conversation: [],
            results: [],
            interviewLocked: mode === "interview",
            reviewUnlocked: false,
            attemptId: null,
            modelOptIn: false,
            tutorStep: 0,
            seed: 42,
          });
          await useLabStore.getState().askAssistant(prompt);
          const reply = useLabStore.getState().conversation.at(-1)?.text ?? "";
          expect(reply, `${mode} / ${prompt}`).not.toBe(GENERIC_ASSISTANT_REPLY);
        }
      }
    }
  });

  it("lists suggested prompts instead of repeating the generic reply", async () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    useLabStore.setState({
      view: "workspace",
      mode: "guided",
      scenarioId: scenario.id,
      architecture: emptyArchitecture(),
      conversation: [],
      results: [],
      interviewLocked: false,
      reviewUnlocked: false,
      attemptId: null,
      modelOptIn: false,
      tutorStep: 0,
    });
    await useLabStore.getState().askAssistant("What is the weather?");
    expect(useLabStore.getState().conversation.at(-1)?.text).toBe(GENERIC_ASSISTANT_REPLY);
    await useLabStore.getState().askAssistant("Tell me a joke");
    const second = useLabStore.getState().conversation.at(-1)?.text ?? "";
    expect(second).not.toBe(GENERIC_ASSISTANT_REPLY);
    for (const prompt of suggestedPrompts({
      mode: "guided",
      interviewLocked: false,
      scenario,
      selectedLabel: null,
    })) {
      expect(second).toContain(prompt);
    }
  });
});

describe("does this design make sense", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("document-processing");

  it("suggests running a test in guided and tutor modes when no results exist", () => {
    for (const mode of ["guided", "tutor"] as const) {
      const reply = runOfflineAssistant({
        message: "does this design make sense?",
        architecture: architectureWithWorker(),
        scenario,
        mode,
      }).reply;
      expect(reply.toLowerCase()).toMatch(/run/);
      expect(reply).not.toBe(GENERIC_ASSISTANT_REPLY);
    }
  });

  it("answers from the latest results with unmet requirements, a cause, and one question", () => {
    const architecture = structuredClone(twoWorkers) as Architecture;
    const test = scenario.publicTests.find((item) => item.id === "dp-peak");
    if (!test) throw new Error("dp-peak");
    const outcome = evaluateScenarioTest(scenario, architecture, test, 42);
    const failed = outcome.checks.find((check) => !check.passed);
    const requirement = scenario.requirements.find((item) => item.id === failed?.requirementId);
    const reply = runOfflineAssistant({
      message: "does this design make sense?",
      architecture,
      scenario,
      mode: "guided",
      results: [outcome],
      testedArchitecture: architecture,
    }).reply;
    expect(reply.startsWith("Not met:")).toBe(true);
    expect(reply).toContain(requirement?.text ?? "missing-requirement");
    expect(reply.toLowerCase()).toMatch(/cause|because|bottleneck|missing|queue|worker/);
    expect((reply.match(/\?/g) ?? []).length).toBe(1);
    expect(reply).not.toBe(GENERIC_ASSISTANT_REPLY);
  });

  it("explains a stale peak result with the worker count from that run", () => {
    const architecture = structuredClone(twoWorkers) as Architecture;
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    worker.config.replicas = 4;
    worker.config.capacityPerReplica = 200;
    worker.config.maxConcurrency = 800;
    const test = scenario.publicTests.find((item) => item.id === "dp-peak");
    if (!test) throw new Error("dp-peak");
    const outcome = evaluateScenarioTest(scenario, architecture, test, 42);
    const edited = structuredClone(architecture);
    const editedWorker = edited.nodes.find((node) => node.type === "worker");
    if (!editedWorker) throw new Error("worker");
    editedWorker.config.replicas = 8;
    const reply = runOfflineAssistant({
      message: "does this design make sense?",
      architecture: edited,
      scenario,
      mode: "guided",
      results: [outcome],
      testedArchitecture: architecture,
    }).reply;
    expect(outcome.passed).toBe(false);
    expect(reply).toContain("It handles 800/s and 900/s arrive.");
    expect(reply).not.toContain("1600/s");
  });

  it("explains a campaign token-budget failure and hides it while the interview is locked", () => {
    const campaign = getScenario("campaign-generation");
    if (!campaign) throw new Error("campaign-generation");
    const architecture = emptyArchitecture();
    architecture.nodes.push(
      { ...createNode("client", { x: 40, y: 80 }), id: "client" },
      { ...createNode("agent-harness", { x: 260, y: 80 }), id: "harness" },
      { ...createNode("llm-provider", { x: 500, y: 80 }), id: "llm" },
      { ...createNode("tool-execution", { x: 500, y: 240 }), id: "tools" },
    );
    architecture.edges.push(
      { id: "e1", source: "client", target: "harness", kind: "sync", label: "", boundary: "none" },
      { id: "e2", source: "harness", target: "llm", kind: "sync", label: "", boundary: "none" },
      { id: "e3", source: "harness", target: "tools", kind: "sync", label: "", boundary: "none" },
    );
    const test = campaign.publicTests.find((item) => item.id === "cg-normal");
    if (!test) throw new Error("cg-normal");
    const outcome = evaluateScenarioTest(campaign, architecture, test, 42);
    const open = runOfflineAssistant({
      message: "does this design make sense?",
      architecture,
      scenario: campaign,
      mode: "guided",
      results: [outcome],
      testedArchitecture: architecture,
    }).reply;
    expect(open).toContain("The Agent harness ran out of tokens, so only about 11 of 80 runs finished. The components weren't overloaded.");

    const locked = runOfflineAssistant({
      message: "does this design make sense?",
      architecture,
      scenario: campaign,
      mode: "interview",
      reviewUnlocked: false,
      results: [outcome],
      testedArchitecture: architecture,
    }).reply;
    expect(locked).not.toMatch(/ran out of tokens|weren't overloaded/i);
  });

  it("keeps the interview refusal for does this design make sense", () => {
    const reply = runOfflineAssistant({
      message: "does this design make sense?",
      architecture: architectureWithWorker(),
      scenario,
      mode: "interview",
    }).reply;
    expect(reply).toContain("will not confirm a design");
  });
});
