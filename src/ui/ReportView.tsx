import { Button } from "@/components/ui/button";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { assessmentSentence, requirementEvidence, SCORE_GROUPS, unansweredQuestions } from "./phase3-presentation";
import { architectureForExplanation, componentMayBeNamed, tokenBudgetExplanation, visibleCheckNote } from "./workspace-evidence";

function RequirementEvidence({ rows }: { rows: ReturnType<typeof requirementEvidence> }) {
  return (
    <>
      <div className="mt-3 space-y-3 md:hidden">
        {rows.map((row) => (
          <article key={row.requirement} className="border-t border-border pt-3 text-sm">
            <p className="font-medium">{row.requirement}</p>
            <p className="mt-1 text-muted-foreground">Tests you could see: {row.publicText}</p>
            <p className="mt-1 text-muted-foreground">Tests held back: {row.hiddenText}</p>
            <p className={`mt-1 ${row.result === "Not met" ? "text-fail" : ""}`}>{row.result}</p>
          </article>
        ))}
      </div>
      <div className="mt-3 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Requirement</th>
              <th className="py-2 pr-3 font-medium">Tests you could see</th>
              <th className="py-2 pr-3 font-medium">Tests held back</th>
              <th className="py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.requirement} className="border-t border-border align-top">
                <td className="py-2 pr-3">{row.requirement}</td>
                <td className="py-2 pr-3">{row.publicText}</td>
                <td className="py-2 pr-3">{row.hiddenText}</td>
                <td className={`py-2 ${row.result === "Not met" ? "text-fail" : ""}`}>{row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ReportView() {
  const report = useLabStore((state) => state.report);
  const scenarioId = useLabStore((state) => state.scenarioId);
  const justification = useLabStore((state) => state.justification);
  const setView = useLabStore((state) => state.setView);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const startScenario = useLabStore((state) => state.startScenario);
  const architecture = useLabStore((state) => state.architecture);
  const testedArchitectures = useLabStore((state) => state.testedArchitectures);
  if (!report) {
    return (
      <main className="p-6">
        <p>No report yet.</p>
        <Button onClick={() => setView("dashboard")}>Dashboard</Button>
      </main>
    );
  }
  const scenario = scenarioId ? getScenario(scenarioId) : null;
  const unanswered = unansweredQuestions(justification);
  const failed = [...report.publicResults, ...report.hiddenResults].filter((result) => !result.passed);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-6" data-testid="report-view">
      <Button variant="ghost" onClick={() => setView("dashboard")}>Dashboard</Button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-sm text-muted-foreground">{scenario?.title ?? "Assessment"}</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-tight">{assessmentSentence(report)}</h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {reviewUnlocked && <Button data-testid="open-review" onClick={() => setView("workspace")}>Review this design</Button>}
            {scenario && <Button variant="outline" onClick={() => void startScenario(scenario.id, "drill")}>Practice the failure drill</Button>}
          </div>
        </div>
        <div>
          <p className="font-mono text-4xl font-semibold" data-testid="overall-score">{report.overall} · {report.letter}</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">{report.assistanceNote}</p>
        </div>
      </div>

      {scenario && (
        <section>
          <h2 className="text-[15px] font-medium">What each requirement rests on</h2>
          <RequirementEvidence rows={requirementEvidence(scenario, report)} />
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="text-[15px] font-medium">Where it broke</h2>
          {failed.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Every evaluated test held.</p> : (
            <ul className="mt-2 space-y-3 text-sm">
              {failed.map((result) => {
                const tested = scenario
                  ? architectureForExplanation(architecture, testedArchitectures[result.testId], true)
                  : undefined;
                const budget = scenario ? tokenBudgetExplanation(result, scenario, tested, false) : null;
                return (
                  <li key={result.testId}>
                    <p className="font-medium">{result.name}</p>
                    {budget ? <p className="mt-1 text-muted-foreground">{budget}</p> : null}
                    {result.checks.filter((check) => !check.passed).map((check) => {
                      const named = Boolean(scenario && check.originLabel && componentMayBeNamed(result, scenario, tested, check.originLabel));
                      const note = scenario ? visibleCheckNote(result, check, scenario, tested, false) : check.consequence;
                      return (
                        <p key={check.label} className="mt-1 text-muted-foreground">
                          {check.label}: expected {check.expected}, actual {check.actual}.
                          {named ? ` Origin: ${check.originLabel}.` : ""}
                          {note ? ` ${note}` : ""}
                        </p>
                      );
                    })}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section>
          <h2 className="text-[15px] font-medium">How the score is built</h2>
          <div className="mt-2 space-y-4">
            {SCORE_GROUPS.map((group) => (
              <div key={group.title}>
                <p className="text-xs text-muted-foreground">{group.title}</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {group.categories.map((name) => (
                    <li key={name} className="flex items-center justify-between gap-3">
                      <span>{name}</span>
                      <span className="font-mono">{report.categories[name]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      {unanswered.length > 0 && (
        <section>
          <h2 className="text-[15px] font-medium">Questions left empty</h2>
          <ul className="mt-2 list-disc pl-5 text-sm">{unanswered.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
      )}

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
      <p className="text-sm text-muted-foreground">{report.disclaimer}</p>
    </main>
  );
}
