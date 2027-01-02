export function LessonGradeOptIn({
  available,
  modelOptIn,
  onModelOptIn,
}: {
  available: boolean;
  modelOptIn: boolean;
  onModelOptIn: (value: boolean) => void;
}) {
  if (!available) return null;
  return (
    <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
      <input
        type="checkbox"
        data-testid="lesson-grade-model-opt-in"
        checked={modelOptIn}
        onChange={(event) => onModelOptIn(event.target.checked)}
      />
      Model replies
    </label>
  );
}
