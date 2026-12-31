import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { Health } from "../simulation/types";

export interface LabNodeData extends Record<string, unknown> {
  label: string;
  componentType: string;
  health: Health | "idle";
  metrics: string[];
}

export type LabFlowNode = Node<LabNodeData, "lab">;

const HEALTH_CLASS: Record<LabNodeData["health"], string> = {
  idle: "border-border",
  healthy: "border-emerald-500",
  warn: "border-amber-400",
  saturated: "border-red-500",
  unavailable: "border-zinc-500 opacity-70",
};

export function LabNode({ data, selected }: NodeProps<LabFlowNode>) {
  return (
    <div
      className={`min-w-44 rounded-md border bg-card px-3 py-2 text-left shadow-sm ${HEALTH_CLASS[data.health]} ${selected ? "ring-2 ring-primary" : ""}`}
      data-testid={`node-${data.label}`}
    >
      <Handle type="target" position={Position.Left} data-testid={`handle-target-${data.label}`} />
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{data.componentType}</div>
      <div className="text-sm font-medium text-card-foreground">{data.label}</div>
      <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
        {data.metrics.map((metric) => (
          <li key={metric}>{metric}</li>
        ))}
      </ul>
      <Handle type="source" position={Position.Right} data-testid={`handle-source-${data.label}`} />
    </div>
  );
}
