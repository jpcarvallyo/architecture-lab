import type { RefObject } from "react";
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

  return (
    <div className="flex h-full min-h-0 flex-col p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs text-muted-foreground">
          {modeInCompanion ? <SessionMode text={modeText} /> : <span className="capitalize">{modeText}</span>}
          <span>{companionTail}</span>
        </p>
        <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            data-testid="model-opt-in"
            checked={store.modelOptIn}
            disabled={!modelConfigured}
            onChange={(event) => store.setModelOptIn(event.target.checked)}
          />
          {modelConfigured ? "Model replies" : "Offline"}
        </label>
      </div>
      <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-auto">
        {store.conversation.length === 0 && (
          <p className="text-sm leading-6 text-muted-foreground">
            {store.interviewLocked
              ? "Ask about the prompt, or name a change you want made."
              : "Ask whether this placement fits the requirement."}
          </p>
        )}
        {store.conversation.map((turn, index) => (
          <div key={`${turn.role}-${index}`} className={`max-w-[92%] rounded-2xl px-3 py-2 text-sm leading-5 ${turn.role === "user" ? "ml-auto bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
            {turn.text}
          </div>
        ))}
        {store.activity.map((entry) => (
          <div key={entry.id} className="rounded-xl border border-border/80 px-3 py-2" data-testid="activity-entry">
            <p className="text-xs text-muted-foreground">
              {entry.summary} · rev {entry.revision} · {entry.source === "assistant" ? "Assistant" : "You"}
            </p>
            <ul className="mt-1 space-y-0.5 text-sm leading-5">
              {entry.lines.map((line) => <li key={`${entry.id}-${line.text}`}>{line.text}</li>)}
            </ul>
          </div>
        ))}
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
        <Input value={message} onChange={(event) => onMessage(event.target.value)} placeholder="Ask about this design" data-testid="assistant-input" />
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
