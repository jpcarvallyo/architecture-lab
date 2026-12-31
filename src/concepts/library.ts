export interface Concept {
  id: string;
  title: string;
  constraint: string;
  pattern: string;
  tradeoff: string;
}

export const CONCEPTS: Concept[] = [
  { id: "backpressure", title: "Backpressure", constraint: "Consumers have finite completion rates.", pattern: "Bound queues, shed load, and slow producers when delay rises.", tradeoff: "Shedding protects the core and disappoints the requests you refuse." },
  { id: "idempotency", title: "Idempotency", constraint: "Retries and crashes make 'did it happen?' ambiguous.", pattern: "Record a key before or with the side effect and ignore duplicates.", tradeoff: "Keys need retention, storage, and a definition of sameness." },
  { id: "consistency", title: "Consistency", constraint: "Copies of data do not update at the same instant.", pattern: "Choose where a read must see the latest write.", tradeoff: "Stronger reads usually cost latency or availability." },
  { id: "availability", title: "Availability", constraint: "Machines, zones, and dependencies fail.", pattern: "Remove single points of failure and bound failover time.", tradeoff: "Redundancy adds cost and split-brain risk." },
  { id: "sharding", title: "Sharding", constraint: "One node cannot hold or serve all keys.", pattern: "Partition by a key that spreads load.", tradeoff: "Hot keys and cross-shard queries get harder." },
  { id: "replication", title: "Replication", constraint: "A single copy is both a capacity and durability limit.", pattern: "Use replicas for reads and standbys for failover. They are not the same role.", tradeoff: "Lag and promotion windows create stale reads or brief write outages." },
  { id: "caching", title: "Caching", constraint: "Repeated reads consume scarce downstream capacity.", pattern: "Serve repeats from a nearer store and define invalidation.", tradeoff: "Stale data, stampedes, and cache failure change the failure mode." },
  { id: "isolation", title: "Isolation", constraint: "Shared workers and budgets can be monopolized.", pattern: "Fair scheduling and per-tenant limits.", tradeoff: "Strict isolation can leave capacity idle." },
  { id: "observability", title: "Observability", constraint: "You cannot repair what you cannot see.", pattern: "Measure queue depth, saturation, and error origin.", tradeoff: "Telemetry itself consumes capacity." },
  { id: "durable-execution", title: "Durable execution", constraint: "Long workflows outlive a single process.", pattern: "Checkpoint state and resume after failure.", tradeoff: "Checkpoints add writes and recovery complexity." },
  { id: "context-management", title: "Context management", constraint: "A model window is a hard token budget.", pattern: "Retrieve less, summarize, and reserve output tokens.", tradeoff: "Aggressive compaction can drop the fact the task needed." },
  { id: "semantic-retrieval", title: "Semantic retrieval", constraint: "Thousands of tools cannot all fit in context.", pattern: "Retrieve a relevant, permission-filtered subset.", tradeoff: "Relevance estimates can miss the tool the task required." },
  { id: "tool-authorization", title: "Tool authorization", constraint: "Knowing a tool schema is not permission to run it.", pattern: "Authorize the capability and bind approval to exact arguments.", tradeoff: "Gates add latency and operational load." },
  { id: "evaluation-loops", title: "Evaluation loops", constraint: "Generators and judges both make mistakes.", pattern: "Combine deterministic checks with fallible reviewers and escalation.", tradeoff: "More evaluation costs latency and can still be wrong." },
  { id: "react-rendering", title: "React rendering", constraint: "Render work and DOM commits compete for the main thread.", pattern: "Render less often and commit fewer nodes.", tradeoff: "Batching delays visual updates." },
  { id: "state-subscriptions", title: "State subscriptions", constraint: "A store update wakes its subscribers.", pattern: "Select the slice a component displays.", tradeoff: "Fine-grained subscriptions are easier to get subtly wrong." },
  { id: "streaming", title: "Streaming", constraint: "Events can arrive faster than a UI should commit.", pattern: "Buffer and coalesce before state updates.", tradeoff: "Coalescing can hide intermediate states." },
  { id: "browser-performance", title: "Browser performance", constraint: "Layout, paint, and long tasks block input.", pattern: "Virtualize, defer, and move compute off the main thread.", tradeoff: "Workers and virtualization complicate state and accessibility." },
];
