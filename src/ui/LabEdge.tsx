import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";

export interface LabEdgeData extends Record<string, unknown> {
  kind: "sync" | "async";
  boundary: string;
}

export type LabFlowEdge = Edge<LabEdgeData, "lab">;

export function LabEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
  label,
}: EdgeProps<LabFlowEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const boundary = data?.boundary && data.boundary !== "none" ? data.boundary : null;
  const caption = typeof label === "string" && label ? label : boundary;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: "var(--muted-foreground)",
          strokeWidth: 1.5,
          strokeDasharray: data?.kind === "async" ? "5 4" : undefined,
        }}
      />
      {boundary && (
        <line
          x1={labelX}
          y1={labelY - 10}
          x2={labelX}
          y2={labelY + 10}
          stroke="var(--foreground)"
          strokeWidth={2}
        />
      )}
      {caption && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute text-[12px] text-muted-foreground"
            style={{ transform: `translate(-50%, -100%) translate(${labelX}px, ${labelY - 12}px)` }}
          >
            {caption}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
