import { CONCEPTS } from "../concepts/library";
import { useLabStore } from "../store/lab-store";
import { Button } from "@/components/ui/button";

export function ProgressView() {
  const attempts = useLabStore((state) => state.attempts);
  const setView = useLabStore((state) => state.setView);
  const scored = attempts.filter((attempt) => attempt.bestScore !== null);
  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <Button variant="ghost" onClick={() => setView("dashboard")}>Dashboard</Button>
      <h1 className="mt-2 text-2xl font-semibold">Progress</h1>
      {scored.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No scored attempts yet.</p> : (
        <ul className="mt-3 space-y-2 text-sm">
          {scored.map((attempt) => (
            <li key={attempt.id}>
              {attempt.scenarioId}: {attempt.bestScore} · {attempt.mode} · {attempt.assistance === "independent" ? "independent assessment" : "assisted practice"}
              {attempt.forkedFromAttemptId ? " · forked from a formal attempt" : ""}
              {attempt.abandonedAt ? " · abandoned" : ""}
            </li>
          ))}
        </ul>
      )}
      <h2 className="mt-6 font-medium">Frequently missed</h2>
      <ul className="mt-2 list-disc pl-5 text-sm">
        {attempts.flatMap((attempt) => attempt.report?.missing ?? []).slice(0, 8).map((item) => <li key={item}>{item}</li>)}
      </ul>
    </main>
  );
}

export function ConceptsView() {
  const setView = useLabStore((state) => state.setView);
  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <Button variant="ghost" onClick={() => setView("dashboard")}>Dashboard</Button>
      <h1 className="mt-2 text-2xl font-semibold">Concept library</h1>
      <div className="mt-4 space-y-3">
        {CONCEPTS.map((concept) => (
          <article key={concept.id} className="rounded border border-border p-3">
            <h2 className="font-medium">{concept.title}</h2>
            <p className="mt-1 text-sm">Constraint: {concept.constraint}</p>
            <p className="text-sm">Pattern: {concept.pattern}</p>
            <p className="text-sm text-muted-foreground">Trade-off: {concept.tradeoff}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
