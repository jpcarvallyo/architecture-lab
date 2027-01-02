import { z } from "zod";
import { COMPONENT_TYPES } from "../domain/types";

const emptyArgs = z.object({}).strict();

export const mutationToolSchema = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("add_component"),
    args: z.object({
      componentType: z.enum(COMPONENT_TYPES),
      label: z.string().min(1).max(80).optional(),
    }).strict(),
  }),
  z.object({
    name: z.literal("update_component"),
    args: z.object({
      nodeId: z.string().min(1),
      replicas: z.number().int().min(1).max(500).optional(),
      label: z.string().min(1).max(80).optional(),
    }).strict(),
  }),
  z.object({ name: z.literal("remove_component"), args: z.object({ nodeId: z.string().min(1) }).strict() }),
  z.object({
    name: z.literal("connect_components"),
    args: z.object({
      sourceId: z.string().min(1),
      targetId: z.string().min(1),
      kind: z.enum(["sync", "async"]).optional(),
    }).strict(),
  }),
  z.object({ name: z.literal("disconnect_components"), args: z.object({ edgeId: z.string().min(1) }).strict() }),
]);

export const architectureToolSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("inspect_architecture"), args: emptyArgs }),
  z.object({ name: z.literal("inspect_requirements"), args: emptyArgs }),
  z.object({ name: z.literal("inspect_component"), args: z.object({ nodeId: z.string().min(1) }).strict() }),
  z.object({ name: z.literal("list_supported_components"), args: emptyArgs }),
  z.object({ name: z.literal("list_available_components"), args: emptyArgs }),
  z.object({ name: z.literal("inspect_simulation_results"), args: emptyArgs }),
  z.object({ name: z.literal("run_simulation"), args: z.object({ testId: z.string().min(1) }).strict() }),
  z.object({
    name: z.literal("apply_architecture_changes"),
    args: z.object({ commands: z.array(mutationToolSchema).min(1) }).strict(),
  }),
  ...mutationToolSchema.options,
]);

export type ArchitectureToolCall = z.infer<typeof architectureToolSchema>;
export type MutationToolCall = z.infer<typeof mutationToolSchema>;

export const MODEL_TOOL_NAMES = architectureToolSchema.options.map((option) => option.shape.name.value);

export const READ_TOOL_NAMES = [
  "inspect_architecture",
  "inspect_requirements",
  "inspect_component",
  "list_supported_components",
  "list_available_components",
  "inspect_simulation_results",
] as const;

export function parseArchitectureTool(raw: unknown): { ok: true; call: ArchitectureToolCall } | { ok: false; error: string } {
  const parsed = architectureToolSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path.includes("replicas")) return { ok: false, error: "Replicas can be 1 to 500." };
    return { ok: false, error: issue?.message ?? "Invalid tool call" };
  }
  return { ok: true, call: parsed.data };
}

export function isMutationTool(name: string): boolean {
  return name === "apply_architecture_changes" || mutationToolSchema.options.some((option) => option.shape.name.value === name);
}

export function isReadTool(name: string): boolean {
  return (READ_TOOL_NAMES as readonly string[]).includes(name);
}
