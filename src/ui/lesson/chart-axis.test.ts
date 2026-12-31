import { describe, expect, it } from "vitest";
import { fixChartMax } from "../../learning/lab-display";
import { formatWait, GOAL_SECONDS, runQueue, START } from "../../learning/queue-model";
import { GUESS_MAX_SECONDS } from "../../learning/guess";
import { CHART_LEFT_CLASS, chartAxisMarks, labelMatchesPosition } from "./chart-axis";

describe("wait chart axis labels", () => {
  it("leaves enough left margin for a 2 min 20 s label", () => {
    expect(CHART_LEFT_CLASS).toBe("ml-[80px]");
  });

  it("keeps 1 min and 2 min on Predict and Watch", () => {
    const marks = chartAxisMarks({ mode: "predict", maxWait: GUESS_MAX_SECONDS, longestWait: 0 });
    expect(marks.map((mark) => mark.label)).toEqual(["1 min", "2 min"]);
    expect(marks.map((mark) => mark.wait)).toEqual([60, 120]);
    for (const mark of marks) {
      expect(labelMatchesPosition(mark)).toBe(true);
    }

    const watch = chartAxisMarks({ mode: "watch", maxWait: GUESS_MAX_SECONDS, longestWait: 140 });
    expect(watch.map((mark) => mark.label)).toEqual(["1 min", "2 min"]);
  });

  it("does not draw 2 s at 1.6 s when the limit is 240", () => {
    const longestWait = runQueue({ ...START, limit: 240 }).longestWait;
    const maxWait = fixChartMax(longestWait);
    expect(longestWait).toBe(2);
    expect(maxWait * 0.4).toBeCloseTo(1.6);

    const marks = chartAxisMarks({ mode: "fix", maxWait, longestWait });
    expect(marks.some((mark) => mark.wait === 1.6 || mark.label === "2 s" && mark.wait !== 2)).toBe(false);
    for (const mark of marks) {
      expect(labelMatchesPosition(mark)).toBe(true);
      expect(mark.label).toBe(mark.wait >= 60 ? mark.label : formatWait(mark.wait));
    }
    const twoSeconds = marks.find((mark) => mark.wait === GOAL_SECONDS);
    expect(twoSeconds?.label).toBe("2 s");
    expect(twoSeconds?.topPercent).toBeCloseTo((1 - GOAL_SECONDS / maxWait) * 100);
  });

  it("shows only 2 s when the longest-wait label would overlap the goal", () => {
    const marks = chartAxisMarks({ mode: "fix", maxWait: 4, longestWait: 2 });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ wait: 2, label: "2 s" });
  });

  it("labels the longest wait with formatWait and keeps 2 s on the goal line when they do not overlap", () => {
    const longestWait = runQueue({ ...START, limit: 960 }).longestWait;
    const maxWait = fixChartMax(longestWait);
    const marks = chartAxisMarks({ mode: "fix", maxWait, longestWait });
    expect(marks.map((mark) => mark.label)).toEqual([formatWait(longestWait), "2 s"]);
    expect(marks.map((mark) => mark.wait)).toEqual([longestWait, 2]);
    for (const mark of marks) {
      expect(labelMatchesPosition(mark)).toBe(true);
    }
  });
});
