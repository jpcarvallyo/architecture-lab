import { formatWait, GOAL_SECONDS } from "../../learning/queue-model";

export const CHART_HEIGHT = 300;
export const CHART_LEFT_CLASS = "ml-[80px]";
const LABEL_OVERLAP_PX = 18;
const PREDICT_MARKS = [0.4, 0.8] as const;

export interface AxisMark {
  wait: number;
  label: string;
  topPercent: number;
  gridline: boolean;
}

export function chartAxisMarks({
  mode,
  maxWait,
  longestWait,
}: {
  mode: "predict" | "watch" | "fix";
  maxWait: number;
  longestWait: number;
}): AxisMark[] {
  if (mode !== "fix") {
    return PREDICT_MARKS.map((share) => markAt(maxWait * share, maxWait, true));
  }

  const goal = markAt(GOAL_SECONDS, maxWait, false);
  const longest = markAt(longestWait, maxWait, true);
  if (labelsOverlap(longest.wait, goal.wait, maxWait)) return [goal];
  return [longest, goal];
}

export function labelMatchesPosition(mark: Pick<AxisMark, "wait" | "label">): boolean {
  return mark.label === formatWait(mark.wait);
}

function markAt(wait: number, maxWait: number, gridline: boolean): AxisMark {
  const clamped = Math.min(Math.max(wait, 0), maxWait);
  return {
    wait,
    label: formatWait(wait),
    topPercent: (1 - clamped / maxWait) * 100,
    gridline,
  };
}

function labelsOverlap(first: number, second: number, maxWait: number): boolean {
  const gap = Math.abs(first - second) / maxWait * CHART_HEIGHT;
  return gap < LABEL_OVERLAP_PX;
}
