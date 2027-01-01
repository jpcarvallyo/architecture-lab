import { describe, expect, it } from "vitest";
import { conceptById } from "../concepts/library";
import { drillFor } from "./concept-drills";
import { visibleDrillText, type DrillTutorScreen } from "./concept-lesson-tutor";

function screen(overrides: Partial<DrillTutorScreen> = {}): DrillTutorScreen {
  const drill = drillFor("idempotency")!;
  return {
    concept: conceptById("idempotency")!,
    drill,
    step: "predict",
    predictPick: null,
    revealedWatchSteps: 1,
    triedFixes: [],
    ideasChecked: false,
    tickedIdeas: [],
    explanationLength: 0,
    applyPicks: [],
    ...overrides,
  };
}

describe("concept lesson tutor", () => {
  it("keeps predict, fix, and idea answers off the visible text until they are shown", () => {
    const predict = visibleDrillText(screen()).join("\n");
    expect(predict).not.toContain("Right. Sending again is fine");
    expect(predict).not.toContain("Save one key before the first try");

    const afterPick = visibleDrillText(screen({ predictPick: 0 })).join("\n");
    expect(afterPick).toContain("No answer only means you don’t know.");

    const fix = visibleDrillText(screen({ step: "fix" })).join("\n");
    expect(fix).not.toContain("Works.");
    expect(fix).not.toContain("Doesn't work.");

    const explain = visibleDrillText(screen({ step: "explain" })).join("\n");
    expect(explain).not.toContain("No answer doesn’t mean it failed.");
  });
});
