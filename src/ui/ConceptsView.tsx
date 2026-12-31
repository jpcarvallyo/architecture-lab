import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { conceptPagesOpen } from "../concepts/access";
import { CONCEPTS, TRACK_LABEL, conceptById, type ConceptTrack } from "../concepts/library";
import { BACKPRESSURE } from "../learning/backpressure-lesson";
import { useLabStore } from "../store/lab-store";
import { BackpressureLesson } from "./lesson/BackpressureLesson";
import { ConceptHandbook } from "./ConceptHandbook";

const TRACKS: ConceptTrack[] = ["distributed", "agentic", "frontend"];

export function ConceptsView() {
  const setView = useLabStore((state) => state.setView);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [track, setTrack] = useState<ConceptTrack | "all">("all");
  const open = conceptPagesOpen(interviewLocked, reviewUnlocked);
  const selected = selectedId ? conceptById(selectedId) : undefined;
  const visible = useMemo(
    () => CONCEPTS.filter((concept) => track === "all" || concept.track === track),
    [track],
  );

  if (!open && selectedId !== BACKPRESSURE.conceptId) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-6" data-testid="concept-library-locked">
        <Button variant="ghost" onClick={() => setView("workspace")}>Return to attempt</Button>
        <h1 className="mt-2 text-2xl font-semibold">Concept library</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          A formal interview is locked. The concept handbook stays closed so it cannot be used as design advice. Return to the attempt, or abandon it before opening these pages.
        </p>
      </main>
    );
  }

  if (selectedId && !selected) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-6" data-testid="concept-page-error">
        <Button variant="ghost" onClick={() => setSelectedId(null)}>Concept library</Button>
        <h1 className="mt-2 text-2xl font-semibold">Concept not found</h1>
        <p className="mt-3 text-sm text-muted-foreground">That library entry is missing. Return to the list and choose another concept.</p>
      </main>
    );
  }

  if (selected?.id === BACKPRESSURE.conceptId) {
    return <BackpressureLesson onBack={() => setSelectedId(null)} onOpen={setSelectedId} />;
  }

  if (selected) {
    return <ConceptHandbook concept={selected} onBack={() => setSelectedId(null)} onOpen={setSelectedId} />;
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-6" data-testid="concept-library">
      <Button variant="ghost" onClick={() => setView("dashboard")}>Dashboard</Button>
      <h1 className="mt-2 text-2xl font-semibold">Concept library</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        An engineering handbook for distributed systems, agentic AI, and frontend architecture. Open a concept for the mechanism, the trade-offs, and a diagram of how it behaves.
      </p>
      {CONCEPTS.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground" data-testid="concept-library-empty">No concepts are available.</p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Concept tracks">
            <TrackFilter current={track} value="all" onChange={setTrack} label="All tracks" />
            {TRACKS.map((item) => (
              <TrackFilter key={item} current={track} value={item} onChange={setTrack} label={TRACK_LABEL[item]} />
            ))}
          </div>
          {visible.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">No concepts in this track.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border border-y border-border">
              {visible.map((concept) => (
                <li key={concept.id}>
                  <button
                    type="button"
                    data-testid={`concept-open-${concept.id}`}
                    className="flex w-full flex-col gap-1 px-2 py-3 text-left hover:bg-muted focus-visible:bg-muted"
                    onClick={() => setSelectedId(concept.id)}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">{concept.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{TRACK_LABEL[concept.track]}</span>
                    </span>
                    <span className="text-sm leading-5 text-muted-foreground">{concept.summary}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}

function TrackFilter({
  current,
  value,
  onChange,
  label,
}: {
  current: ConceptTrack | "all";
  value: ConceptTrack | "all";
  onChange: (value: ConceptTrack | "all") => void;
  label: string;
}) {
  const selected = current === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={`rounded-md border px-2 py-1 text-xs ${selected ? "border-foreground bg-muted" : "border-border"}`}
      onClick={() => onChange(value)}
    >
      {label}
    </button>
  );
}
