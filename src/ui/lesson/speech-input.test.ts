import { describe, expect, it } from "vitest";
import {
  SPEECH_DENIED,
  SPEECH_ERROR,
  SPEECH_LISTENING,
  SPEECH_UNAVAILABLE,
  applySpokenRevision,
  createSpeechInput,
  mergeSpokenAnswer,
  type SpeechErrorEvent,
  type SpeechRecognizer,
  type SpeechResultEvent,
} from "./speech-input";

class FakeRecognizer implements SpeechRecognizer {
  continuous = false;
  interimResults = false;
  lang = "";
  started = 0;
  stopped = 0;
  aborted = 0;
  onresult: ((event: SpeechResultEvent) => void) | null = null;
  onerror: ((event: SpeechErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;

  start() {
    this.started += 1;
    this.onstart?.();
  }

  stop() {
    this.stopped += 1;
    this.onend?.();
  }

  abort() {
    this.aborted += 1;
    this.onend?.();
  }

  emitResult(transcript: string, isFinal = true, resultIndex = 0) {
    this.onresult?.({
      resultIndex,
      results: {
        length: resultIndex + 1,
        [resultIndex]: { isFinal, 0: { transcript } },
      },
    });
  }

  emitError(error: string) {
    this.onerror?.({ error });
  }
}

function collect() {
  const phases: Array<{ phase: string; message: string }> = [];
  const spoken: string[] = [];
  return {
    phases,
    spoken,
    onPhase: (phase: string, message: string) => {
      phases.push({ phase, message });
    },
    onTranscript: (text: string) => {
      spoken.push(text);
    },
  };
}

describe("mergeSpokenAnswer", () => {
  it("fills an empty answer with the spoken words", () => {
    expect(mergeSpokenAnswer("", "the queue can still retry")).toBe("the queue can still retry");
    expect(mergeSpokenAnswer("   ", "the queue can still retry")).toBe("the queue can still retry");
  });

  it("appends speech when the box already has text", () => {
    expect(mergeSpokenAnswer("A retry needs the same key.", "so nobody is charged twice")).toBe(
      "A retry needs the same key. so nobody is charged twice",
    );
    expect(mergeSpokenAnswer("A retry needs the same key. ", "so nobody is charged twice")).toBe(
      "A retry needs the same key. so nobody is charged twice",
    );
  });
});

describe("applySpokenRevision", () => {
  it("replaces a revised spoken phrase and keeps the typed words", () => {
    expect(applySpokenRevision("the key word please", "the key word", "the keyword is saved first")).toBe(
      "the keyword is saved first please",
    );
  });
});

describe("createSpeechInput", () => {
  it("starts the fake recognizer and reports listening", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();

    expect(fake.started).toBe(1);
    expect(fake.continuous).toBe(true);
    expect(events.phases.at(-1)).toEqual({ phase: "listening", message: SPEECH_LISTENING });
  });

  it("forwards the spoken transcript so the answer can be filled or appended", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();
    fake.emitResult("the queue can still retry", false);
    fake.emitResult("the queue can still retry a job", true);

    expect(events.spoken).toEqual(["the queue can still retry", "the queue can still retry a job"]);
    expect(mergeSpokenAnswer("", events.spoken.at(-1)!)).toBe("the queue can still retry a job");
    expect(mergeSpokenAnswer("Typed first.", events.spoken.at(-1)!)).toBe(
      "Typed first. the queue can still retry a job",
    );
  });

  it("stops listening when asked", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();
    speech.stop();

    expect(fake.stopped).toBe(1);
    expect(events.phases.at(-1)?.phase).toBe("idle");
  });

  it("reports that speaking is unavailable when the browser has no recognizer", async () => {
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => null,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();

    expect(speech.supported).toBe(false);
    expect(events.phases.at(-1)).toEqual({ phase: "unavailable", message: SPEECH_UNAVAILABLE });
    expect(events.spoken).toEqual([]);
  });

  it("reports a denied microphone and leaves the session idle", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      },
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();

    expect(fake.started).toBe(0);
    expect(events.phases.at(-1)).toEqual({ phase: "denied", message: SPEECH_DENIED });
  });

  it("reports a recognition permission error from the recognizer", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();
    fake.emitError("not-allowed");

    expect(events.phases.at(-1)).toEqual({ phase: "denied", message: SPEECH_DENIED });
  });

  it("reports other recognition errors", async () => {
    const fake = new FakeRecognizer();
    const events = collect();
    const speech = createSpeechInput({
      createRecognizer: () => fake,
      requestPermission: async () => undefined,
      onTranscript: events.onTranscript,
      onPhase: events.onPhase,
    });

    await speech.start();
    fake.emitError("network");

    expect(events.phases.at(-1)).toEqual({ phase: "error", message: SPEECH_ERROR });
  });
});
