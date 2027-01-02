import { openDB, type DBSchema } from "idb";
import type { ActivityEntry } from "../domain/activity";
import type { Architecture } from "../domain/types";
import type { InterviewMode } from "../domain/types";
import type { GradeReport, Justification } from "../grading/grade";
import type { TestOutcome } from "../grading/evaluate";

export interface AttemptRecord {
  id: string;
  scenarioId: string;
  mode: InterviewMode;
  startedAt: string;
  updatedAt: string;
  architecture: Architecture;
  revisions: Architecture[];
  conversation: Array<{ role: "user" | "assistant"; text: string }>;
  activity?: ActivityEntry[];
  results: TestOutcome[];
  evidenceKeys?: Record<string, string>;
  testedArchitectures?: Record<string, Architecture>;
  activeResultId?: string | null;
  justification: Justification | null;
  report: GradeReport | null;
  userMutations: number;
  assistantMutations: number;
  completedAt: string | null;
  bestScore: number | null;
  interviewLocked?: boolean;
  abandonedAt?: string | null;
  forkedFromAttemptId?: string | null;
  assistance?: "independent" | "assisted";
  stateGeneration?: number;
  consumedAuthorizationIds?: string[];
}

interface LabDb extends DBSchema {
  attempts: {
    key: string;
    value: AttemptRecord;
    indexes: { "by-scenario": string };
  };
  prefs: {
    key: string;
    value: { key: string; theme?: "dark" | "light"; modelOptIn?: boolean };
  };
}

const DB_NAME = "architecture-lab";

function db() {
  return openDB<LabDb>(DB_NAME, 1, {
    upgrade(database) {
      const attempts = database.createObjectStore("attempts", { keyPath: "id" });
      attempts.createIndex("by-scenario", "scenarioId");
      database.createObjectStore("prefs", { keyPath: "key" });
    },
  });
}

export async function saveAttempt(attempt: AttemptRecord): Promise<void> {
  const database = await db();
  await database.put("attempts", attempt);
}

export async function loadAttempt(id: string): Promise<AttemptRecord | undefined> {
  const database = await db();
  return database.get("attempts", id);
}

export async function listAttempts(): Promise<AttemptRecord[]> {
  const database = await db();
  return database.getAll("attempts");
}

export async function latestAttemptForScenario(scenarioId: string): Promise<AttemptRecord | undefined> {
  const database = await db();
  const rows = await database.getAllFromIndex("attempts", "by-scenario", scenarioId);
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

export async function saveTheme(theme: "dark" | "light"): Promise<void> {
  const database = await db();
  await database.put("prefs", { key: "theme", theme });
}

export async function loadTheme(): Promise<"dark" | "light"> {
  const database = await db();
  const row = await database.get("prefs", "theme");
  return row?.theme ?? "dark";
}

export async function saveModelOptIn(modelOptIn: boolean): Promise<void> {
  const database = await db();
  await database.put("prefs", { key: "model-opt-in", modelOptIn });
}

export async function loadModelOptIn(): Promise<boolean> {
  const database = await db();
  const row = await database.get("prefs", "model-opt-in");
  return Boolean(row?.modelOptIn);
}

export function exportAttemptMarkdown(attempt: AttemptRecord): string {
  return [
    `# ${attempt.scenarioId}`,
    "",
    `Mode: ${attempt.mode}`,
    `Updated: ${attempt.updatedAt}`,
    `Score: ${attempt.report?.overall ?? "in progress"}`,
    "",
    "## Architecture revisions",
    `${attempt.revisions.length}`,
    "",
    "## Knowledge gaps",
    ...(attempt.report?.missing ?? ["None recorded"]),
  ].join("\n");
}
