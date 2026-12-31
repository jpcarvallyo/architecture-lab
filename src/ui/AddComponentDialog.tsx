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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const catalog = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return CATALOG;
    return CATALOG.filter((entry) => entry.label.toLowerCase().includes(lower) || entry.type.includes(lower));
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
        size="icon-sm"
        variant="ghost"
        data-testid="add-component"
        aria-label="Add component"
        title="Add component"
        onClick={() => setOpen(true)}
      >
        <Plus />
      </Button>
      <DialogContent className="sm:max-w-md" data-testid="add-component-dialog">
        <DialogHeader>
          <DialogTitle>Add component</DialogTitle>
          <DialogDescription>Choose a component to place on the canvas.</DialogDescription>
        </DialogHeader>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter catalog"
          data-testid="catalog-filter"
          autoFocus
        />
        <div className="max-h-[min(24rem,60vh)] space-y-1 overflow-auto">
          {catalog.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No components match that filter.</p>
          ) : catalog.map((entry) => (
            <button
              key={entry.type}
              type="button"
              data-testid={`add-${entry.type}`}
              className="block w-full rounded-lg px-2 py-1.5 text-left text-sm text-foreground/90 hover:bg-muted"
              onClick={() => add(entry.type)}
            >
              <span className="block">{entry.label}</span>
              <span className="block text-xs text-muted-foreground">{entry.summary}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
