import { useEffect, useMemo, useState } from "react";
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
import { ConnectionPickWhip } from "./ConnectionPickWhip";
import { LabNode, type LabFlowNode } from "./LabNode";

const nodeTypes: NodeTypes = { lab: LabNode };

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
        <span className="text-xs text-muted-foreground" data-testid="connect-notice">
          {notice ?? "Drag from a right handle to a left handle. Solid edges are synchronous. Dashed edges cross a boundary. Blue edges are asynchronous."}
        </span>
      </div>
      <div className="min-h-0 flex-1" data-testid="architecture-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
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
