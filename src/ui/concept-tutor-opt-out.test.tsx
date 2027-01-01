/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conceptById } from "../concepts/library";
import { useLabStore } from "../store/lab-store";
import { useConceptTutor } from "./ConceptTutor";

const modelCompanionAvailable = vi.fn();
const requestLessonReply = vi.fn();

vi.mock("../ai/companion-client", () => ({
  modelCompanionAvailable: () => modelCompanionAvailable(),
  requestLessonReply: (input: unknown) => requestLessonReply(input),
}));

vi.mock("../persistence/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../persistence/db")>();
  return {
    ...actual,
    saveModelOptIn: vi.fn(async () => undefined),
  };
});

function deferredReply() {
  let resolve!: (value: string | null) => void;
  const promise = new Promise<string | null>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function HandbookTutorHarness() {
  const concept = conceptById("isolation");
  if (!concept) throw new Error("missing isolation concept");
  const tutor = useConceptTutor(concept);
  return (
    <div>
      <button type="button" onClick={() => tutor.setOpen(true)}>Open tutor</button>
      {tutor.open ? tutor.panel : null}
    </div>
  );
}

async function openOptedInTutor(user: ReturnType<typeof userEvent.setup>) {
  render(<HandbookTutorHarness />);
  await user.click(screen.getByRole("button", { name: "Open tutor" }));
  const optIn = await screen.findByTestId("lesson-tutor-model-opt-in");
  expect(optIn).toHaveProperty("checked", true);
  return optIn;
}

async function askDeferred(user: ReturnType<typeof userEvent.setup>, question: string) {
  await user.type(screen.getByTestId("lesson-tutor-input"), question);
  await user.click(screen.getByTestId("lesson-tutor-ask"));
  expect(await screen.findByText("Thinking…")).toBeTruthy();
}

describe("handbook model opt-out", () => {
  beforeEach(() => {
    modelCompanionAvailable.mockReset();
    requestLessonReply.mockReset();
    modelCompanionAvailable.mockResolvedValue(true);
    useLabStore.setState({
      modelOptIn: true,
      interviewLocked: false,
      reviewUnlocked: false,
    });
  });

  afterEach(() => {
    cleanup();
    useLabStore.setState({ modelOptIn: false });
  });

  it("clears thinking when opt-out cancels a pending handbook reply", async () => {
    const user = userEvent.setup();
    const pending = deferredReply();
    requestLessonReply.mockReturnValueOnce(pending.promise);

    const optIn = await openOptedInTutor(user);
    await askDeferred(user, "why isolate tenants");
    await user.click(optIn);
    expect(useLabStore.getState().modelOptIn).toBe(false);

    await waitFor(() => {
      expect(screen.queryByText("Thinking…")).toBeNull();
    });

    pending.resolve("Late model reply about isolation.");
    await act(async () => {
      await pending.promise;
    });
    expect(requestLessonReply).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Late model reply about isolation.")).toBeNull();
    expect(screen.queryByText("Thinking…")).toBeNull();
  });

  it("keeps a newer handbook request thinking after a cancelled reply arrives", async () => {
    const user = userEvent.setup();
    const first = deferredReply();
    const second = deferredReply();
    requestLessonReply
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const optIn = await openOptedInTutor(user);
    await askDeferred(user, "why isolate tenants");
    await user.click(optIn);
    expect(useLabStore.getState().modelOptIn).toBe(false);
    await waitFor(() => {
      expect(screen.queryByText("Thinking…")).toBeNull();
    });

    await user.click(optIn);
    await askDeferred(user, "how does isolation fail");

    first.resolve("Stale model reply.");
    await act(async () => {
      await first.promise;
    });
    expect(screen.getByText("Thinking…")).toBeTruthy();
    expect(screen.queryByText("Stale model reply.")).toBeNull();

    second.resolve("Current model reply.");
    expect(await screen.findByText("Current model reply.")).toBeTruthy();
    expect(screen.queryByText("Stale model reply.")).toBeNull();
    expect(screen.queryByText("Thinking…")).toBeNull();
  });
});
