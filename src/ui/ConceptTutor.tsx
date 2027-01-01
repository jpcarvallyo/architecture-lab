import { useEffect, useRef, useState } from "react";
import { modelCompanionAvailable, requestLessonReply } from "../ai/companion-client";
import type { Concept } from "../concepts/library";
import {
  CONCEPT_TUTOR_QUESTIONS,
  conceptAnswerFor,
  matchConceptQuestion,
} from "../learning/concept-tutor";
import { handbookCallbackIsCurrent } from "../learning/handbook-request";
import { MODEL_MISS, OFFLINE_MISS, lessonModelReply } from "../learning/lesson-tutor";
import { useLabStore } from "../store/lab-store";
import { LessonTutorPanel, type TutorTurn } from "./lesson/LessonTutorPanel";

export function useConceptTutor(concept: Concept, builtInOnly = false) {
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const modelOptIn = useLabStore((state) => state.modelOptIn);
  const setModelOptIn = useLabStore((state) => state.setModelOptIn);
  const interviewClosed = interviewLocked && !reviewUnlocked;
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<TutorTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [modelAvailable, setModelAvailable] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const seq = useRef(0);
  const wasOpen = useRef(false);
  const requestEpoch = useRef(0);
  const conceptIdRef = useRef(concept.id);
  const [ownerConceptId, setOwnerConceptId] = useState(concept.id);

  useEffect(() => {
    conceptIdRef.current = concept.id;
    requestEpoch.current += 1;
  }, [concept.id]);

  useEffect(() => {
    void modelCompanionAvailable().then(setModelAvailable);
  }, []);

  if (ownerConceptId !== concept.id) {
    setOwnerConceptId(concept.id);
    setTurns([]);
    setThinking(false);
    setDraft("");
  }

  if (interviewClosed && open) setOpen(false);
  if (!modelOptIn && thinking) setThinking(false);

  useEffect(() => {
    if (wasOpen.current && !open) {
      buttonRef.current?.focus();
      requestEpoch.current += 1;
      setThinking(false);
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (interviewClosed || !modelOptIn) requestEpoch.current += 1;
  }, [interviewClosed, modelOptIn]);

  useEffect(() => () => {
    requestEpoch.current += 1;
  }, []);

  useEffect(() => {
    if (!open || interviewClosed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [interviewClosed, open]);

  const push = (question: string, answer: string) => {
    seq.current += 1;
    setTurns((current) => [...current, {
      id: `concept-tutor-${seq.current}`,
      question,
      stamp: concept.title,
      answer,
      settingsKey: concept.title,
    }]);
  };

  const ask = (raw: string) => {
    const question = raw.trim();
    if (!question || thinking || interviewClosed) return;
    const matched = matchConceptQuestion(question);
    if (matched) {
      const asked = CONCEPT_TUTOR_QUESTIONS.find((item) => item.id === matched)?.text ?? question;
      push(asked, conceptAnswerFor(matched, concept));
      setDraft("");
      return;
    }
    if (builtInOnly || !(modelAvailable && modelOptIn)) {
      push(question, OFFLINE_MISS);
      setDraft("");
      return;
    }
    const epoch = requestEpoch.current + 1;
    requestEpoch.current = epoch;
    const requestConceptId = concept.id;
    setThinking(true);
    const history = turns.flatMap((turn) => [
      { role: "user" as const, text: turn.question },
      { role: "assistant" as const, text: turn.answer },
    ]);
    void requestLessonReply({
      message: question,
      history,
      context: {
        kind: "lesson",
        step: "handbook",
        facts: { concept: concept.title, onScreen: concept.title },
        concept: {
          title: concept.title,
          constraint: concept.constraint,
          pattern: concept.pattern,
          tradeoff: concept.tradeoff,
          whenToUse: concept.whenToUse,
          analogy: concept.analogy,
          summary: concept.summary,
        },
        interviewLocked: false,
      },
    }).then((reply) => {
      if (!handbookCallbackIsCurrent({
        requestId: epoch,
        activeRequestId: requestEpoch.current,
        requestConceptId,
        currentConceptId: conceptIdRef.current,
      })) return;
      const latest = useLabStore.getState();
      if (latest.interviewLocked && !latest.reviewUnlocked) {
        setThinking(false);
        setOpen(false);
        return;
      }
      if (!reply) {
        push(question, MODEL_MISS);
        setThinking(false);
        return;
      }
      const conceptFacts = {
        title: concept.title,
        constraint: concept.constraint,
        pattern: concept.pattern,
        tradeoff: concept.tradeoff,
        whenToUse: concept.whenToUse,
        analogy: concept.analogy,
        summary: concept.summary,
      };
      push(question, lessonModelReply(reply.replace(/<[^>]+>/g, ""), conceptFacts, conceptFacts));
      setDraft("");
      setThinking(false);
    }).catch(() => {
      if (!handbookCallbackIsCurrent({
        requestId: epoch,
        activeRequestId: requestEpoch.current,
        requestConceptId,
        currentConceptId: conceptIdRef.current,
      })) return;
      push(question, MODEL_MISS);
      setThinking(false);
    });
  };

  return {
    available: !interviewClosed,
    open: open && !interviewClosed,
    setOpen,
    buttonRef,
    panel: (
      <LessonTutorPanel
        onScreen={concept.title}
        settingsKey={concept.title}
        turns={turns}
        suggestions={CONCEPT_TUTOR_QUESTIONS}
        draft={draft}
        thinking={thinking}
        showButtons={false}
        modelAvailable={builtInOnly ? false : modelAvailable}
        modelOptIn={modelOptIn}
        onDraft={setDraft}
        onAsk={() => ask(draft)}
        onSuggest={(text) => ask(text)}
        onModelOptIn={setModelOptIn}
      />
    ),
  };
}
