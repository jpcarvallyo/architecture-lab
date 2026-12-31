import { Button } from "@/components/ui/button";
import { useLabStore } from "../store/lab-store";

export function ReportView() {
  const report = useLabStore((state) => state.report);
  const setView = useLabStore((state) => state.setView);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  if (!report) {
    return (
      <main className="p-6">
        <p>No report yet.</p>
        <Button onClick={() => setView("dashboard")}>Dashboard</Button>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-6" data-testid="report-view">
      <Button variant="ghost" onClick={() => setView("dashboard")}>Dashboard</Button>
      {reviewUnlocked && <Button variant="outline" data-testid="open-review" onClick={() => setView("workspace")}>Review this design</Button>}
      <h1 className="text-2xl font-semibold">Assessment</h1>
      <p className="text-4xl font-semibold" data-testid="overall-score">{report.overall} · {report.letter}</p>
      <p className="text-sm text-muted-foreground">{report.disclaimer}</p>
      <p className="text-sm">{report.assistanceNote}</p>
      <section>
        <h2 className="font-medium">Category scores</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {Object.entries(report.categories).map(([name, score]) => <li key={name}>{name}: {score}</li>)}
        </ul>
      </section>
      <section>
        <h2 className="font-medium">Hidden tests</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {report.hiddenResults.map((result) => <li key={result.testId}>{result.passed ? "Passed" : "Failed"}: {result.name}</li>)}
        </ul>
      </section>
      <section>
        <h2 className="font-medium">Missing considerations</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">{report.missing.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>
      <section>
        <h2 className="font-medium">Simulated cost across evaluated tests</h2>
        <p className="text-sm">${report.costUsd}</p>
      </section>
      <section>
        <h2 className="font-medium">Example senior explanation</h2>
        <p className="text-sm">{report.seniorExplanation}</p>
      </section>
      <section>
        <h2 className="font-medium">Follow-up drills</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">{report.followUp.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>
    </main>
  );
}
