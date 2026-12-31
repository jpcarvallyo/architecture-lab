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

export { ConceptsView } from "./ConceptsView";
