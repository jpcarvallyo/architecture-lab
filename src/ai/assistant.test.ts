import { describe, expect, it } from "vitest";
import { createNode, emptyArchitecture } from "../domain/architecture";
import { suggestedPrompts } from "../domain/activity";
import type { InterviewMode } from "../domain/types";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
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
    const architecture = architectureWithWorker();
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
    }).reply;
    expect(reply.startsWith("Not met:")).toBe(true);
    expect(reply).toContain(requirement?.text ?? "missing-requirement");
    expect(reply.toLowerCase()).toMatch(/cause|because|bottleneck|missing|queue|worker/);
    expect((reply.match(/\?/g) ?? []).length).toBe(1);
    expect(reply).not.toBe(GENERIC_ASSISTANT_REPLY);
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
