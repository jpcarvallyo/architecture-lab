import { Button } from "@/components/ui/button";
import type { Scenario } from "../scenarios/types";
import { useLabStore } from "../store/lab-store";
import { freshnessFor, requirementVerdict } from "./workspace-evidence";

export function RequirementsBrief({
  scenario,
  onOpenTest,
}: {
  scenario: Scenario | null;
  onOpenTest: (testId: string) => void;
}) {
  const store = useLabStore();
  if (!scenario) {
    return <p className="text-sm text-muted-foreground">Sandbox has no required design. Build any graph and run a manual simulation from a scenario later if you want thresholds.</p>;
  }

  const freshnessByTest = Object.fromEntries(scenario.publicTests.map((test) => [
    test.id,
    freshnessFor(
      test.id,
      store.evidenceKeys,
      store.architecture,
      store.seed,
      scenario.id,
      store.results.find((result) => result.testId === test.id),
      scenario,
    ),
  ]));
  const verdicts = scenario.requirements.map((requirement) => requirementVerdict({
    requirementId: requirement.id,
    publicTests: scenario.publicTests,
    results: store.results,
    freshnessByTest,
  }));
  const met = verdicts.filter((verdict) => verdict.tone === "met").length;

  return (
    <>
      <p className="text-sm leading-6 text-muted-foreground">{scenario.summary}</p>
      <ul className="mt-3 space-y-2 text-sm leading-5">
        {scenario.customerObjectives.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <div className="mt-4 flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-medium">Requirements</h3>
        <span className="font-mono text-xs text-ink-3">{met} of {scenario.requirements.length} met</span>
      </div>
      <ul className="mt-3 space-y-3">
        {scenario.requirements.map((requirement, index) => {
          const verdict = verdicts[index];
          return (
            <li key={requirement.id}>
              <button
                type="button"
                className="w-full text-left text-sm leading-5"
                onClick={() => {
                  if (!verdict.testId) return;
                  onOpenTest(verdict.testId);
                }}
              >
                {requirement.text}
                <span className={`mt-1 block text-xs ${verdict.tone === "fail" ? "text-fail" : "text-ink-3"}`}>{verdict.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <h3 className="mt-4 text-[13px] font-medium">Traffic</h3>
      <ul className="mt-2 space-y-1 text-sm leading-5 text-muted-foreground">
        {scenario.trafficAssumptions.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <h3 className="mt-4 text-[13px] font-medium">Budget</h3>
      <p className="mt-2 text-sm leading-5 text-muted-foreground">{scenario.budget}</p>
      {(store.mode === "guided" || store.mode === "tutor" || store.reviewUnlocked) && (
        <div className="mt-3">
          <Button size="sm" variant="outline" onClick={() => store.revealHint()}>Show a hint</Button>
          {scenario.hints.slice(0, store.hintLevel).map((hint) => <p key={hint} className="mt-2 text-sm">{hint}</p>)}
        </div>
      )}
      {store.interviewLocked && <p className="mt-3 text-xs text-load">Formal interview is locked. The companion can clarify requirements and report evidence. It will not suggest the design.</p>}
      {store.mode === "tutor" && !store.reviewUnlocked && <p className="mt-3 text-xs text-muted-foreground">Tutor mode can discuss this placement, starting with a question and giving a recommendation when you ask or stay stuck.</p>}
      {store.reviewUnlocked && <p className="mt-3 text-xs text-muted-foreground">Review is unlocked. Hidden results, alternatives, and tutor explanations are available.</p>}
      {store.mode === "drill" && <p className="mt-3 text-xs text-load">This starting architecture has hidden weaknesses. Use test evidence to find them.</p>}
    </>
  );
}
