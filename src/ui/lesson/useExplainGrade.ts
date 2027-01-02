import { useRef, useState } from "react";
import { lessonGradeAvailable, requestExplainGrade } from "../../ai/companion-client";
import type { ExplainGrade, ExplainIdea } from "../../learning/explain-grade";

export type ExplainGradeView =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; grade: ExplainGrade }
  | { status: "unavailable" };

export function useExplainGrade(modelOptIn: boolean) {
  const epoch = useRef(0);
  const [view, setView] = useState<ExplainGradeView>({ status: "idle" });

  const start = (request: {
    conceptId: string;
    answer: string;
    ideas: ExplainIdea[];
    interviewLocked?: boolean;
  }) => {
    if (!modelOptIn) return;
    const id = epoch.current + 1;
    epoch.current = id;
    setView({ status: "loading" });
    void (async () => {
      const available = await lessonGradeAvailable();
      if (id !== epoch.current) return;
      if (!available || request.interviewLocked) {
        setView({ status: "unavailable" });
        return;
      }
      const grade = await requestExplainGrade(request);
      if (id !== epoch.current) return;
      setView(grade ? { status: "ready", grade } : { status: "unavailable" });
    })();
  };

  return { view, start };
}
