import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CATALOG } from "../domain/catalog";
import { useLabStore } from "../store/lab-store";

export function AddComponentDialog() {
  const dispatch = useLabStore((state) => state.dispatch);
  const selected = useLabStore((state) => state.architecture.nodes.find((node) => node.id === state.selectedNodeId));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const catalog = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return CATALOG;
    return CATALOG.filter((entry) => (
      entry.label.toLowerCase().includes(lower)
      || entry.type.includes(lower)
      || entry.summary.toLowerCase().includes(lower)
    ));
  }, [query]);

  const add = (componentType: (typeof CATALOG)[number]["type"]) => {
    dispatch({ type: "add_component", componentType });
    setQuery("");
    window.setTimeout(() => setOpen(false), 0);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => {
      setOpen(next);
      if (!next) setQuery("");
    }}>
      <Button
        size="sm"
        variant="outline"
        data-testid="add-component"
        aria-label="Add component"
        title="Add component"
        onClick={() => setOpen(true)}
      >
        <Plus />
        Add component
      </Button>
      <DialogContent className="sm:max-w-lg" data-testid="add-component-dialog">
        <DialogHeader>
          <DialogTitle>{selected ? `Add after ${selected.label}` : "Add component"}</DialogTitle>
          <DialogDescription>Choose a component to place on the canvas.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by name or job"
            data-testid="catalog-filter"
            autoFocus
          />
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
        <div className="max-h-[min(24rem,60vh)] overflow-auto">
          {catalog.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No components match that filter.</p>
          ) : catalog.map((entry) => (
            <button
              key={entry.type}
              type="button"
              data-testid={`add-${entry.type}`}
              className="grid w-full grid-cols-[9rem_minmax(0,1fr)] gap-3 border-b border-border px-1 py-2 text-left text-sm hover:bg-muted"
              onClick={() => add(entry.type)}
            >
              <span className="font-medium">{entry.label}</span>
              <span className="text-xs leading-5 text-muted-foreground">{entry.summary}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
