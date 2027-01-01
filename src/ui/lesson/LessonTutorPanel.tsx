import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { QueueSettings } from "../../learning/queue-model";
import { previewTutorPatch, proposalIsLive } from "../../learning/tutor-proposal";

export interface TutorTurn {
  id: string;
  question: string;
  stamp: string;
  answer: string;
  back?: string;
  show?: { label: string; settings: Partial<QueueSettings> };
  settingsKey: string;
  generation?: number;
  step?: "predict" | "watch" | "fix" | "explain" | "apply";
  watchDone?: boolean;
  playhead?: number;
}

export interface TutorSuggestion {
  id: string;
  text: string;
}

export function LessonTutorPanel({
  onScreen,
  settingsKey,
  generation,
  settings,
  turns,
  suggestions,
  draft,
  thinking,
  showButtons,
  modelAvailable,
  modelOptIn,
  onDraft,
  onAsk,
  onSuggest,
  onShow,
  onModelOptIn,
}: {
  onScreen: string;
  settingsKey: string;
  generation?: number;
  settings?: QueueSettings;
  turns: TutorTurn[];
  suggestions: TutorSuggestion[];
  draft: string;
  thinking: boolean;
  showButtons: boolean;
  modelAvailable?: boolean;
  modelOptIn?: boolean;
  onDraft: (value: string) => void;
  onAsk: () => void;
  onSuggest: (text: string) => void;
  onShow?: (settings: Partial<QueueSettings>, generation: number) => void;
  onModelOptIn?: (value: boolean) => void;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  const stickToLatest = useRef(true);
  const [pendingShowId, setPendingShowId] = useState<string | null>(null);
  const visibleSuggestions = suggestions.filter(
    (question) => !turns.some((turn) => turn.settingsKey === settingsKey && turn.question === question.text),
  );

  useEffect(() => {
    const log = logRef.current;
    if (!log || !stickToLatest.current) return;
    log.scrollTop = log.scrollHeight;
  }, [turns, thinking]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAsk();
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onAsk();
    }
  };

  return (
    <section
      data-testid="lesson-tutor"
      className="flex h-full min-h-0 flex-col gap-3 rounded-lg border border-border bg-panel p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Tutor</h2>
          <p className="text-sm text-muted-foreground">On screen: {onScreen}</p>
        </div>
        {modelAvailable && onModelOptIn && (
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              data-testid="lesson-tutor-model-opt-in"
              checked={Boolean(modelOptIn)}
              onChange={(event) => onModelOptIn(event.target.checked)}
            />
            Model replies
          </label>
        )}
      </div>
      <div
        ref={logRef}
        role="log"
        aria-label="Tutor conversation"
        className="min-h-24 flex-1 space-y-4 overflow-auto"
        onScroll={(event) => {
          const log = event.currentTarget;
          stickToLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
        }}
      >
        {turns.map((turn) => (
          <article key={turn.id} className="space-y-1">
            <p className="font-medium">{turn.question}</p>
            <p className="text-xs text-muted-foreground">{turn.stamp}</p>
            <p className="text-sm leading-6">{turn.answer}</p>
            {turn.back && <p className="text-sm leading-6 text-proposal">{turn.back}</p>}
            {showButtons && turn.show && onShow && (
              <TutorShowAction
                turnId={turn.id}
                label={turn.show.label}
                stale={!proposalLive(turn, generation, settingsKey)}
                pending={pendingShowId === turn.id}
                preview={settings ? previewTutorPatch(settings, turn.show.settings) : []}
                onAskTry={() => setPendingShowId(turn.id)}
                onCancel={() => setPendingShowId(null)}
                onConfirm={() => {
                  if (!proposalLive(turn, generation, settingsKey)) return;
                  onShow(turn.show!.settings, turn.generation ?? 0);
                  setPendingShowId(null);
                }}
              />
            )}
          </article>
        ))}
        {thinking && <p className="text-sm text-muted-foreground">Thinking…</p>}
      </div>
      <div className="flex flex-col gap-1">
        {visibleSuggestions.map((question) => (
          <button
            key={question.id}
            type="button"
            className="w-fit py-0.5 text-left text-sm hover:underline"
            onClick={() => onSuggest(question.text)}
          >
            {question.text}
          </button>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={submit}>
        <Input
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={onKey}
          placeholder="Ask about what's on screen"
          aria-label="Ask about what's on screen"
          data-testid="lesson-tutor-input"
          disabled={thinking}
        />
        <Button type="submit" disabled={thinking || !draft.trim()} data-testid="lesson-tutor-ask">Ask</Button>
      </form>
    </section>
  );
}

function proposalLive(turn: TutorTurn, generation: number | undefined, settingsKey: string): boolean {
  if (typeof turn.generation === "number" && typeof generation === "number") {
    return proposalIsLive(turn.generation, generation);
  }
  return turn.settingsKey === settingsKey;
}

function TutorShowAction({
  turnId,
  label,
  stale,
  pending,
  preview,
  onAskTry,
  onCancel,
  onConfirm,
}: {
  turnId: string;
  label: string;
  stale: boolean;
  pending: boolean;
  preview: string[];
  onAskTry: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (stale) {
    return (
      <p className="mt-1 text-sm text-muted-foreground" data-testid={`tutor-show-stale-${turnId}`}>
        {label} is stale because the settings changed.
      </p>
    );
  }
  if (!pending) {
    return (
      <Button type="button" variant="outline" size="sm" className="mt-1" data-testid="tutor-show" onClick={onAskTry}>
        {label}
      </Button>
    );
  }
  return (
    <div className="mt-1 space-y-2">
      <ul className="text-sm text-muted-foreground" data-testid="tutor-show-preview">
        {preview.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" data-testid="tutor-show-try" onClick={onConfirm}>Try</Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
