import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SPEECH_IDLE,
  SPEECH_LISTENING,
  SPEECH_UNAVAILABLE,
  browserSpeechRecognizer,
  createSpeechInput,
  mergeSpokenAnswer,
  requestMicrophonePermission,
  speechRecognitionAvailable,
  type SpeechInput,
  type SpeechPhase,
} from "./speech-input";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

export function SpokenAnswerMic({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const supported = speechRecognitionAvailable();
  const [phase, setPhase] = useState<SpeechPhase>(supported ? "idle" : "unavailable");
  const [message, setMessage] = useState(supported ? SPEECH_IDLE : SPEECH_UNAVAILABLE);
  const onChangeRef = useRef(onChange);
  const baseRef = useRef(value);
  const speechRef = useRef<SpeechInput | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const speech = createSpeechInput({
      createRecognizer: browserSpeechRecognizer,
      requestPermission: requestMicrophonePermission,
      onTranscript: (spoken) => {
        onChangeRef.current(mergeSpokenAnswer(baseRef.current, spoken));
      },
      onPhase: (next, text) => {
        setPhase(next);
        setMessage(text);
      },
    });
    speechRef.current = speech;
    return () => {
      speech.stop();
      speechRef.current = null;
    };
  }, []);

  const listening = phase === "listening";
  const unavailable = phase === "unavailable";

  const toggle = () => {
    const speech = speechRef.current;
    if (!speech) return;
    if (listening) {
      speech.stop();
      return;
    }
    baseRef.current = value;
    void speech.start();
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Button
        type="button"
        variant={listening ? "secondary" : "outline"}
        className="h-11 px-3"
        aria-pressed={listening}
        aria-label={listening ? "Stop listening" : "Speak your answer"}
        disabled={unavailable}
        onClick={toggle}
      >
        {listening ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
        {listening ? "Stop" : "Speak"}
      </Button>
      {listening && (
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <span
            aria-hidden="true"
            className={`inline-block size-2 rounded-full bg-fail ${reducedMotion ? "" : "animate-pulse"}`}
          />
          Listening
        </span>
      )}
      {message && phase !== "listening" && (
        <span className="text-sm text-muted-foreground">{message}</span>
      )}
      <p className="sr-only" aria-live="polite">
        {listening ? SPEECH_LISTENING : message}
      </p>
    </div>
  );
}
