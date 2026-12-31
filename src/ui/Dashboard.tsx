import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SCENARIOS } from "../scenarios/catalog";
import type { Difficulty, InterviewMode, Track } from "../domain/types";
import { useLabStore } from "../store/lab-store";
import { attemptObservations, MODE_GUIDE, unfinishedAttempt } from "./phase3-presentation";

const MODES: InterviewMode[] = ["guided", "tutor", "interview", "sandbox", "drill"];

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
  const [selectedId, setSelectedId] = useState(SCENARIOS[0]?.id ?? "");

  const rows = useMemo(() => {
    return SCENARIOS.filter((scenario) => (track === "all" || scenario.track === track) && (difficulty === "all" || scenario.difficulty === difficulty));
  }, [track, difficulty]);
  const selected = rows.find((scenario) => scenario.id === selectedId) ?? rows[0] ?? null;
  const resume = unfinishedAttempt(attempts);
  const observations = attemptObservations(attempts);
  const guide = MODE_GUIDE[mode];

  const startSelected = () => {
    if (mode === "sandbox" || !selected) {
      startSandbox();
      return;
    }
    void startScenario(selected.id, mode);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight">Architecture Lab</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Build an architecture, run a simulated workload, and revise the design from the evidence.
          </p>
        </div>
        <Button data-testid="open-sandbox" onClick={() => startSandbox()}>Open sandbox</Button>
      </div>

      {resume && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-border py-4">
          <div>
            <p className="text-[15px] font-medium">An unfinished attempt is still open.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {SCENARIOS.find((scenario) => scenario.id === resume.scenarioId)?.title ?? resume.scenarioId} · {resume.mode} · revision {resume.architecture.revision}
            </p>
          </div>
          <Button data-testid="resume-attempt" onClick={() => void startScenario(resume.scenarioId, resume.mode)}>
            Resume
          </Button>
        </section>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <select className="h-8 rounded-lg border border-border bg-background px-2 text-sm" value={track} onChange={(event) => setTrack(event.target.value as Track | "all")} aria-label="Track">
          <option value="all">All tracks</option>
          <option value="distributed">Distributed Systems</option>
          <option value="agentic">Agentic AI Engineering</option>
          <option value="frontend">Frontend Architecture</option>
        </select>
        <select className="h-8 rounded-lg border border-border bg-background px-2 text-sm" value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty | "all")} aria-label="Difficulty">
          <option value="all">All difficulties</option>
          <option value="foundational">Foundational</option>
          <option value="intermediate">Intermediate</option>
          <option value="senior">Senior</option>
          <option value="staff">Staff</option>
        </select>
      </div>

      {interviewLocked && (
        <p className="mt-3 text-sm text-load">
          A formal interview is locked. Return to the workspace to continue it, or abandon it before switching to tutor mode.
          <Button className="ml-2" size="sm" variant="outline" onClick={() => setView("workspace")}>Return to attempt</Button>
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
        <section>
          <h2 className="text-sm font-medium">Scenarios</h2>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {rows.map((scenario) => {
              const history = attempts.filter((attempt) => attempt.scenarioId === scenario.id);
              const best = history.reduce((max, attempt) => Math.max(max, attempt.bestScore ?? 0), 0);
              const complete = history.some((attempt) => attempt.completedAt);
              const active = selected?.id === scenario.id;
              return (
                <li key={scenario.id}>
                  <button
                    type="button"
                    className={`flex w-full flex-col gap-1 px-2 py-3 text-left ${active ? "bg-muted" : ""}`}
                    onClick={() => setSelectedId(scenario.id)}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">{scenario.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{scenario.durationMin} min</span>
                    </span>
                    <span className="text-sm leading-5 text-muted-foreground">{scenario.summary}</span>
                    <span className="text-xs text-muted-foreground">{scenario.track} · {scenario.difficulty} · {scenario.patterns.join(", ")}</span>
                    <span className="text-xs">{complete ? `Completed · best ${best}` : history.length ? "In progress" : "Not started"}</span>
                  </button>
                  <div className="px-2 pb-3">
                    <Button size="sm" data-testid={`start-${scenario.id}`} onClick={() => void startScenario(scenario.id, mode === "sandbox" ? "guided" : mode)}>
                      Start
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h2 className="text-sm font-medium">How do you want to work on it?</h2>
          <div className="mt-2 space-y-2">
            {MODES.map((item) => (
              <label key={item} className="flex cursor-pointer gap-2 rounded-md border border-border p-2">
                <input
                  type="radio"
                  name="learning-mode"
                  data-testid={`mode-${item}`}
                  checked={mode === item}
                  disabled={interviewLocked}
                  onChange={() => setMode(item)}
                />
                <span>
                  <span className="block text-sm font-medium">{MODE_GUIDE[item].title}</span>
                  <span className="block text-xs leading-5 text-muted-foreground">{MODE_GUIDE[item].detail}</span>
                </span>
              </label>
            ))}
          </div>
          <dl className="mt-3 space-y-1 text-xs text-muted-foreground">
            <div className="flex justify-between gap-3"><dt>You start with</dt><dd>{guide.start}</dd></div>
            <div className="flex justify-between gap-3"><dt>Companion</dt><dd>{guide.companion}</dd></div>
            <div className="flex justify-between gap-3"><dt>Score</dt><dd>{guide.score}</dd></div>
          </dl>
          <Button className="mt-4 w-full" disabled={interviewLocked} onClick={startSelected}>
            {mode === "sandbox" ? "Open sandbox" : `Start in ${guide.title} mode`}
          </Button>
        </section>
      </div>

      {observations.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-medium">What your attempts show</h2>
          <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
            {observations.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </section>
      )}
    </main>
  );
}
