import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button } from "@/components/ui/button";
import { catalogEntry } from "../domain/catalog";
import { connectionError } from "../domain/connections";
import { useLabStore } from "../store/lab-store";
import { AddComponentDialog } from "./AddComponentDialog";
import { ConnectionPickWhip } from "./ConnectionPickWhip";
import { InspectorPanel } from "./InspectorPanel";
import { LabEdge, type LabFlowEdge } from "./LabEdge";
import { LabNode, type LabFlowNode, type LabNodeData } from "./LabNode";
import { nodeAccessibleName, nodeMetric } from "./node-display";
import { interviewDiagnosisHidden, interviewSafeMetric, visibleOutcome } from "./phase3-presentation";
import { freshnessFor, permittedEvidenceIds, selectedOutcome } from "./workspace-evidence";
import { getScenario } from "../scenarios/catalog";

const nodeTypes: NodeTypes = { lab: LabNode };
const edgeTypes: EdgeTypes = { lab: LabEdge };
const FIT_VIEW = { padding: "24px", maxZoom: 1, minZoom: 0.2 } as const;

function pairError(sourceId: string | null | undefined, targetId: string | null | undefined): string | null {
  if (!sourceId || !targetId) return "Drop the connection on another component";
  const nodes = useLabStore.getState().architecture.nodes;
  const source = nodes.find((node) => node.id === sourceId);
  const target = nodes.find((node) => node.id === targetId);
  if (!source || !target) return "Both components must exist";
  if (source.id === target.id) return "A component cannot connect to itself";
  return connectionError(source, target);
}

function useDesktop() {
  const [desktop, setDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}

function CanvasInner() {
  const architecture = useLabStore((state) => state.architecture);
  const activity = useLabStore((state) => state.activity);
  const results = useLabStore((state) => state.results);
  const activeResultId = useLabStore((state) => state.activeResultId);
  const evidenceKeys = useLabStore((state) => state.evidenceKeys);
  const seed = useLabStore((state) => state.seed);
  const scenarioId = useLabStore((state) => state.scenarioId);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const reportPresent = useLabStore((state) => Boolean(state.report));
  const selectedNodeId = useLabStore((state) => state.selectedNodeId);
  const selectedEdgeId = useLabStore((state) => state.selectedEdgeId);
  const connectFromId = useLabStore((state) => state.connectFromId);
  const selectNode = useLabStore((state) => state.selectNode);
  const selectEdge = useLabStore((state) => state.selectEdge);
  const beginConnect = useLabStore((state) => state.beginConnect);
  const dispatch = useLabStore((state) => state.dispatch);
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const [notice, setNotice] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const desktop = useDesktop();
  const nodeCount = architecture.nodes.length;
  const edgeCount = architecture.edges.length;

  const fit = useCallback((duration = 0) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void fitView({ ...FIT_VIEW, duration: reduce ? 0 : duration });
  }, [fitView]);

  useEffect(() => {
    const timer = window.setTimeout(() => fit(200), 120);
    return () => window.clearTimeout(timer);
  }, [edgeCount, fit, nodeCount]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (canvas.clientWidth < 40 || canvas.clientHeight < 40) return;
        fit();
      });
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [fit]);

  const scenario = scenarioId ? getScenario(scenarioId) ?? null : null;
  const active = visibleOutcome(selectedOutcome(results, activeResultId, permittedEvidenceIds(scenario, reportPresent)), reportPresent);
  const diagnosisHidden = interviewDiagnosisHidden(interviewLocked, reviewUnlocked);
  const stale = Boolean(active && freshnessFor(active.testId, evidenceKeys, architecture, seed, scenarioId ?? "", active, scenario) !== "current");
  const latest = activity.at(-1);
  const selected = architecture.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedEdge = architecture.edges.find((edge) => edge.id === selectedEdgeId) ?? null;
  const sample = active?.simulation?.nodes.find((node) => node.nodeId === selected?.id);

  const closeInspector = useCallback(() => {
    const nodeId = useLabStore.getState().selectedNodeId;
    const label = useLabStore.getState().architecture.nodes.find((node) => node.id === nodeId)?.label;
    selectNode(null);
    selectEdge(null);
    if (!label) return;
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-testid="node-${label}"]`)?.closest<HTMLElement>(".react-flow__node")?.focus();
    }, 0);
  }, [selectEdge, selectNode]);

  const nodes: LabFlowNode[] = useMemo(
    () =>
      architecture.nodes.map((node) => {
        const nodeSample = active?.simulation?.nodes.find((item) => item.nodeId === node.id);
        const mark = latest?.newNodeIds.includes(node.id) ? "new" : latest?.changedNodeIds.includes(node.id) ? "changed" : undefined;
        const data: LabNodeData = {
          label: node.label,
          componentType: node.type,
          family: catalogEntry(node.type).family,
          replicas: node.config.replicas,
          health: nodeSample?.health ?? "idle",
          utilization: nodeSample?.utilization ?? null,
          throughput: nodeSample?.throughput ?? null,
          queueDepth: nodeSample?.queueDepth ?? null,
          mark,
          stale,
          diagnosisHidden,
        };
        return {
          id: node.id,
          type: "lab",
          position: node.position,
          selected: node.id === selectedNodeId,
          ariaLabel: diagnosisHidden
            ? `${data.label}, ${interviewSafeMetric(data)}`
            : nodeAccessibleName(data.label, data.health, nodeMetric(data)),
          data,
        };
      }),
    [architecture.nodes, active, selectedNodeId, latest, stale, diagnosisHidden],
  );

  const edges: LabFlowEdge[] = useMemo(
    () =>
      architecture.edges.map((edge) => ({
        id: edge.id,
        type: "lab",
        source: edge.source,
        target: edge.target,
        selected: edge.id === selectedEdgeId,
        label: edge.label || undefined,
        data: { kind: edge.kind, boundary: edge.boundary },
      })),
    [architecture.edges, selectedEdgeId],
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
    <div className="relative flex h-full min-h-0">
      <div ref={canvasRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden" data-testid="architecture-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          fitViewOptions={FIT_VIEW}
          minZoom={0.2}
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
          }}
          onEdgeClick={(_, edge) => selectEdge(edge.id)}
          onPaneClick={() => {
            selectNode(null);
            selectEdge(null);
          }}
          onNodeDragStop={(_, node) => {
            dispatch({ type: "move_component", nodeId: node.id, position: node.position });
          }}
        >
          <Background gap={22} size={1} color="color-mix(in oklch, var(--foreground) 12%, transparent)" />
        </ReactFlow>
        {nodeCount === 0 && (
          <p className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center text-sm text-muted-foreground">
            Add a Client to start
          </p>
        )}
      </div>
      {desktop && (selected || selectedEdge) && (
        <div className="w-[296px] shrink-0 overflow-auto border-l border-border bg-panel p-2">
          <InspectorPanel node={selected} edge={selected ? null : selectedEdge} sample={sample} diagnosisHidden={diagnosisHidden} onClose={closeInspector} />
        </div>
      )}
      <div className={`pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2 ${desktop && (selected || selectedEdge) ? "max-w-[calc(100%-296px-1.5rem)]" : "max-w-[calc(100%-1.5rem)]"}`}>
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md border border-border bg-panel p-1">
          <AddComponentDialog />
          <Button
            size="sm"
            variant={connectFromId ? "default" : "ghost"}
            data-testid="connect-mode"
            onClick={() => beginConnect(connectFromId ? null : selectedNodeId)}
          >
            {connectFromId ? "Connecting…" : "Connect"}
          </Button>
          <Button size="sm" variant="ghost" aria-label="Zoom out" onClick={() => zoomOut()}>
            −
          </Button>
          <Button size="sm" variant="ghost" aria-label="Zoom in" onClick={() => zoomIn()}>
            +
          </Button>
          <Button size="sm" variant="ghost" data-testid="fit-canvas" onClick={() => fit(200)}>
            Fit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            data-testid="clean-up-diagram"
            disabled={nodeCount === 0}
            onClick={() => {
              dispatch({ type: "layout_diagram" });
              window.setTimeout(() => fit(200), 40);
            }}
          >
            Clean up
          </Button>
        </div>
        {(notice || (nodeCount >= 2 && edgeCount === 0 && !selected && !selectedEdge)) && (
          <span className={`pointer-events-auto max-w-full text-xs ${notice ? "whitespace-normal text-load" : "truncate text-muted-foreground"}`} data-testid="connect-notice">
            {notice ?? "Drag a handle onto another component to connect."}
          </span>
        )}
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
