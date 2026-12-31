import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SCENARIOS } from "../scenarios/catalog";
import type { Difficulty, InterviewMode, Track } from "../domain/types";
import { useLabStore } from "../store/lab-store";

export function Dashboard() {
  const attempts = useLabStore((state) => state.attempts);
  const startScenario = useLabStore((state) => state.startScenario);
  const startSandbox = useLabStore((state) => state.startSandbox);
  const mode = useLabStore((state) => state.mode);
  const setMode = useLabStore((state) => state.setMode);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const setView = useLabStore((state) => state.setView);
  const [track, setTrack] = useState<Track | "all">("all");
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");

  const rows = useMemo(() => {
    return SCENARIOS.filter((scenario) => (track === "all" || scenario.track === track) && (difficulty === "all" || scenario.difficulty === difficulty));
  }, [track, difficulty]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Architecture Lab</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Build an architecture, run a simulated workload, and revise the design from the evidence.
          </p>
        </div>
        <Button data-testid="open-sandbox" onClick={() => startSandbox()}>Open sandbox</Button>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl bg-muted/60 p-1">
          {(["guided", "tutor", "interview", "sandbox", "drill"] as InterviewMode[]).map((item) => (
            <Button key={item} size="sm" variant={mode === item ? "default" : "ghost"} data-testid={`mode-${item}`} disabled={interviewLocked} onClick={() => setMode(item)}>{item}</Button>
          ))}
        </div>
        <select className="h-8 rounded-lg border border-border bg-background px-2 text-sm" value={track} onChange={(event) => setTrack(event.target.value as Track | "all")}>
          <option value="all">All tracks</option>
          <option value="distributed">Distributed Systems</option>
          <option value="agentic">Agentic AI Engineering</option>
          <option value="frontend">Frontend Architecture</option>
        </select>
        <select className="h-8 rounded-lg border border-border bg-background px-2 text-sm" value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty | "all")}>
          <option value="all">All difficulties</option>
          <option value="foundational">Foundational</option>
          <option value="intermediate">Intermediate</option>
          <option value="senior">Senior</option>
          <option value="staff">Staff</option>
        </select>
      </div>
      {interviewLocked && (
        <p className="mt-3 text-sm text-amber-500">
          A formal interview is locked. Return to the workspace to continue it, or abandon it before switching to tutor mode.
          <Button className="ml-2" size="sm" variant="outline" onClick={() => setView("workspace")}>Return to attempt</Button>
        </p>
      )}
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {rows.map((scenario) => {
          const history = attempts.filter((attempt) => attempt.scenarioId === scenario.id);
          const best = history.reduce((max, attempt) => Math.max(max, attempt.bestScore ?? 0), 0);
          const complete = history.some((attempt) => attempt.completedAt);
          return (
            <article key={scenario.id} className="flex flex-col rounded-2xl border border-border/80 bg-card p-5">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{scenario.track} · {scenario.difficulty}</p>
              <h2 className="mt-2 text-lg font-medium tracking-tight">{scenario.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{scenario.summary}</p>
              <p className="mt-3 text-xs text-muted-foreground">{scenario.durationMin} min · {scenario.patterns.join(", ")}</p>
              <p className="mt-1 text-xs">{complete ? `Completed · best ${best}` : history.length ? "In progress" : "Not started"}</p>
              <Button className="mt-4 self-start" data-testid={`start-${scenario.id}`} onClick={() => void startScenario(scenario.id, mode === "sandbox" ? "guided" : mode)}>
                Start
              </Button>
            </article>
          );
        })}
      </div>
    </main>
  );
}
