import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { Health } from "../simulation/types";

export interface LabNodeData extends Record<string, unknown> {
  label: string;
  componentType: string;
  health: Health | "idle";
  metrics: string[];
  mark?: "new" | "changed";
}

export type LabFlowNode = Node<LabNodeData, "lab">;

const HEALTH_DOT: Record<LabNodeData["health"], string> = {
  idle: "bg-muted-foreground/50",
  healthy: "bg-emerald-400",
  warn: "bg-amber-400",
  saturated: "bg-red-400",
  unavailable: "bg-zinc-500",
};

export function LabNode({ data, selected }: NodeProps<LabFlowNode>) {
  return (
    <div
      className={`w-44 rounded-xl border bg-card px-3 py-2.5 text-left shadow-sm ${selected ? "border-foreground/40 ring-2 ring-foreground/15" : "border-border"} ${data.health === "unavailable" ? "opacity-70" : ""}`}
      data-testid={`node-${data.label}`}
    >
      <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <div className="text-sm font-medium leading-5 text-card-foreground">{data.label}</div>
            {data.mark && (
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground" data-testid={`node-mark-${data.label}`}>
                {data.mark === "new" ? "New" : "Changed"}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">{data.metrics.slice(0, 2).join(" · ")}</div>
        </div>
        <span className={`mt-1 size-2 shrink-0 rounded-full ${HEALTH_DOT[data.health]}`} aria-label={data.health} />
      </div>
      <Handle type="source" position={Position.Right} data-testid={`handle-source-${data.label}`} />
    </div>
  );
}
