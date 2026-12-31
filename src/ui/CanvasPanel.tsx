import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button } from "@/components/ui/button";
import { connectionError } from "../domain/connections";
import { useLabStore } from "../store/lab-store";
import { AddComponentDialog } from "./AddComponentDialog";
import { ConnectionPickWhip } from "./ConnectionPickWhip";
import { LabNode, type LabFlowNode } from "./LabNode";

const nodeTypes: NodeTypes = { lab: LabNode };
const FIT_VIEW = { padding: "16%", maxZoom: 1, minZoom: 0.35 } as const;

function pairError(sourceId: string | null | undefined, targetId: string | null | undefined): string | null {
  if (!sourceId || !targetId) return "Drop the connection on another component";
  const nodes = useLabStore.getState().architecture.nodes;
  const source = nodes.find((node) => node.id === sourceId);
  const target = nodes.find((node) => node.id === targetId);
  if (!source || !target) return "Both components must exist";
  if (source.id === target.id) return "A component cannot connect to itself";
  return connectionError(source, target);
}

function CanvasInner() {
  const architecture = useLabStore((state) => state.architecture);
  const activity = useLabStore((state) => state.activity);
  const results = useLabStore((state) => state.results);
  const activeResultId = useLabStore((state) => state.activeResultId);
  const selectedNodeId = useLabStore((state) => state.selectedNodeId);
  const connectFromId = useLabStore((state) => state.connectFromId);
  const selectNode = useLabStore((state) => state.selectNode);
  const selectEdge = useLabStore((state) => state.selectEdge);
  const beginConnect = useLabStore((state) => state.beginConnect);
  const dispatch = useLabStore((state) => state.dispatch);
  const { fitView } = useReactFlow();
  const [notice, setNotice] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const canvasRenders = useRef(0);
  const nodeCount = architecture.nodes.length;
  const edgeCount = architecture.edges.length;

  useEffect(() => {
    const timer = window.setTimeout(() => fitView({ ...FIT_VIEW, duration: 200 }), 120);
    return () => window.clearTimeout(timer);
  }, [edgeCount, fitView, nodeCount]);

  useEffect(() => {
    canvasRenders.current += 1;
    canvasRef.current?.setAttribute("data-canvas-renders", String(canvasRenders.current));
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (canvas.clientWidth < 40 || canvas.clientHeight < 40) return;
        void fitView(FIT_VIEW);
      });
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [fitView]);

  const active = results.find((result) => result.testId === activeResultId) ?? results.at(-1);
  const latest = activity.at(-1);

  const nodes: LabFlowNode[] = useMemo(
    () =>
      architecture.nodes.map((node) => {
        const sample = active?.simulation.nodes.find((item) => item.nodeId === node.id);
        const mark = latest?.newNodeIds.includes(node.id) ? "new" : latest?.changedNodeIds.includes(node.id) ? "changed" : undefined;
        return {
          id: node.id,
          type: "lab",
          position: node.position,
          selected: node.id === selectedNodeId,
          data: {
            label: node.label,
            componentType: node.type,
            health: sample?.health ?? "idle",
            mark,
            metrics: sample
              ? [`${Math.round(sample.utilization * 100)}% util`, `${sample.latencyMs} ms`]
              : [`${node.config.replicas} ${node.config.replicas === 1 ? "replica" : "replicas"}`],
          },
        };
      }),
    [architecture.nodes, active, selectedNodeId, latest],
  );

  const edges: Edge[] = useMemo(
    () =>
      architecture.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label || (edge.boundary !== "none" ? edge.boundary : undefined),
        animated: Boolean(active),
        style: {
          stroke: edge.kind === "async" ? "#38bdf8" : "#e4e4e7",
          strokeWidth: 2,
          strokeDasharray: edge.boundary === "none" ? undefined : "6 4",
        },
      })),
    [architecture.edges, active],
  );

  const connectPair = (sourceId: string, targetId: string) => {
    const blocked = pairError(sourceId, targetId);
    if (blocked) {
      setNotice(blocked);
      return;
    }
    const error = dispatch({ type: "connect_components", sourceId, targetId });
    setNotice(error);
  };

  const onConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    connectPair(connection.source, connection.target);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pb-2">
        <AddComponentDialog />
        <Button
          size="sm"
          variant={connectFromId ? "default" : "ghost"}
          data-testid="connect-mode"
          onClick={() => beginConnect(connectFromId ? null : selectedNodeId)}
        >
          {connectFromId ? "Connecting…" : "Connect"}
        </Button>
        <Button size="sm" variant="ghost" data-testid="fit-canvas" onClick={() => fitView(FIT_VIEW)}>
          Fit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid="clean-up-diagram"
          disabled={nodeCount === 0}
          onClick={() => {
            dispatch({ type: "layout_diagram" });
            window.setTimeout(() => fitView({ ...FIT_VIEW, duration: 200 }), 40);
          }}
        >
          Clean up
        </Button>
        <span className={`truncate text-xs ${notice ? "text-amber-500" : "text-muted-foreground"}`} data-testid="connect-notice">
          {notice ?? "Drag a handle onto another component to connect."}
        </span>
      </div>
      <div ref={canvasRef} className="min-h-0 flex-1" data-testid="architecture-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          minZoom={0.35}
          maxZoom={1.25}
          nodesConnectable
          connectionRadius={28}
          connectionLineComponent={ConnectionPickWhip}
          onConnect={onConnect}
          isValidConnection={(connection) => {
            if (!connection.source || !connection.target) return true;
            return pairError(connection.source, connection.target) === null;
          }}
          onConnectEnd={(_, state) => {
            if (state.isValid === false && state.toNode) {
              setNotice(pairError(state.fromNode?.id, state.toNode.id) ?? "Those components cannot connect.");
            }
          }}
          onNodeClick={(_, node) => {
            if (connectFromId && connectFromId !== node.id) {
              connectPair(connectFromId, node.id);
              beginConnect(null);
              return;
            }
            selectNode(node.id);
            if (connectFromId === null) return;
          }}
          onEdgeClick={(_, edge) => selectEdge(edge.id)}
          onNodeDragStop={(_, node) => {
            dispatch({ type: "move_component", nodeId: node.id, position: node.position });
          }}
        >
          <Background gap={22} size={1} color="color-mix(in oklch, var(--foreground) 12%, transparent)" />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}

export const CanvasPanel = memo(function CanvasPanel() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  );
});
