import { Handle, Position, useViewportStore, type Node, type NodeProps } from "@xyflow/react";
import type { Health } from "../simulation/types";
import {
  gaugeFill,
  isQueueType,
  nodeAccessibleName,
  nodeMetric,
  nodeTone,
  queueSlots,
  replicaLabel,
  replicaStackCount,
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

export function LabNode({ data, selected }: NodeProps<LabFlowNode>) {
  const band = useViewportStore((state) => zoomBand(state.transform[2]));
  const metric = nodeMetric(data);
  const tone = nodeTone(data.health);
  const queue = isQueueType(data.componentType);
  const replicas = replicaLabel(data.replicas);
  const stack = replicaStackCount(data.replicas);
  const accessibleName = nodeAccessibleName(data.label, data.health, metric);

  if (band === "block") {
    return (
      <div
        className={`h-[30px] w-[60px] rounded-[3px] ${tone === "neutral" ? "bg-line-strong" : TONE_FILL[tone]} ${selected ? "outline outline-2 outline-offset-[3px] outline-foreground" : ""} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ring`}
        data-testid={`node-${data.label}`}
        aria-label={accessibleName}
        title={accessibleName}
        tabIndex={0}
      >
        <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
        <Handle type="source" position={Position.Right} data-testid={`handle-source-${data.label}`} />
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: 152 }}>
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
        className={`relative flex flex-col gap-[5px] rounded-[5px] border bg-card px-3 pt-2.5 text-left ${band === "full" ? "h-[84px]" : "h-[60px]"} ${TONE_BORDER[tone]} ${data.family === "data" ? "border-b-4 border-double" : ""} ${selected ? "outline outline-2 outline-offset-[3px] outline-foreground" : ""} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ring`}
        data-testid={`node-${data.label}`}
        aria-label={accessibleName}
        tabIndex={0}
      >
        <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
        <div className={`truncate font-medium leading-[1.3] text-card-foreground ${band === "full" ? "text-[13px]" : "text-[17px]"}`}>
          {data.label}
        </div>
        {band === "full" && (
          <>
            <div className={`flex items-baseline justify-between gap-2 font-mono text-[12px] tabular-nums ${tone === "neutral" ? "text-muted-foreground" : TONE_TEXT[tone]}`}>
              <span className="truncate">{metric}</span>
              <span className="flex shrink-0 items-baseline gap-1">
                {data.mark && (
                  <span className="font-sans text-[10px] text-muted-foreground" data-testid={`node-mark-${data.label}`}>
                    {data.mark === "new" ? "New" : "Changed"}
                  </span>
                )}
                {replicas && <span className="text-foreground">{replicas}</span>}
              </span>
            </div>
            {queue ? <QueueSlots depth={data.queueDepth} tone={tone} health={data.health} /> : <LoadGauge utilization={data.utilization} health={data.health} tone={tone} />}
          </>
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
