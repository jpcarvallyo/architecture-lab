import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { openConceptLibrary, parseConceptPath, writePath } from "./concepts/routes";
import { loadModelOptIn, loadTheme, saveTheme } from "./persistence/db";
import { useLabStore } from "./store/lab-store";
import { ConceptsView, ProgressView } from "./ui/ProgressView";
import { Dashboard } from "./ui/Dashboard";
import { Logo } from "./ui/Logo";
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
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    void loadTheme().then((saved) => setTheme(saved));
    void loadModelOptIn().then((saved) => setModelOptIn(saved));
    void refreshAttempts();
    void restoreSession().then(() => {
      if (parseConceptPath(window.location.pathname).kind !== "none") {
        useLabStore.getState().setView("concepts");
      }
      setSessionReady(true);
    });
  }, [refreshAttempts, restoreSession, setModelOptIn, setTheme]);

  useEffect(() => {
    if (!sessionReady) return;
    if (view === "concepts") {
      if (parseConceptPath(window.location.pathname).kind === "none") writePath("/concepts");
      return;
    }
    if (window.location.pathname !== "/") writePath("/");
  }, [sessionReady, view]);

  useEffect(() => {
    const onPop = () => {
      const route = parseConceptPath(window.location.pathname);
      if (route.kind !== "none") {
        setView("concepts");
        return;
      }
      const state = useLabStore.getState();
      if (state.view === "concepts") setView(state.attemptId ? "workspace" : "dashboard");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setView]);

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
      {view !== "workspace" && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/80 px-4 py-1">
          <button type="button" className="shrink-0 text-sm font-medium tracking-tight" onClick={() => setView("dashboard")}>
            <Logo />
          </button>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setView("progress")}>Progress</Button>
            <Button size="sm" variant="ghost" onClick={() => { openConceptLibrary(); setView("concepts"); }}>Concepts</Button>
            <Button size="sm" variant="ghost" data-testid="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? "Light" : "Dark"}
            </Button>
            <Button size="sm" variant="ghost" className="sm:hidden" onClick={() => setPaletteOpen(true)}>Menu</Button>
          </div>
        </header>
      )}
      {view === "dashboard" && <Dashboard />}
      {view === "workspace" && <Workspace />}
      {view === "report" && <ReportView />}
      {view === "progress" && <ProgressView />}
      {view === "concepts" && sessionReady && <ConceptsView />}
      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <CommandInput placeholder="Jump to a view or undo" />
        <CommandList>
          <CommandEmpty>No matching command.</CommandEmpty>
          <CommandGroup heading="Workspace">
            <CommandItem onSelect={() => { setView("dashboard"); setPaletteOpen(false); }}>Dashboard</CommandItem>
            <CommandItem onSelect={() => { undo(); setPaletteOpen(false); }}>Undo</CommandItem>
            <CommandItem onSelect={() => { redo(); setPaletteOpen(false); }}>Redo</CommandItem>
            <CommandItem onSelect={() => { setView("progress"); setPaletteOpen(false); }}>Progress</CommandItem>
            <CommandItem onSelect={() => { openConceptLibrary(); setView("concepts"); setPaletteOpen(false); }}>Concepts</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}
