export const SPEECH_LISTENING = "Listening. Speak your answer, then stop.";
export const SPEECH_SERVICE_NOTICE = "Your browser may send audio to its speech service.";
export const SPEECH_UNAVAILABLE = "Speaking is unavailable in this browser.";
export const SPEECH_DENIED = "Microphone permission was denied. You can still type your answer.";
export const SPEECH_ERROR = "Speech recognition stopped. You can still type your answer.";
export const SPEECH_IDLE = "";

export type SpeechPhase = "idle" | "listening" | "unavailable" | "denied" | "error";

export interface SpeechAlternative {
  transcript: string;
}

export interface SpeechResult {
  isFinal: boolean;
  0: SpeechAlternative;
}

export interface SpeechResultList {
  length: number;
  [index: number]: SpeechResult;
}

export interface SpeechResultEvent {
  resultIndex: number;
  results: SpeechResultList;
}

export interface SpeechErrorEvent {
  error: string;
}

export interface SpeechRecognizer {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort?: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart?: (() => void) | null;
}

export interface SpeechInput {
  readonly supported: boolean;
  start: () => Promise<void>;
  stop: () => void;
}

type SpeechWindow = typeof globalThis & {
  SpeechRecognition?: new () => SpeechRecognizer;
  webkitSpeechRecognition?: new () => SpeechRecognizer;
};

export function applySpokenRevision(current: string, previousSpoken: string, spoken: string): string {
  const nextSpoken = spoken.trim();
  const previous = previousSpoken.trim();
  if (!previous) return mergeSpokenAnswer(current, nextSpoken);
  if (nextSpoken.startsWith(previous)) {
    return mergeSpokenAnswer(current, nextSpoken.slice(previous.length).trim());
  }
  const index = current.lastIndexOf(previous);
  if (index < 0) return mergeSpokenAnswer(current, nextSpoken);
  const before = current.slice(0, index).trimEnd();
  const after = current.slice(index + previous.length).trimStart();
  return [before, nextSpoken, after].filter(Boolean).join(" ");
}

export function mergeSpokenAnswer(existing: string, spoken: string): string {
  const speech = spoken.trim();
  if (!speech) return existing;
  if (!existing.trim()) return speech;
  return /\s$/.test(existing) ? `${existing}${speech}` : `${existing} ${speech}`;
}

export function speechRecognitionAvailable(): boolean {
  const scope = globalThis as SpeechWindow;
  return Boolean(scope.SpeechRecognition ?? scope.webkitSpeechRecognition);
}

export function browserSpeechRecognizer(): SpeechRecognizer | null {
  const scope = globalThis as SpeechWindow;
  const Constructor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return Constructor ? new Constructor() : null;
}

export async function requestMicrophonePermission(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}

function transcriptFrom(event: SpeechResultEvent): string {
  let spoken = "";
  for (let index = 0; index < event.results.length; index += 1) {
    spoken += event.results[index]?.[0]?.transcript ?? "";
  }
  return spoken.trim();
}

function isPermissionError(error: string): boolean {
  return error === "not-allowed" || error === "service-not-allowed";
}

export function createSpeechInput(options: {
  createRecognizer: () => SpeechRecognizer | null;
  requestPermission?: () => Promise<void>;
  onTranscript: (spoken: string) => void;
  onPhase: (phase: SpeechPhase, message: string) => void;
}): SpeechInput {
  let recognizer: SpeechRecognizer | null = null;
  let listening = false;
  let supported = true;

  const finish = (phase: SpeechPhase, message: string) => {
    listening = false;
    recognizer = null;
    options.onPhase(phase, message);
  };

  return {
    get supported() {
      return supported;
    },
    async start() {
      if (listening) return;
      const next = options.createRecognizer();
      if (!next) {
        supported = false;
        options.onPhase("unavailable", SPEECH_UNAVAILABLE);
        return;
      }
      try {
        await options.requestPermission?.();
      } catch {
        options.onPhase("denied", SPEECH_DENIED);
        return;
      }
      recognizer = next;
      listening = true;
      next.continuous = true;
      next.interimResults = true;
      next.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
      next.onresult = (event) => {
        const spoken = transcriptFrom(event);
        if (spoken) options.onTranscript(spoken);
      };
      next.onerror = (event) => {
        if (event.error === "aborted") return;
        if (isPermissionError(event.error)) {
          finish("denied", SPEECH_DENIED);
          return;
        }
        finish("error", SPEECH_ERROR);
      };
      next.onend = () => {
        if (!listening) return;
        finish("idle", SPEECH_IDLE);
      };
      try {
        next.start();
        options.onPhase("listening", SPEECH_LISTENING);
      } catch {
        finish("error", SPEECH_ERROR);
      }
    },
    stop() {
      if (!recognizer || !listening) {
        if (listening) finish("idle", SPEECH_IDLE);
        return;
      }
      listening = false;
      try {
        recognizer.stop();
      } catch {
        recognizer.abort?.();
      }
      finish("idle", SPEECH_IDLE);
    },
  };
}
