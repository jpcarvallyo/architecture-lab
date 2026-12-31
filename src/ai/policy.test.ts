import { describe, expect, it } from "vitest";
import { emptyArchitecture } from "../domain/architecture";
import { getScenario } from "../scenarios/catalog";
import { runOfflineAssistant } from "./assistant";
import { interviewReplyLeaksSolution, sanitizeInterviewReply } from "./interview-guard";
import { buildCompanionContext, capabilitiesFor, interviewMustNotAdvise, requestsAssistance } from "./policy";

describe("companion policy", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("missing scenario");

  it("lets the tutor discuss placement and keeps the interviewer from recommending a fix", () => {
    const architecture = emptyArchitecture();
    const question = "Does this make sense here?";
    expect(requestsAssistance(question)).toBe(true);

    const tutor = runOfflineAssistant({
      message: question,
      architecture,
      scenario,
      mode: "tutor",
      tutorStep: 0,
    });
    expect(tutor.reply).toContain("Which requirement");

    const stuck = runOfflineAssistant({
      message: "I'm stuck, recommend what to add",
      architecture,
      scenario,
      mode: "tutor",
    });
    expect(stuck.reply).toContain("Recommendation:");

    const interview = runOfflineAssistant({
      message: "What would you put between the client and the database?",
      architecture,
      scenario,
      mode: "interview",
    });
    expect(interview.reply).toContain("will not confirm a design");
    expect(interview.reply.toLowerCase()).not.toContain("recommendation:");
    expect(interview.architecture.revision).toBe(architecture.revision);
  });

  it("still applies a candidate-directed mutation in interview mode", () => {
    const added = runOfflineAssistant({
      message: "add a queue",
      architecture: emptyArchitecture(),
      scenario,
      mode: "interview",
    });
    expect(added.mutations).toBe(1);
    expect(added.architecture.nodes.some((node) => node.type === "message-queue")).toBe(true);
  });

  it("omits hidden tests, hints, and reference solutions from interview context", () => {
    const context = buildCompanionContext({
      mode: "interview",
      reviewUnlocked: false,
      scenario,
      architecture: emptyArchitecture(),
      recentDecisions: [],
      results: [],
    });
    const encoded = JSON.stringify(context);
    expect(encoded).not.toContain(scenario.hiddenTests[0]?.id ?? "hidden");
    expect(encoded).not.toContain(scenario.referenceOutline[0] ?? "reference");
    expect(context.scenario?.teachingNotes).toBeUndefined();
    expect(context.capabilities).not.toContain("recommend-component");
  });

  it("treats indirect interview questions as requests the interviewer must not answer with a design", () => {
    const indirect = "How would a staff engineer place the worker behind the client?";
    expect(interviewMustNotAdvise(indirect)).toBe(true);
    expect(capabilitiesFor("interview", false)).not.toContain("critique-placement");
    const interview = runOfflineAssistant({
      message: indirect,
      architecture: emptyArchitecture(),
      scenario,
      mode: "interview",
    });
    expect(interview.reply).toContain("will not confirm a design");
    expect(interview.reply).not.toContain(scenario.referenceOutline[0] ?? "reference");
    expect(interviewReplyLeaksSolution(interview.reply)).toBe(false);

    const thoughts = runOfflineAssistant({
      message: "I'm thinking the worker talks straight to the client. Thoughts?",
      architecture: emptyArchitecture(),
      scenario,
      mode: "interview",
    });
    expect(thoughts.reply).toContain("What requirement");
  });

  it("replaces an interview reply that names a fix", () => {
    const leaked = "Recommendation: add a queue between the gateway and the workers.";
    expect(sanitizeInterviewReply(leaked, "Ask about the requirement.")).toBe("Ask about the requirement.");
  });

  it("includes teaching notes for the tutor and hidden results only after review unlocks", () => {
    const hidden = {
      testId: scenario.hiddenTests[0]!.id,
      name: scenario.hiddenTests[0]!.name,
      visibility: "hidden" as const,
      passed: false,
      checks: [],
      simulation: {
        throughput: 1,
        p95Ms: 9,
        errorRate: 0.2,
      },
    };
    const locked = buildCompanionContext({
      mode: "tutor",
      reviewUnlocked: false,
      scenario,
      architecture: emptyArchitecture(),
      recentDecisions: [],
      results: [hidden as never],
    });
    expect(locked.scenario?.teachingNotes?.[0]?.constraint).toBeTruthy();
    expect(JSON.stringify(locked.simulation)).not.toContain(scenario.hiddenTests[0]!.id);

    const unlocked = buildCompanionContext({
      mode: "interview",
      reviewUnlocked: true,
      scenario,
      architecture: emptyArchitecture(),
      recentDecisions: [],
      results: [hidden as never],
    });
    expect(unlocked.mode).toBe("tutor");
    expect(unlocked.capabilities).toContain("recommend-component");
    expect(JSON.stringify(unlocked.simulation)).toContain(scenario.hiddenTests[0]!.id);
  });
});
