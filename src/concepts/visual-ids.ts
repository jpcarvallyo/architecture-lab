export const CONCEPT_VISUAL_IDS = [
  "backpressure",
  "idempotency",
  "consistency",
  "availability",
  "sharding",
  "replication",
  "caching",
  "isolation",
  "observability",
  "durable-execution",
  "context-management",
  "semantic-retrieval",
  "tool-authorization",
  "evaluation-loops",
  "react-rendering",
  "state-subscriptions",
  "streaming",
  "browser-performance",
] as const;

export type ConceptVisualId = (typeof CONCEPT_VISUAL_IDS)[number];
