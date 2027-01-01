import { EXPLAIN_GRADE_UNAVAILABLE, type ExplainGrade, type ExplainIdea } from "../../learning/explain-grade";
import type { ExplainGradeView } from "./useExplainGrade";

function ideaText(ideas: ExplainIdea[], id: string): string {
  return ideas.find((idea) => idea.id === id)?.text ?? id;
}

function IdeaList({ title, ids, ideas }: { title: string; ids: string[]; ideas: ExplainIdea[] }) {
  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      {ids.length === 0 ? (
        <p className="text-sm text-muted-foreground">None</p>
      ) : (
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6">
          {ids.map((id) => (
            <li key={id}>{ideaText(ideas, id)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ExplainGradePanel({
  view,
  ideas,
}: {
  view: ExplainGradeView;
  ideas: ExplainIdea[];
}) {
  if (view.status === "idle") return null;
  if (view.status === "loading") {
    return <p className="text-sm text-muted-foreground" data-testid="explain-grade-loading">Grading your answer…</p>;
  }
  if (view.status === "unavailable") {
    return <p className="text-sm text-muted-foreground" data-testid="explain-grade-unavailable">{EXPLAIN_GRADE_UNAVAILABLE}</p>;
  }
  const grade: ExplainGrade = view.grade;
  return (
    <div className="space-y-3" data-testid="explain-grade">
      <IdeaList title="Covered" ids={grade.covered} ideas={ideas} />
      <IdeaList title="Missed" ids={grade.missed} ideas={ideas} />
      <p className="text-sm leading-6">{grade.note}</p>
    </div>
  );
}
