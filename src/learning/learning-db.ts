import { openDB, type IDBPDatabase, type DBSchema } from "idb";
import { emptyProgress, type LessonProgress } from "./progress";

interface LearningDb extends DBSchema {
  progress: {
    key: string;
    value: LessonProgress;
  };
}

const DB_NAME = "architecture-lab-learning";
const memory = new Map<string, LessonProgress>();
let memoryOnly = false;
let opening: Promise<IDBPDatabase<LearningDb>> | null = null;
let writes: Promise<void> = Promise.resolve();

function db(): Promise<IDBPDatabase<LearningDb>> {
  if (!opening) {
    opening = openDB<LearningDb>(DB_NAME, 1, {
      upgrade(database) {
        database.createObjectStore("progress", { keyPath: "conceptId" });
      },
    }).then((database) => {
      database.addEventListener("versionchange", () => {
        database.close();
        opening = null;
      });
      return database;
    }).catch((error: unknown) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

function normalize(conceptId: string, value: LessonProgress | undefined): LessonProgress {
  return { ...emptyProgress(conceptId), ...value, conceptId };
}

function snapshot(progress: LessonProgress): LessonProgress {
  return {
    ...progress,
    guess: progress.guess ? progress.guess.slice() : null,
    fixesFound: { ...progress.fixesFound },
    tickedIdeas: [...progress.tickedIdeas],
    ideaAskedAt: { ...progress.ideaAskedAt },
    review: progress.review ? { ...progress.review } : null,
    predictPick: progress.predictPick ?? null,
    revealedWatchSteps: progress.revealedWatchSteps ?? 0,
    triedFixes: [...(progress.triedFixes ?? [])],
    applyPicks: [...(progress.applyPicks ?? [])],
    missedIdeas: [...(progress.missedIdeas ?? [])],
  };
}

export async function loadAllProgress(): Promise<LessonProgress[]> {
  if (memoryOnly) return [...memory.values()].map((value) => normalize(value.conceptId, value));
  try {
    await writes;
    const database = await db();
    const rows = await database.getAll("progress");
    return rows.map((value) => normalize(value.conceptId, value));
  } catch {
    memoryOnly = true;
    return [...memory.values()].map((value) => normalize(value.conceptId, value));
  }
}

export async function loadProgress(conceptId: string): Promise<LessonProgress> {
  if (memoryOnly) return normalize(conceptId, memory.get(conceptId));
  try {
    await writes;
    const database = await db();
    return normalize(conceptId, await database.get("progress", conceptId));
  } catch {
    memoryOnly = true;
    return normalize(conceptId, memory.get(conceptId));
  }
}

export async function saveProgress(progress: LessonProgress): Promise<void> {
  const next = snapshot(progress);
  memory.set(next.conceptId, next);
  if (memoryOnly) return;
  const run = writes.then(() => write(next));
  writes = run.catch(() => undefined);
  return run;
}

async function write(progress: LessonProgress): Promise<void> {
  if (memoryOnly) return;
  try {
    const database = await db();
    await database.put("progress", progress);
  } catch {
    memoryOnly = true;
  }
}

export function resetLearningDbForTests(): void {
  memory.clear();
  memoryOnly = false;
  writes = Promise.resolve();
  const current = opening;
  opening = null;
  void current?.then((database) => database.close()).catch(() => undefined);
}
