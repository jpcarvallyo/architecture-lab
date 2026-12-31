import { loadAttempt, saveAttempt, type AttemptRecord } from "./db";

export interface AttemptWriter {
  load(id: string): Promise<AttemptRecord | undefined>;
  save(record: AttemptRecord): Promise<void>;
}

const indexedDbWriter: AttemptWriter = {
  load: loadAttempt,
  save: saveAttempt,
};

const queues = new Map<string, Promise<void>>();
const holds = new Map<string, Promise<void>>();
const releases = new Map<string, () => void>();

function cloneRecord(record: AttemptRecord): AttemptRecord {
  return structuredClone(record);
}

function preserveAbandonment(incoming: AttemptRecord, existing: AttemptRecord | undefined): AttemptRecord {
  if (!existing?.abandonedAt || incoming.abandonedAt) return incoming;
  return {
    ...incoming,
    abandonedAt: existing.abandonedAt,
    interviewLocked: existing.interviewLocked ?? incoming.interviewLocked,
  };
}

export function holdPersistenceWrites(attemptId: string): void {
  if (holds.has(attemptId)) return;
  let release: () => void = () => undefined;
  holds.set(attemptId, new Promise<void>((resolve) => {
    release = resolve;
  }));
  releases.set(attemptId, release);
}

export function releasePersistenceWrites(): void {
  for (const release of releases.values()) release();
  holds.clear();
  releases.clear();
}

export function resetPersistenceForTests(): void {
  queues.clear();
  releasePersistenceWrites();
}

export function enqueueAttemptWrite(record: AttemptRecord, writer: AttemptWriter = indexedDbWriter): Promise<void> {
  const snapshot = cloneRecord(record);
  const previous = queues.get(snapshot.id) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(async () => {
    const held = holds.get(snapshot.id);
    if (held) await held;
    const existing = await writer.load(snapshot.id);
    await writer.save(preserveAbandonment(snapshot, existing));
  });
  queues.set(snapshot.id, run.then(() => undefined, () => undefined));
  return run;
}

export async function flushAttemptWrites(attemptId: string): Promise<void> {
  await queues.get(attemptId);
}

export async function flushPersistence(): Promise<void> {
  await Promise.all([...queues.values()]);
}

if (typeof window !== "undefined" && import.meta.env.DEV) {
  (window as Window & {
    __labPersistence?: {
      hold: (attemptId: string) => void;
      release: () => void;
    };
  }).__labPersistence = {
    hold: holdPersistenceWrites,
    release: releasePersistenceWrites,
  };
}
