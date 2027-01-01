import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import { edgeCaptions } from "./node-display";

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
  const { customLabel, boundaryName } = edgeCaptions(label, data?.boundary);
  const captions = [customLabel, boundaryName].filter((caption): caption is string => caption !== null);

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{
          stroke: "var(--muted-foreground)",
          strokeWidth: 1.5,
          strokeDasharray: data?.kind === "async" ? "5 4" : undefined,
        }}
      />
      {sourceY === targetY && (
        <path
          d={`M ${labelX} ${labelY - 10} L ${labelX} ${labelY + 10}`}
          fill="none"
          stroke="transparent"
          strokeWidth={20}
          className="react-flow__edge-interaction"
        />
      )}
      {boundaryName && (
        <line
          x1={labelX}
          y1={labelY - 10}
          x2={labelX}
          y2={labelY + 10}
          stroke="var(--foreground)"
          strokeWidth={2}
        />
      )}
      {captions.length > 0 && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute flex flex-col items-center text-[12px] leading-4 text-muted-foreground"
            style={{ transform: `translate(-50%, -100%) translate(${labelX}px, ${labelY - 12}px)` }}
            data-testid={`edge-caption-${id}`}
          >
            {customLabel && <span data-testid={`edge-custom-label-${id}`}>{customLabel}</span>}
            {boundaryName && <span data-testid={`edge-boundary-name-${id}`}>{boundaryName}</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
