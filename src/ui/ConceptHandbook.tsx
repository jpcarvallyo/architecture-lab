import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConceptDiagram } from "../concepts/ConceptDiagram";
import { TRACK_LABEL, relatedConcepts, type Concept } from "../concepts/library";
import { useConceptTutor } from "./ConceptTutor";
import { TutorDock } from "./lesson/TutorDock";
import { useMinWidth } from "./lesson/useMinWidth";

export function ConceptHandbook({
  concept,
  onBack,
  onOpen,
  backLabel = "Concept library",
  lead,
  extraActions,
  builtInTutorOnly = false,
}: {
  concept: Concept;
  onBack: () => void;
  onOpen: (id: string) => void;
  backLabel?: string;
  lead?: ReactNode;
  extraActions?: ReactNode;
  builtInTutorOnly?: boolean;
}) {
  const related = relatedConcepts(concept);
  const tutor = useConceptTutor(concept, builtInTutorOnly);
  const desktop = useMinWidth(1280);
  const showTutor = tutor.available && tutor.open;

  return (
    <main className={`mx-auto px-4 py-6 ${showTutor && desktop ? "max-w-[1280px]" : "max-w-4xl"}`} data-testid="concept-page">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>{backLabel}</Button>
        {extraActions}
        {tutor.available && (
          <Button
            ref={tutor.buttonRef}
            variant="outline"
            data-testid="concept-tutor-toggle"
            aria-expanded={tutor.open}
            onClick={() => tutor.setOpen((open) => !open)}
          >
            {tutor.open ? "Close tutor" : "Ask the tutor"}
          </Button>
        )}
      </div>
      <div className={showTutor && desktop ? "mt-0 flex items-start gap-8" : ""}>
        <div className="min-w-0 flex-1">
          <p className="mt-3 font-mono text-xs text-muted-foreground">{TRACK_LABEL[concept.track]}</p>
          <h1 className="mt-1 text-2xl font-semibold">{concept.title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{concept.summary}</p>
          {lead && <div className="mt-8">{lead}</div>}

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
        </div>
        {showTutor && desktop && (
          <div className="w-[320px] shrink-0">
            <TutorDock>{tutor.panel}</TutorDock>
          </div>
        )}
      </div>
      {showTutor && !desktop && (
        <div className="mt-8">
          <TutorDock>{tutor.panel}</TutorDock>
        </div>
      )}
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
