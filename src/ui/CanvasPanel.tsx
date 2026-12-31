import { useEffect, useMemo } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button } from "@/components/ui/button";
import { useLabStore } from "../store/lab-store";
import { LabNode, type LabFlowNode } from "./LabNode";

const nodeTypes: NodeTypes = { lab: LabNode };

function CanvasInner() {
  const architecture = useLabStore((state) => state.architecture);
  const results = useLabStore((state) => state.results);
  const activeResultId = useLabStore((state) => state.activeResultId);
  const selectedNodeId = useLabStore((state) => state.selectedNodeId);
  const connectFromId = useLabStore((state) => state.connectFromId);
  const selectNode = useLabStore((state) => state.selectNode);
  const selectEdge = useLabStore((state) => state.selectEdge);
  const beginConnect = useLabStore((state) => state.beginConnect);
  const dispatch = useLabStore((state) => state.dispatch);
  const { fitView } = useReactFlow();
  const nodeCount = architecture.nodes.length;
  const edgeCount = architecture.edges.length;

  useEffect(() => {
    const timer = window.setTimeout(() => fitView({ padding: 0.4, duration: 200 }), 120);
    return () => window.clearTimeout(timer);
  }, [edgeCount, fitView, nodeCount]);

  const active = results.find((result) => result.testId === activeResultId) ?? results.at(-1);

  const nodes: LabFlowNode[] = useMemo(
    () =>
      architecture.nodes.map((node) => {
        const sample = active?.simulation.nodes.find((item) => item.nodeId === node.id);
        return {
          id: node.id,
          type: "lab",
          position: node.position,
          selected: node.id === selectedNodeId,
          data: {
            label: node.label,
            componentType: node.type,
            health: sample?.health ?? "idle",
            metrics: sample
              ? [
                  `${node.config.replicas} replicas`,
                  `${Math.round(sample.utilization * 100)}% util`,
                  `${sample.queueDepth} queued`,
                  `${sample.latencyMs} ms`,
                ]
              : [`${node.config.replicas} replicas`, node.trustZone],
          },
        };
      }),
    [architecture.nodes, active, selectedNodeId],
  );

  const edges: Edge[] = useMemo(
    () =>
      architecture.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label || (edge.boundary !== "none" ? edge.boundary : edge.kind),
        animated: Boolean(active),
        style: {
          stroke: edge.kind === "async" ? "#38bdf8" : "#e4e4e7",
          strokeWidth: 2,
          strokeDasharray: edge.boundary === "none" ? undefined : "6 4",
        },
      })),
    [architecture.edges, active],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-2 py-1">
        <Button
          size="sm"
          variant={connectFromId ? "default" : "outline"}
          data-testid="connect-mode"
          onClick={() => beginConnect(connectFromId ? null : selectedNodeId)}
        >
          {connectFromId ? "Connecting…" : "Connect"}
        </Button>
        <Button size="sm" variant="outline" data-testid="fit-canvas" onClick={() => fitView({ padding: 0.2 })}>
          Fit
        </Button>
        <span className="text-xs text-muted-foreground">Solid edges are synchronous. Dashed edges cross a boundary. Blue edges are asynchronous.</span>
      </div>
      <div className="min-h-0 flex-1" data-testid="architecture-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          onNodeClick={(_, node) => {
            if (connectFromId && connectFromId !== node.id) {
              dispatch({ type: "connect_components", sourceId: connectFromId, targetId: node.id });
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
          <Background />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}

export function CanvasPanel() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  );
}
