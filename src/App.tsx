import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { loadModelOptIn, loadTheme, saveTheme } from "./persistence/db";
import { useLabStore } from "./store/lab-store";
import { ConceptsView, ProgressView } from "./ui/ProgressView";
import { Dashboard } from "./ui/Dashboard";
import { ReportView } from "./ui/ReportView";
import { Workspace } from "./ui/Workspace";

export default function App() {
  const view = useLabStore((state) => state.view);
  const theme = useLabStore((state) => state.theme);
  const setTheme = useLabStore((state) => state.setTheme);
  const setView = useLabStore((state) => state.setView);
  const paletteOpen = useLabStore((state) => state.paletteOpen);
  const setPaletteOpen = useLabStore((state) => state.setPaletteOpen);
  const undo = useLabStore((state) => state.undo);
  const redo = useLabStore((state) => state.redo);
  const refreshAttempts = useLabStore((state) => state.refreshAttempts);
  const restoreSession = useLabStore((state) => state.restoreSession);
  const setModelOptIn = useLabStore((state) => state.setModelOptIn);

  useEffect(() => {
    void loadTheme().then((saved) => setTheme(saved));
    void loadModelOptIn().then((saved) => setModelOptIn(saved));
    void refreshAttempts();
    void restoreSession();
  }, [refreshAttempts, restoreSession, setModelOptIn, setTheme]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    void saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(!useLabStore.getState().paletteOpen);
      }
      if (meta && event.key.toLowerCase() === "z" && event.shiftKey) {
        event.preventDefault();
        redo();
      } else if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [redo, setPaletteOpen, undo]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="flex h-12 items-center justify-between gap-3 border-b border-border/80 px-4">
        <button type="button" className="shrink-0 text-sm font-medium tracking-tight" onClick={() => setView("dashboard")}>Architecture Lab</button>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setView("progress")}>Progress</Button>
          <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => setView("concepts")}>Concepts</Button>
          <Button size="sm" variant="ghost" data-testid="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? "Light" : "Dark"}
          </Button>
          <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => setPaletteOpen(true)}>Commands</Button>
          <Button size="sm" variant="ghost" className="sm:hidden" onClick={() => setPaletteOpen(true)}>Menu</Button>
        </div>
      </header>
      {view === "dashboard" && <Dashboard />}
      {view === "workspace" && <Workspace />}
      {view === "report" && <ReportView />}
      {view === "progress" && <ProgressView />}
      {view === "concepts" && <ConceptsView />}
      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <CommandInput placeholder="Jump to a view or undo" />
        <CommandList>
          <CommandEmpty>No matching command.</CommandEmpty>
          <CommandGroup heading="Workspace">
            <CommandItem onSelect={() => { setView("dashboard"); setPaletteOpen(false); }}>Dashboard</CommandItem>
            <CommandItem onSelect={() => { undo(); setPaletteOpen(false); }}>Undo</CommandItem>
            <CommandItem onSelect={() => { redo(); setPaletteOpen(false); }}>Redo</CommandItem>
            <CommandItem onSelect={() => { setView("progress"); setPaletteOpen(false); }}>Progress</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}
