import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SPEECH_IDLE,
  SPEECH_LISTENING,
  SPEECH_SERVICE_NOTICE,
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
  const valueRef = useRef(value);
  const baseRef = useRef(value);
  const spokenRef = useRef("");
  const emittedRef = useRef<string | null>(null);
  const editedRef = useRef(false);
  const speechRef = useRef<SpeechInput | null>(null);
  const [showNotice, setShowNotice] = useState(() => speechNoticePending());

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const speech = createSpeechInput({
      createRecognizer: browserSpeechRecognizer,
      requestPermission: requestMicrophonePermission,
      onTranscript: (spoken) => {
        const current = valueRef.current;
        if (emittedRef.current !== null && current !== emittedRef.current) editedRef.current = true;
        const next = emittedRef.current === null
          ? mergeSpokenAnswer(current, spoken)
          : editedRef.current
            ? mergeSpokenAnswer(current, spokenDelta(spokenRef.current, spoken))
            : mergeSpokenAnswer(baseRef.current, spoken);
        spokenRef.current = spoken;
        emittedRef.current = next;
        onChangeRef.current(next);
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
    spokenRef.current = "";
    emittedRef.current = null;
    editedRef.current = false;
    rememberSpeechNotice();
    setShowNotice(false);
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
      {showNotice && supported && (
        <span className="text-sm text-muted-foreground">{SPEECH_SERVICE_NOTICE}</span>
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

function spokenDelta(previous: string, spoken: string): string {
  if (previous && spoken.startsWith(previous)) return spoken.slice(previous.length).trim();
  return spoken;
}

function speechNoticePending(): boolean {
  try {
    return localStorage.getItem("architecture-lab-speech-notice") !== "seen";
  } catch {
    return true;
  }
}

function rememberSpeechNotice() {
  try {
    localStorage.setItem("architecture-lab-speech-notice", "seen");
  } catch {
    // The notice can show again if storage is unavailable.
  }
}
