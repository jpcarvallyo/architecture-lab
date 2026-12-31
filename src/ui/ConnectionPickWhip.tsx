import { createPortal } from "react-dom";
import { getBezierPath, useReactFlow, type ConnectionLineComponentProps } from "@xyflow/react";
import { Ban } from "lucide-react";
import { connectionError } from "../domain/connections";
import { useLabStore } from "../store/lab-store";
import type { LabFlowNode } from "./LabNode";

function blockedReason(fromId: string, toId: string): string | null {
  const nodes = useLabStore.getState().architecture.nodes;
  const source = nodes.find((node) => node.id === fromId);
  const target = nodes.find((node) => node.id === toId);
  if (!source || !target) return null;
  if (source.id === target.id) return "A component cannot connect to itself.";
  return connectionError(source, target);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function ConnectionPickWhip({
  fromX,
  fromY,
  toX,
  toY,
  fromPosition,
  toPosition,
  fromNode,
  toNode,
  connectionStatus,
}: ConnectionLineComponentProps<LabFlowNode>) {
  const { flowToScreenPosition } = useReactFlow();
  const [path] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition,
  });
  const reason = toNode ? blockedReason(fromNode.id, toNode.id) : null;
  const blocked = Boolean(reason) || (connectionStatus === "invalid" && Boolean(toNode));
  const explanation =
    reason ?? (blocked && toNode ? `Drop onto the left handle of ${toNode.data.label}.` : null);
  const screen = flowToScreenPosition({ x: toX, y: toY });
  const left = clamp(screen.x + 18, 8, window.innerWidth - 292);
  const top = clamp(screen.y - 16, 8, window.innerHeight - 120);

  return (
    <g>
      <path
        d={path}
        fill="none"
        className="react-flow__connection-path"
        style={{ stroke: blocked ? "#f87171" : undefined, strokeWidth: 2 }}
      />
      {blocked && explanation ? (
        <>
          <g transform={`translate(${toX}, ${toY})`} data-testid="connection-blocked-icon">
            <circle r="9" fill="#18181b" stroke="#f87171" strokeWidth="1.5" />
            <circle r="4.5" fill="none" stroke="#f87171" strokeWidth="1.5" />
            <path d="M-3.2 3.2 L3.2 -3.2" stroke="#f87171" strokeWidth="1.5" />
          </g>
          {createPortal(
            <div
              data-testid="connection-blocked"
              className="pointer-events-none fixed z-50 flex w-72 items-start gap-2 rounded-md border border-red-400 bg-zinc-950 px-2 py-1.5 text-left shadow-lg"
              style={{ left, top }}
            >
              <Ban className="mt-0.5 size-4 shrink-0 text-red-400" aria-hidden />
              <p className="text-xs leading-snug text-zinc-100">{explanation}</p>
            </div>,
            document.body,
          )}
        </>
      ) : null}
    </g>
  );
}
