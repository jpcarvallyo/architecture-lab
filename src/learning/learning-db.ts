import { openDB, type DBSchema } from "idb";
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

async function db() {
  return openDB<LearningDb>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore("progress", { keyPath: "conceptId" });
    },
  });
}

function normalize(conceptId: string, value: LessonProgress | undefined): LessonProgress {
  return { ...emptyProgress(conceptId), ...value, conceptId };
}

export async function loadProgress(conceptId: string): Promise<LessonProgress> {
  if (memoryOnly) return normalize(conceptId, memory.get(conceptId));
  try {
    const database = await db();
    return normalize(conceptId, await database.get("progress", conceptId));
  } catch {
    memoryOnly = true;
    return normalize(conceptId, memory.get(conceptId));
  }
}

export async function saveProgress(progress: LessonProgress): Promise<void> {
  memory.set(progress.conceptId, progress);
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
}
