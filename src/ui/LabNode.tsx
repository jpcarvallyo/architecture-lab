import { Handle, Position, useViewportStore, type Node, type NodeProps } from "@xyflow/react";
import type { Health } from "../simulation/types";
import { interviewSafeMetric } from "./phase3-presentation";
import {
  blockStateMark,
  gaugeFill,
  isQueueType,
  nodeAccessibleName,
  nodeDetailVisible,
  nodeMetric,
  nodeTone,
  queueSlots,
  replicaLabel,
  nodeNameFontPx,
  replicaStackCount,
  visibleStateWords,
  zoomBand,
  type NodeHealth,
} from "./node-display";

export interface LabNodeData extends Record<string, unknown> {
  label: string;
  componentType: string;
  family: string;
  replicas: number;
  health: NodeHealth;
  utilization: number | null;
  throughput: number | null;
  queueDepth: number | null;
  mark?: "new" | "changed";
  stale?: boolean;
  diagnosisHidden?: boolean;
}

export type LabFlowNode = Node<LabNodeData, "lab">;

const TONE_BORDER: Record<ReturnType<typeof nodeTone>, string> = {
  neutral: "border-line-strong",
  load: "border-load",
  fail: "border-fail",
};

const TONE_TEXT: Record<ReturnType<typeof nodeTone>, string> = {
  neutral: "text-muted-foreground",
  load: "text-load",
  fail: "text-fail",
};

const TONE_FILL: Record<ReturnType<typeof nodeTone>, string> = {
  neutral: "bg-gauge",
  load: "bg-load",
  fail: "bg-fail",
};

const BLOCK_PATTERN: Record<ReturnType<typeof blockStateMark>["pattern"], string | undefined> = {
  plain: undefined,
  hatch: "repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in oklch, var(--background) 55%, transparent) 4px 6px)",
  cross: "repeating-linear-gradient(45deg, transparent 0 4px, color-mix(in oklch, var(--background) 55%, transparent) 4px 6px), repeating-linear-gradient(-45deg, transparent 0 4px, color-mix(in oklch, var(--background) 55%, transparent) 4px 6px)",
};

export function LabNode({ data, selected }: NodeProps<LabFlowNode>) {
  const zoom = useViewportStore((state) => state.transform[2]);
  const band = zoomBand(zoom);
  const nameSize = nodeNameFontPx(zoom, band === "full" ? 13 : 17);
  const metric = data.diagnosisHidden ? interviewSafeMetric(data) : nodeMetric(data);
  const rawTone = nodeTone(data.health);
  const tone = data.diagnosisHidden || (data.stale && rawTone === "load") ? "neutral" : rawTone;
  const queue = isQueueType(data.componentType);
  const metricClass = data.stale ? "text-ink-3" : tone === "neutral" ? "text-muted-foreground" : TONE_TEXT[tone];
  const replicas = replicaLabel(data.replicas);
  const stack = replicaStackCount(data.replicas);
  const accessibleName = data.diagnosisHidden
    ? `${data.label}, ${metric}`
    : nodeAccessibleName(data.label, data.health, metric);
  const mark = data.diagnosisHidden ? { glyph: "·", pattern: "plain" as const } : blockStateMark(data.health);
  const selection = selected ? "outline outline-2 outline-offset-[3px] outline-foreground" : "";
  const detailSize = 12;
  const showDetail = nodeDetailVisible(zoom, detailSize);

  if (band === "block") {
    return (
      <div
        className={`lab-node relative flex min-h-[30px] w-[76px] flex-col items-center justify-center rounded-[3px] px-1 py-0.5 ${tone === "neutral" ? "bg-line-strong text-foreground" : `${TONE_FILL[tone]} text-background`} ${selection}`}
        style={{ backgroundImage: BLOCK_PATTERN[mark.pattern] }}
        data-testid={`node-${data.label}`}
        aria-label={accessibleName}
        title={accessibleName}
      >
        <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
        <span className="w-full text-center font-medium leading-tight break-normal [overflow-wrap:normal] [hyphens:none]" style={{ fontSize: Math.min(nameSize, 11) }}>
          {data.label}
        </span>
        <span className="font-mono text-[14px] leading-none" data-testid={`node-state-${data.label}`} aria-hidden>
          {mark.glyph}
        </span>
        <Handle type="source" position={Position.Right} data-testid={`handle-source-${data.label}`} />
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: 176 }}>
      {Array.from({ length: stack }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className="absolute rounded-[5px] border border-line-strong bg-card"
          style={{
            inset: 0,
            transform: `translate(${(index + 1) * 4}px, ${(index + 1) * -4}px)`,
            zIndex: -1,
          }}
        />
      ))}
      <div
        className={`lab-node relative flex flex-col gap-[5px] rounded-[5px] border bg-card px-3 pt-2.5 pb-2 text-left ${band === "full" ? "min-h-[84px]" : "min-h-[60px]"} ${TONE_BORDER[tone]} ${data.family === "data" ? "border-b-4 border-double" : ""} ${selection}`}
        data-testid={`node-${data.label}`}
        aria-label={accessibleName}
      >
        <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
        <div className="w-full font-medium leading-[1.3] break-normal [overflow-wrap:normal] [hyphens:none] text-card-foreground" style={{ fontSize: nameSize }}>
          {data.label}
        </div>
        {band === "compact" && showDetail && (data.diagnosisHidden || visibleStateWords(data.health)) && (
          <div className={`text-[12px] leading-4 break-words ${tone === "neutral" ? "text-muted-foreground" : TONE_TEXT[tone]}`} data-testid={`node-state-${data.label}`}>
            {data.diagnosisHidden ? metric : visibleStateWords(data.health)}
          </div>
        )}
        {band === "full" && showDetail && (
          <>
            <div className={`flex items-baseline justify-between gap-2 font-mono text-[12px] tabular-nums ${metricClass}`}>
              <span className="break-words">{metric}</span>
              <span className="flex shrink-0 items-baseline gap-1">
                {data.mark && (
                  <span className="font-sans text-[10px] text-muted-foreground" data-testid={`node-mark-${data.label}`}>
                    {data.mark === "new" ? "New" : "Changed"}
                  </span>
                )}
                {replicas && <span className="text-foreground">{replicas}</span>}
              </span>
            </div>
            <span className={data.stale ? "opacity-40" : undefined}>
              {queue ? <QueueSlots depth={data.queueDepth} tone={tone} health={data.health} /> : <LoadGauge utilization={data.utilization} health={data.health} tone={tone} />}
            </span>
          </>
        )}
        {band === "full" && !showDetail && (data.mark || replicas) && (
          <div className="flex items-baseline justify-end gap-1 font-mono text-[12px] tabular-nums">
            {data.mark && nodeDetailVisible(zoom, 10) && (
              <span className="font-sans text-[10px] text-muted-foreground" data-testid={`node-mark-${data.label}`}>
                {data.mark === "new" ? "New" : "Changed"}
              </span>
            )}
            {replicas && <span className="text-foreground">{replicas}</span>}
          </div>
        )}
        <Handle type="source" position={Position.Right} data-testid={`handle-source-${data.label}`} />
      </div>
    </div>
  );
}

function LoadGauge({ utilization, health, tone }: { utilization: number | null; health: Health | "idle"; tone: ReturnType<typeof nodeTone> }) {
  const fill = utilization === null || health === "unavailable" ? 0 : gaugeFill(utilization);
  return (
    <span aria-hidden className="relative mt-[5px] block h-[5px] w-full bg-border">
      <span className={`absolute left-0 top-0 h-[5px] ${TONE_FILL[tone]}`} style={{ width: `${fill * 100}%` }} />
      <span className="absolute left-1/2 top-[-3px] h-[11px] w-px bg-foreground" />
    </span>
  );
}

function QueueSlots({ depth, tone, health }: { depth: number | null; tone: ReturnType<typeof nodeTone>; health: NodeHealth }) {
  const filled = depth === null || health === "unavailable" ? 0 : queueSlots(depth);
  return (
    <span aria-hidden className="mt-0.5 flex w-full gap-0.5">
      {Array.from({ length: 10 }, (_, index) => (
        <span key={index} className={`h-2.5 flex-1 ${index < filled ? TONE_FILL[tone] : "bg-border"}`} />
      ))}
    </span>
  );
}
