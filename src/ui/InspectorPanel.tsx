import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { catalogEntry } from "../domain/catalog";
import type { ArchitectureEdge, ArchitectureNode, ComponentConfig } from "../domain/types";
import type { NodeSample } from "../simulation/types";
import { useLabStore } from "../store/lab-store";
import { interviewSafeMetric } from "./phase3-presentation";

export function InspectorPanel({
  node,
  edge,
  sample,
  diagnosisHidden = false,
  onClose,
}: {
  node: ArchitectureNode | null;
  edge: ArchitectureEdge | null;
  sample: NodeSample | undefined;
  diagnosisHidden?: boolean;
  onClose: () => void;
}) {
  const dispatch = useLabStore((state) => state.dispatch);
  const nodeCount = useLabStore((state) => state.architecture.nodes.length);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const configured = node && catalogEntry(node.type).fields.includes("replicas") && catalogEntry(node.type).fields.includes("capacityPerReplica")
    ? node.config.replicas * node.config.capacityPerReplica
    : null;

  return (
    <div
      ref={panel}
      data-testid="inspector-panel"
      className="nodrag nopan nowheel h-full w-full overflow-auto rounded-md border border-line-strong bg-panel p-3 text-[13px]"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-medium">{node?.label ?? (edge ? "Connection" : "Inspector")}</p>
        <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}>Close</Button>
      </div>
      {node ? (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">{catalogEntry(node.type).summary}</p>
          {configured !== null && (
            <div className="flex items-center justify-between gap-2">
              <span>Replicas</span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Decrease replicas"
                  onClick={() => dispatch({ type: "update_component", nodeId: node.id, config: { replicas: Math.max(1, node.config.replicas - 1) } })}
                >
                  −
                </Button>
                <span className="w-6 text-center font-mono">{node.config.replicas}</span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Increase replicas"
                  onClick={() => dispatch({ type: "update_component", nodeId: node.id, config: { replicas: node.config.replicas + 1 } })}
                >
                  +
                </Button>
              </div>
            </div>
          )}
          {configured !== null && (
            <p className="font-mono text-xs text-muted-foreground">
              {node.config.replicas} × {node.config.capacityPerReplica}/s = {configured}/s configured
            </p>
          )}
          {catalogEntry(node.type).fields.map((field) => (
            <label key={field} className="block text-xs">
              {field}
              <Input
                data-testid={`prop-${node.id}-${field}`}
                className="mt-1"
                value={String(node.config[field])}
                onChange={(event) => {
                  const current = node.config[field];
                  const raw = event.target.value;
                  const value = typeof current === "number" ? Number(raw) : typeof current === "boolean" ? raw === "true" : raw;
                  dispatch({
                    type: "update_component",
                    nodeId: node.id,
                    config: { [field]: value } as Partial<ComponentConfig>,
                  });
                }}
              />
            </label>
          ))}
          <label className="block text-xs">Trust zone
            <Input className="mt-1" value={node.trustZone} onChange={(event) => dispatch({ type: "update_component", nodeId: node.id, trustZone: event.target.value })} />
          </label>
          <label className="block text-xs">Tenant scope
            <Input className="mt-1" value={node.tenantScope} onChange={(event) => dispatch({ type: "update_component", nodeId: node.id, tenantScope: event.target.value })} />
          </label>
          <label className="block text-xs">Data owner
            <Input className="mt-1" value={node.dataOwner} onChange={(event) => dispatch({ type: "update_component", nodeId: node.id, dataOwner: event.target.value })} />
          </label>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => dispatch({ type: "clone_component", nodeId: node.id })}>Clone</Button>
            <Button size="sm" variant="destructive" data-testid="remove-component" onClick={() => dispatch({ type: "remove_component", nodeId: node.id })}>Remove</Button>
          </div>
          {sample && (
            <div className="rounded border border-border p-2 text-xs">
              {diagnosisHidden ? (
                <p>{interviewSafeMetric({
                  componentType: node.type,
                  replicas: node.config.replicas,
                  health: sample.health,
                  utilization: sample.utilization,
                  throughput: sample.throughput,
                  queueDepth: sample.queueDepth,
                })}</p>
              ) : (
                <>
                  {sample.health !== "healthy" && <p className="font-medium">{sample.health === "warn" ? "near capacity" : sample.health === "saturated" ? "over capacity" : sample.health === "unavailable" ? "down" : sample.health}</p>}
                  <p>{sample.detail}</p>
                </>
              )}
            </div>
          )}
        </div>
      ) : edge ? (
        <div className="space-y-2">
          <p>{edge.source} → {edge.target}</p>
          <Input value={edge.label} aria-label="Connection label" onChange={(event) => dispatch({ type: "label_edge", edgeId: edge.id, label: event.target.value })} />
          <Button size="sm" variant="outline" onClick={() => dispatch({ type: "label_edge", edgeId: edge.id, label: edge.label, kind: edge.kind === "sync" ? "async" : "sync" })}>
            Mark {edge.kind === "sync" ? "async" : "sync"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => dispatch({ type: "label_edge", edgeId: edge.id, label: edge.label, boundary: "trust" })}>Trust boundary</Button>
          <Button size="sm" variant="destructive" onClick={() => dispatch({ type: "disconnect_components", edgeId: edge.id })}>Disconnect</Button>
        </div>
      ) : (
        <p className="text-sm leading-6 text-muted-foreground">Select a component to edit its capacity, or a connection to change how it runs.</p>
      )}
      {nodeCount >= 2 && (
        <Button
          className="mt-3"
          size="sm"
          variant="ghost"
          onClick={() => {
            const ids = useLabStore.getState().architecture.nodes.slice(0, 2).map((item) => item.id);
            if (ids.length === 2) dispatch({ type: "group_components", nodeIds: ids, label: "Group" });
          }}
        >
          Group first two
        </Button>
      )}
    </div>
  );
}
