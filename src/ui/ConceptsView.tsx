import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { conceptPagesOpen } from "../concepts/access";
import { ConceptDiagram } from "../concepts/ConceptDiagram";
import { CONCEPTS, TRACK_LABEL, conceptById, relatedConcepts, type Concept, type ConceptTrack } from "../concepts/library";
import { useLabStore } from "../store/lab-store";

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

  if (!open) {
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

  if (selected) {
    return <ConceptPage concept={selected} onBack={() => setSelectedId(null)} onOpen={setSelectedId} />;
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

function ConceptPage({
  concept,
  onBack,
  onOpen,
}: {
  concept: Concept;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const related = relatedConcepts(concept);
  return (
    <main className="mx-auto max-w-4xl px-4 py-6" data-testid="concept-page">
      <Button variant="ghost" onClick={onBack}>Concept library</Button>
      <p className="mt-3 font-mono text-xs text-muted-foreground">{TRACK_LABEL[concept.track]}</p>
      <h1 className="mt-1 text-2xl font-semibold">{concept.title}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{concept.summary}</p>

      <Section title="Explanation" testId="concept-explanation">
        {concept.explanation.map((paragraph) => (
          <p key={paragraph} className="text-sm leading-6">{paragraph}</p>
        ))}
      </Section>

      <Section title="Real-world analogy" testId="concept-analogy">
        <p className="text-sm leading-6">{concept.analogy}</p>
      </Section>

      <Section title="Architecture visualization" testId="concept-visual">
        <ConceptDiagram id={concept.id} />
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{concept.visualCaption}</p>
        <p className="mt-1 text-xs text-muted-foreground">Educational illustration, not a simulation-engine result.</p>
      </Section>

      <Section title="When to use it" testId="concept-when">
        <BulletList items={concept.whenToUse} />
      </Section>

      <Section title="Trade-offs" testId="concept-tradeoffs">
        <p className="text-sm leading-6">{concept.tradeoff}</p>
        <TradeoffGroup title="Benefits" items={concept.tradeoffs.benefits} />
        <TradeoffGroup title="Limitations" items={concept.tradeoffs.limitations} />
        <TradeoffGroup title="Failure modes" items={concept.tradeoffs.failureModes} />
        <TradeoffGroup title="Alternatives" items={concept.tradeoffs.alternatives} />
      </Section>

      <Section title="Concrete example" testId="concept-example">
        <p className="text-sm leading-6">{concept.example}</p>
      </Section>

      <Section title="Interview takeaway" testId="concept-takeaway">
        {concept.interviewTakeaway.map((paragraph) => (
          <p key={paragraph} className="text-sm leading-6">{paragraph}</p>
        ))}
      </Section>

      <Section title="Related concepts" testId="concept-related">
        <ul className="flex flex-wrap gap-2">
          {related.map((item) => (
            <li key={item.id}>
              <Button variant="outline" size="sm" data-testid={`concept-related-${item.id}`} onClick={() => onOpen(item.id)}>
                {item.title}
              </Button>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-3" data-testid={testId}>
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm leading-6">
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  );
}

function TradeoffGroup({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      <BulletList items={items} />
    </div>
  );
}
