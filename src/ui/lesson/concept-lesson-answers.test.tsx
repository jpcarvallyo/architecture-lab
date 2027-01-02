/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drillFor } from "../../learning/concept-drills";
import { emptyProgress, type LessonProgress } from "../../learning/progress";
import { useLabStore } from "../../store/lab-store";
import { ConceptLesson } from "./ConceptLesson";

const loadProgress = vi.fn();
const saveProgress = vi.fn();

vi.mock("../../learning/learning-db", () => ({
  loadProgress: (conceptId: string) => loadProgress(conceptId),
  saveProgress: (progress: LessonProgress) => saveProgress(progress),
}));

const modelCompanionAvailable = vi.fn(async () => false);
const lessonGradeAvailable = vi.fn(async () => false);
const requestExplainGrade = vi.fn();

vi.mock("../../ai/companion-client", () => ({
  modelCompanionAvailable: () => modelCompanionAvailable(),
  lessonGradeAvailable: () => lessonGradeAvailable(),
  requestLessonReply: async () => null,
  requestExplainGrade: (input: unknown) => requestExplainGrade(input),
}));

const drill = drillFor("idempotency")!;

function renderLesson(progress: Partial<LessonProgress>) {
  loadProgress.mockResolvedValue({ ...emptyProgress("idempotency"), ...progress, conceptId: "idempotency" });
  return render(
    <ConceptLesson conceptId="idempotency" onBack={() => undefined} onOpen={() => undefined} />,
  );
}

describe("concept lesson answer colors", () => {
  beforeEach(() => {
    loadProgress.mockReset();
    saveProgress.mockReset();
    saveProgress.mockResolvedValue(undefined);
    modelCompanionAvailable.mockReset();
    lessonGradeAvailable.mockReset();
    requestExplainGrade.mockReset();
    modelCompanionAvailable.mockResolvedValue(false);
    lessonGradeAvailable.mockResolvedValue(false);
    requestExplainGrade.mockResolvedValue(null);
    useLabStore.setState({ interviewLocked: false, reviewUnlocked: false, modelOptIn: false });
  });

  afterEach(() => {
    cleanup();
  });

  it("colors a working Fix result green and a non-working Fix result red", async () => {
    const user = userEvent.setup();
    renderLesson({ currentStep: 2, furthestStep: 2 });
    await screen.findByText("What would you try?");

    await user.click(screen.getByRole("button", { name: drill.fix.choices[0]!.text }));
    const failed = await screen.findByText("Doesn't work.");
    expect(failed.className).toContain("text-fail");
    expect(failed.parentElement?.textContent).toContain(drill.fix.choices[0]!.happens);
    expect(failed.parentElement?.className).not.toContain("text-fail");

    await user.click(screen.getByRole("button", { name: drill.fix.choices[1]!.text }));
    const worked = await screen.findByText("Works.");
    expect(worked.className).toContain("text-ok");
    expect(worked.parentElement?.textContent).toContain(drill.fix.choices[1]!.happens);
  });

  it("colors a picked Predict reply without changing its words", async () => {
    const user = userEvent.setup();
    renderLesson({ currentStep: 0, furthestStep: 0 });
    await screen.findByText(drill.predict.ask);

    const wrong = drill.predict.options.find((option) => !option.correct)!;
    const right = drill.predict.options.find((option) => option.correct)!;
    await user.click(screen.getByRole("button", { name: wrong.text }));
    const wrongReply = await screen.findByText(wrong.reply, { selector: "span" });
    expect(wrongReply.className).toContain("text-fail");
    expect(wrongReply.textContent).toBe(wrong.reply);
    expect(screen.queryByText(right.reply, { selector: "span" })).toBeNull();

    await user.click(screen.getByRole("button", { name: right.text }));
    const rightReply = await screen.findByText(right.reply, { selector: "span" });
    expect(rightReply.className).toContain("text-ok");
    expect(rightReply.textContent).toBe(right.reply);
    expect(screen.queryByText(wrong.reply, { selector: "span" })).toBeNull();
  });

  it("colors a picked Apply reply and leaves unpicked replies hidden", async () => {
    const user = userEvent.setup();
    renderLesson({ currentStep: 4, furthestStep: 4 });
    await screen.findByText(drill.apply.question);

    const wrong = drill.apply.options.find((option) => !option.correct)!;
    const right = drill.apply.options.find((option) => option.correct)!;
    await user.click(screen.getByRole("button", { name: wrong.text }));
    const wrongReply = await screen.findByText(wrong.reply, { selector: "span" });
    expect(wrongReply.className).toContain("text-fail");
    expect(wrongReply.textContent).toBe(wrong.reply);
    expect(screen.queryByText(right.reply, { selector: "span" })).toBeNull();

    await user.click(screen.getByRole("button", { name: right.text }));
    const rightReply = await screen.findByText(right.reply, { selector: "span" });
    expect(rightReply.className).toContain("text-ok");
    expect(rightReply.textContent).toBe(right.reply);
    await waitFor(() => expect(saveProgress).toHaveBeenCalled());
  });
});

describe("concept lesson explain grading", () => {
  const explanation = "A timeout means we do not know whether the charge happened, so a retry needs the same key.";

  beforeEach(() => {
    loadProgress.mockReset();
    saveProgress.mockReset();
    saveProgress.mockResolvedValue(undefined);
    modelCompanionAvailable.mockReset();
    lessonGradeAvailable.mockReset();
    requestExplainGrade.mockReset();
    modelCompanionAvailable.mockResolvedValue(false);
    lessonGradeAvailable.mockResolvedValue(false);
    requestExplainGrade.mockResolvedValue(null);
    useLabStore.setState({ interviewLocked: false, reviewUnlocked: false, modelOptIn: false });
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps the self-check and sends no grading request while Model replies is off", async () => {
    const user = userEvent.setup();
    lessonGradeAvailable.mockResolvedValue(true);
    renderLesson({ currentStep: 3, furthestStep: 3, explanation });
    await screen.findByTestId("lesson-explanation");
    expect(screen.getByRole("button", { name: "Speak your answer" })).toBeTruthy();
    await screen.findByTestId("lesson-grade-model-opt-in");
    const statusCalls = lessonGradeAvailable.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Check my answer" }));
    expect(await screen.findByText("Did you say these?")).toBeTruthy();
    for (const idea of drill.explain.ideas) {
      expect(screen.getByText(idea.text)).toBeTruthy();
    }
    await user.click(screen.getByRole("checkbox", { name: drill.explain.ideas[0]!.text }));
    expect(lessonGradeAvailable.mock.calls.length).toBe(statusCalls);
    expect(requestExplainGrade).not.toHaveBeenCalled();
  });

  it("shows covered and missed ideas beside the self-check", async () => {
    const user = userEvent.setup();
    useLabStore.setState({ modelOptIn: true });
    lessonGradeAvailable.mockResolvedValue(true);
    requestExplainGrade.mockResolvedValue({
      covered: [drill.explain.ideas[0]!.id],
      missed: [drill.explain.ideas[1]!.id, drill.explain.ideas[2]!.id],
      note: "You named the unknown result, but not the shared key or saving it first.",
    });
    renderLesson({ currentStep: 3, furthestStep: 3, explanation });
    await screen.findByTestId("lesson-explanation");
    await user.click(screen.getByRole("button", { name: "Check my answer" }));
    expect(await screen.findByTestId("explain-grade")).toBeTruthy();
    expect(screen.getByText("Covered")).toBeTruthy();
    expect(screen.getByText("Missed")).toBeTruthy();
    expect(screen.getByText("You named the unknown result, but not the shared key or saving it first.")).toBeTruthy();
    expect(screen.getByText("Did you say these?")).toBeTruthy();
    expect(requestExplainGrade).toHaveBeenCalledWith(expect.objectContaining({
      conceptId: "idempotency",
      answer: explanation,
    }));
    await user.click(screen.getByRole("checkbox", { name: drill.explain.ideas[1]!.text }));
  });
});
