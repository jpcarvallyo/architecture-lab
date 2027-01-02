import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { conceptPagesOpen } from "../concepts/access";
import { CONCEPTS, TRACK_LABEL, conceptById, type ConceptTrack } from "../concepts/library";
import { CONCEPT_ROUTE_EVENT, conceptHasLesson, conceptPath, parseConceptPath, writePath, type ConceptRoute } from "../concepts/routes";
import { BACKPRESSURE } from "../learning/backpressure-lesson";
import { questionFor } from "../learning/concept-questions";
import { loadAllProgress } from "../learning/learning-db";
import { dueConcepts, libraryStatus } from "../learning/library";
import type { LessonProgress } from "../learning/progress";
import { useLabStore } from "../store/lab-store";
import { BackpressureLesson } from "./lesson/BackpressureLesson";
import { ConceptLesson } from "./lesson/ConceptLesson";
import { ConceptHandbook } from "./ConceptHandbook";
import { ConceptReview } from "./ConceptReview";

function currentRoute(): ConceptRoute {
  if (typeof window === "undefined") return { kind: "library" };
  const parsed = parseConceptPath(window.location.pathname);
  return parsed.kind === "none" ? { kind: "library" } : parsed;
}

export function ConceptsView() {
  const setView = useLabStore((state) => state.setView);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const [route, setRoute] = useState<ConceptRoute>(currentRoute);
  const [progressById, setProgressById] = useState<Record<string, LessonProgress>>({});
  const [today] = useState(() => new Date());
  const open = conceptPagesOpen(interviewLocked, reviewUnlocked);
  const selectedId = route.kind === "concept" ? route.id : null;
  const selected = selectedId ? conceptById(selectedId) : undefined;
  const lessonOpen = open && selectedId === BACKPRESSURE.conceptId;
  const [lessonHeld, setLessonHeld] = useState(lessonOpen);
  if (lessonOpen && !lessonHeld) setLessonHeld(true);
  if (!lessonOpen && selectedId !== BACKPRESSURE.conceptId && lessonHeld) setLessonHeld(false);
  const drillOpen = open && Boolean(selectedId && selectedId !== BACKPRESSURE.conceptId && conceptHasLesson(selectedId));
  const dueIds = dueConcepts(progressById, today);

  const refreshLibrary = () => {
    void loadAllProgress().then((rows) => {
      setProgressById(Object.fromEntries(rows.map((row) => [row.conceptId, row])));
    });
  };

  useEffect(() => {
    const sync = () => setRoute(currentRoute());
    window.addEventListener("popstate", sync);
    window.addEventListener(CONCEPT_ROUTE_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(CONCEPT_ROUTE_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (route.kind !== "library" || !open) return;
    refreshLibrary();
  }, [open, route.kind]);

  const go = (next: Exclude<ConceptRoute, { kind: "none" }>, mode: "push" | "replace" = "push") => {
    writePath(conceptPath(next), mode);
    setRoute(next);
  };

  if (!open && !(lessonHeld && selectedId === BACKPRESSURE.conceptId)) {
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

  if (selected?.id === BACKPRESSURE.conceptId) {
    return (
      <BackpressureLesson
        reference={route.kind === "concept" && route.reference}
        onReference={() => go({ kind: "concept", id: selected.id, reference: true })}
        onCloseReference={() => go({ kind: "concept", id: selected.id, reference: false })}
        onBack={() => go({ kind: "library" })}
        onOpen={(id) => go({ kind: "concept", id, reference: false })}
      />
    );
  }

  if (selected && drillOpen) {
    return (
      <ConceptLesson
        key={selected.id}
        conceptId={selected.id}
        reference={route.kind === "concept" && route.reference}
        onReference={() => go({ kind: "concept", id: selected.id, reference: true })}
        onCloseReference={() => go({ kind: "concept", id: selected.id, reference: false })}
        onBack={() => go({ kind: "library" })}
        onOpen={(id) => go({ kind: "concept", id, reference: false })}
      />
    );
  }

  if (selected && route.kind === "concept" && route.reference) {
    return (
      <ConceptHandbook
        key={selected.id}
        concept={selected}
        onBack={() => go({ kind: "concept", id: selected.id, reference: false })}
        backLabel="Back to the lesson"
        onOpen={(id) => go({ kind: "concept", id, reference: false })}
        extraActions={<Button variant="ghost" onClick={() => go({ kind: "library" })}>Concept library</Button>}
      />
    );
  }

  if (selected) {
    return <ConceptHandbook key={selected.id} concept={selected} onBack={() => go({ kind: "library" })} onOpen={(id) => go({ kind: "concept", id, reference: false })} />;
  }

  return (
    <main className="mx-auto flex max-w-[1296px] flex-col gap-10 px-4 py-10 sm:px-[clamp(16px,5vw,72px)]" data-testid="concept-library">
      <Button variant="ghost" className="self-start" onClick={() => setView("dashboard")}>Dashboard</Button>
      {dueIds.length > 0 ? (
        <ConceptReview dueIds={dueIds} onChanged={refreshLibrary} />
      ) : (
        <h1 className="text-[34px] leading-[1.15] font-semibold tracking-tight">Concepts</h1>
      )}
      {CONCEPTS.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="concept-library-empty">No concepts are available.</p>
      ) : (
        <div className="flex flex-col gap-9 min-[800px]:flex-row min-[800px]:items-start min-[800px]:gap-12">
          <TrackColumn
            track="distributed"
            progressById={progressById}
            today={today}
            onOpen={(id) => go({ kind: "concept", id, reference: false })}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-9">
            <TrackColumn
              track="agentic"
              progressById={progressById}
              today={today}
              onOpen={(id) => go({ kind: "concept", id, reference: false })}
            />
            <TrackColumn
              track="frontend"
              progressById={progressById}
              today={today}
              onOpen={(id) => go({ kind: "concept", id, reference: false })}
            />
          </div>
        </div>
      )}
    </main>
  );
}

function TrackColumn({
  track,
  progressById,
  today,
  onOpen,
}: {
  track: ConceptTrack;
  progressById: Record<string, LessonProgress>;
  today: Date;
  onOpen: (id: string) => void;
}) {
  const concepts = CONCEPTS.filter((concept) => concept.track === track);
  return (
    <section className="min-w-0 flex-1">
      <h2 className="border-b border-border pb-2 text-[17px] font-semibold">{TRACK_LABEL[track]}</h2>
      <ul>
        {concepts.map((concept) => {
          const status = libraryStatus(progressById[concept.id], today);
          return (
            <li key={concept.id} className="border-b border-border">
              <button
                type="button"
                data-testid={`concept-open-${concept.id}`}
                className="flex min-h-11 w-full flex-col gap-1 py-3 text-left hover:bg-muted focus-visible:bg-muted"
                onClick={() => onOpen(concept.id)}
              >
                <span className="text-[15px] leading-snug font-medium">{questionFor(concept.id)}</span>
                <span className="flex justify-between gap-3 text-sm text-muted-foreground">
                  <span>{concept.title}</span>
                  <span className={`whitespace-nowrap ${status === "Due today" ? "font-semibold text-foreground" : ""}`} data-testid={`concept-status-${concept.id}`}>
                    {status}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
