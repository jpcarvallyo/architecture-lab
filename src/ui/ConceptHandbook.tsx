import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConceptDiagram } from "../concepts/ConceptDiagram";
import { TRACK_LABEL, relatedConcepts, type Concept } from "../concepts/library";

export function ConceptHandbook({
  concept,
  onBack,
  onOpen,
  backLabel = "Concept library",
  lead,
  extraActions,
}: {
  concept: Concept;
  onBack: () => void;
  onOpen: (id: string) => void;
  backLabel?: string;
  lead?: ReactNode;
  extraActions?: ReactNode;
}) {
  const related = relatedConcepts(concept);
  return (
    <main className="mx-auto max-w-4xl px-4 py-6" data-testid="concept-page">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>{backLabel}</Button>
        {extraActions}
      </div>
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
