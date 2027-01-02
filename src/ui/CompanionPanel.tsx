import { useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLabStore } from "../store/lab-store";

export function CompanionPanel({
  modeText,
  companionTail,
  modeInCompanion,
  modelConfigured,
  prompts,
  message,
  onMessage,
  conversationEnd,
}: {
  modeText: string;
  companionTail: string;
  modeInCompanion: boolean;
  modelConfigured: boolean;
  prompts: string[];
  message: string;
  onMessage: (value: string) => void;
  conversationEnd: RefObject<HTMLDivElement | null>;
}) {
  const store = useLabStore();
  const modelReplies = store.modelOptIn && modelConfigured;
  const [changesOpen, setChangesOpen] = useState(false);
  const changeCount = store.activity.length;

  return (
    <div className="flex h-full min-h-0 flex-col p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs text-muted-foreground">
          {modeInCompanion ? <SessionMode text={modeText} /> : <span className="capitalize">{modeText}</span>}
          <span>{companionTail}</span>
        </p>
        {modelConfigured && (
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              data-testid="model-opt-in"
              checked={store.modelOptIn}
              onChange={(event) => store.setModelOptIn(event.target.checked)}
            />
            Model replies
          </label>
        )}
      </div>
      {store.interviewLocked && (
        <p className="mt-2 text-sm leading-5 text-muted-foreground">Can clarify the brief, make a change you name, run a test, and report its numbers. Will not assess or suggest.</p>
      )}
      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-auto">
        {store.conversation.length === 0 && (
          <p className="text-sm leading-6 text-muted-foreground">
            {store.interviewLocked
              ? "Ask about the prompt, or name a change you want made."
              : "Ask whether this placement fits the requirement."}
          </p>
        )}
        {store.conversation.map((turn, index) => (
          <div
            key={`${turn.role}-${index}`}
            className={turn.role === "user"
              ? "ml-auto max-w-[88%] rounded-md border border-border bg-card px-3 py-2 text-sm leading-5"
              : "max-w-full text-sm leading-6"}
          >
            {turn.text}
          </div>
        ))}
        {changeCount > 0 && (
          <div>
            <button
              type="button"
              className="text-xs text-muted-foreground"
              aria-expanded={changesOpen}
              data-testid="activity-summary"
              onClick={() => setChangesOpen((open) => !open)}
            >
              {changeCount} {changeCount === 1 ? "change" : "changes"}
            </button>
            {changesOpen && store.activity.map((entry) => (
              <div key={entry.id} className="font-mono text-xs leading-5 text-muted-foreground" data-testid="activity-entry">
                <p>
                  {entry.summary} · rev {entry.revision} · {entry.source === "assistant" ? "Assistant" : "You"}
                  {entry.lines.length > 0 ? ` · ${entry.lines.map((line) => line.text).join(" · ")}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}
        <div ref={conversationEnd} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1" data-testid="suggested-prompts">
        {prompts.map((prompt) => (
          <Button key={prompt} size="sm" variant="ghost" onClick={() => void store.askAssistant(prompt)}>
            {prompt}
          </Button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!message.trim()) return;
          void store.askAssistant(message);
          onMessage("");
        }}
      >
        <Input value={message} onChange={(event) => onMessage(event.target.value)} placeholder={store.interviewLocked ? "Ask about the brief, or direct a change" : "Ask about this design"} data-testid="assistant-input" />
        <Button type="submit">Send</Button>
      </form>
      <span className="sr-only">{modelReplies ? "Model replies enabled" : "Offline companion"}</span>
    </div>
  );
}

function SessionMode({ text }: { text: string }) {
  return (
    <span data-testid="session-mode" className="capitalize">
      {text}
    </span>
  );
}
