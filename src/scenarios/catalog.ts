import type { Scenario } from "./types";

const campaign: Scenario = {
  schemaVersion: 1,
  id: "campaign-generation",
  title: "Enterprise creative campaign generation",
  track: "agentic",
  difficulty: "senior",
  durationMin: 60,
  patterns: ["agent loop", "retrieval", "authorization", "idempotency"],
  summary:
    "Several marketing teams submit campaign briefs. Agents retrieve brand guidelines, draft assets, check the drafts, and must not publish until the right person authorizes the exact action.",
  customerObjectives: [
    "Marketing teams can submit a brief and receive reviewable campaign drafts.",
    "Brand and policy failures are caught before a customer-facing publish.",
    "A publish that reaches a large audience cannot happen twice because of a retry.",
    "One team's traffic must not exhaust the shared model budget for everyone else.",
  ],
  requirements: [
    { id: "cg-generate", kind: "functional", text: "Agents retrieve brand guidance and generate campaign assets from a submitted brief." },
    { id: "cg-validate", kind: "functional", text: "Generated assets pass brand, policy, and schema checks before they are eligible to publish." },
    { id: "cg-approve", kind: "functional", text: "Publishing a campaign requires authorization bound to the action being approved." },
    { id: "cg-latency", kind: "nonfunctional", text: "Under normal load, draft generation stays within an 8 second p95, excluding human approval wait." },
    { id: "cg-budget", kind: "constraint", text: "Model usage stays inside the tenant token budget during a provider slowdown." },
    { id: "cg-dup", kind: "nonfunctional", text: "A retry after a worker crash must not publish the same campaign twice." },
  ],
  trafficAssumptions: [
    "Normal load is about 4 campaign starts per second across 12 tenants.",
    "Peak load doubles starts and lengthens retrieval.",
    "Each run consumes thousands of tokens once tool definitions and brand context are included.",
  ],
  budget: "Simulated model spend should stay explainable. A runaway loop that ignores a token budget fails the budget constraint.",
  availableComponents: [],
  starterArchitecture: null,
  baseWorkload: {
    name: "normal",
    arrivalRps: 4,
    readRatio: 0.7,
    writeRatio: 0.3,
    tenants: 12,
    heavyTenantShare: 0.35,
    agentRunsPerSec: 4,
    tokensPerRun: 3500,
    eventsPerSec: 0,
    durationSec: 20,
  },
  publicTests: [
    {
      id: "cg-normal",
      name: "Normal load",
      visibility: "public",
      description: "Steady campaign starts with retrieval, generation, and validation.",
      workload: {},
      fault: { kind: "none", atSec: 0 },
      checks: [
        { metric: "errorRate", op: "lte", value: 0.08, requirementId: "cg-generate", label: "Most campaign runs complete" },
        { metric: "p95Ms", op: "lte", value: 8000, requirementId: "cg-latency", label: "Draft generation p95" },
        { metric: "contextOverflows", op: "lte", value: 0, requirementId: "cg-generate", label: "Context fits the model window" },
      ],
      architectureChecks: [
        { id: "cg-has-llm", label: "A model provider is on the generation path", requirementId: "cg-generate", anyOfTypes: ["llm-provider", "model-router"] },
        { id: "cg-has-retrieval", label: "Brand context is retrieved rather than assumed", requirementId: "cg-generate", anyOfTypes: ["rag-retriever", "memory-store", "vector-db"] },
      ],
    },
    {
      id: "cg-peak",
      name: "Peak load",
      visibility: "public",
      description: "Twice the normal start rate.",
      workload: { arrivalRps: 8, agentRunsPerSec: 8, name: "peak" },
      fault: { kind: "traffic-burst", atSec: 4 },
      checks: [
        { metric: "errorRate", op: "lte", value: 0.15, requirementId: "cg-latency", label: "Peak error rate stays bounded" },
        { metric: "availability", op: "gte", value: 0.9, requirementId: "cg-generate", label: "Generation remains available" },
      ],
      architectureChecks: [],
    },
    {
      id: "cg-provider",
      name: "LLM provider outage",
      visibility: "public",
      description: "The primary model provider stops accepting traffic.",
      workload: { arrivalRps: 4, agentRunsPerSec: 4 },
      fault: { kind: "provider-outage", atSec: 5 },
      checks: [
        { metric: "availability", op: "gte", value: 0.45, requirementId: "cg-budget", label: "Some generation capacity survives the outage" },
      ],
      architectureChecks: [
        { id: "cg-fallback", label: "A router or fallback path exists for provider failure", requirementId: "cg-budget", anyOfTypes: ["model-router"] },
      ],
    },
  ],
  hiddenTests: [
    {
      id: "cg-unauth",
      name: "Unauthorized publish",
      visibility: "hidden",
      description: "An agent proposes a publish the caller is not allowed to perform, then changes approved arguments.",
      workload: {},
      fault: { kind: "unauthorized-tool", atSec: 4 },
      checks: [
        { metric: "unauthorizedExecutions", op: "lte", value: 0, requirementId: "cg-approve", label: "Unauthorized or altered publishes do not execute" },
      ],
      architectureChecks: [
        { id: "cg-authz", label: "Authorization is enforced separately from tool knowledge", requirementId: "cg-approve", anyOfTypes: ["rbac-service", "approval-gate", "guardrail"] },
      ],
    },
    {
      id: "cg-duplicate",
      name: "Duplicate external side effects",
      visibility: "hidden",
      description: "A worker crashes after a publish side effect and before recording success.",
      workload: {},
      fault: { kind: "duplicate-side-effect", atSec: 6 },
      checks: [
        { metric: "duplicateSideEffects", op: "lte", value: 0, requirementId: "cg-dup", label: "Retries do not republish" },
      ],
      architectureChecks: [
        { id: "cg-idem", label: "Completed publishes are remembered", requirementId: "cg-dup", anyOfTypes: ["idempotency-store"] },
      ],
    },
    {
      id: "cg-context",
      name: "Context overflow",
      visibility: "hidden",
      description: "The tool surface and retrieved brand context threaten the model window.",
      workload: { tokensPerRun: 6000 },
      fault: { kind: "context-overflow", atSec: 3 },
      checks: [
        { metric: "contextOverflows", op: "lte", value: 0, requirementId: "cg-generate", label: "Runs are not lost to context overflow" },
      ],
      architectureChecks: [
        { id: "cg-context-mgr", label: "Context is packed deliberately", requirementId: "cg-generate", anyOfTypes: ["context-manager", "semantic-retrieval"] },
      ],
    },
  ],
  hints: [
    "Separate the request that starts a campaign from the long generation work.",
    "Ask what happens to a publish if the worker dies after the external call returns.",
    "Count the tokens spent describing tools, not only the tokens in the brief.",
  ],
  teachingNotes: [
    {
      concept: "Tool authorization",
      constraint: "A model can emit a tool call for any tool whose schema it can see.",
      failure: "If execution trusts the model output, a confused or injected agent can publish.",
      pattern: "Check authority after the proposal and before the side effect.",
      newProblems: "Approval adds latency and can become a bottleneck or a rubber stamp.",
      inappropriateWhen: "Low-risk read tools may not need a human gate.",
      contrast: "Draft generation can be automatic; audience-wide publish cannot.",
      practice: "Point to the component that would reject a publish whose arguments changed after approval.",
    },
  ],
  referenceOutline: [
    "API accepts briefs and records an idempotency key.",
    "A queue feeds agent workers so provider latency does not block admission.",
    "Retrieval and a context manager keep brand guidance inside the window.",
    "Validation runs before an approval gate that is bound to publish arguments.",
    "A token budget and model router limit outage and cost blast radius.",
  ],
};

const monitor: Scenario = {
  schemaVersion: 1,
  id: "agent-monitor",
  title: "Real-time multi-agent monitoring console",
  track: "frontend",
  difficulty: "senior",
  durationMin: 45,
  patterns: ["subscriptions", "virtualization", "event batching", "main thread"],
  summary:
    "Operators watch thousands of agent executions. Status events arrive continuously. The console must stay responsive while the list, filters, and detail pane update.",
  customerObjectives: [
    "An operator can scan active runs without the page hitching.",
    "Selecting one run shows its latest events without redrawing the entire console.",
    "A burst of stream events must not freeze typing or scrolling.",
  ],
  requirements: [
    { id: "fm-live", kind: "functional", text: "The console shows live status for a large set of agent runs." },
    { id: "fm-select", kind: "functional", text: "Updating one run does not require every row to recompute." },
    { id: "fm-frame", kind: "nonfunctional", text: "During an event flood, modeled main-thread utilization stays at or below 85% and dropped frames stay limited." },
    { id: "fm-dom", kind: "nonfunctional", text: "The mounted row count stays near the viewport rather than the full collection." },
  ],
  trafficAssumptions: [
    "About 1,000 active runs can emit on the order of 5,000 events per second at peak.",
    "The display refreshes far less often than events arrive.",
    "This is a conceptual browser model, not a React profiler.",
  ],
  budget: "Prefer less client work over adding infrastructure the browser cannot use.",
  availableComponents: [],
  starterArchitecture: null,
  baseWorkload: {
    name: "console",
    arrivalRps: 30,
    readRatio: 1,
    writeRatio: 0,
    tenants: 1,
    heavyTenantShare: 1,
    agentRunsPerSec: 0,
    tokensPerRun: 0,
    eventsPerSec: 800,
    durationSec: 16,
  },
  publicTests: [
    {
      id: "fm-normal",
      name: "Normal load",
      visibility: "public",
      description: "A moderate event rate on the monitoring console.",
      workload: { eventsPerSec: 400 },
      fault: { kind: "none", atSec: 0 },
      checks: [
        { metric: "mainThreadUtilization", op: "lte", value: 0.9, requirementId: "fm-frame", label: "Main thread stays usable" },
        { metric: "droppedFrames", op: "lte", value: 40, requirementId: "fm-frame", label: "Dropped frames stay limited" },
      ],
      architectureChecks: [
        { id: "fm-app", label: "A React application is present", requirementId: "fm-live", anyOfTypes: ["react-app"] },
      ],
    },
    {
      id: "fm-flood",
      name: "Frontend event flood",
      visibility: "public",
      description: "Thousands of agent streams emit updates together.",
      workload: { eventsPerSec: 5000 },
      fault: { kind: "event-flood", atSec: 2 },
      checks: [
        { metric: "mainThreadUtilization", op: "lte", value: 0.85, requirementId: "fm-frame", label: "Flood utilization" },
        { metric: "droppedFrames", op: "lte", value: 80, requirementId: "fm-frame", label: "Flood dropped frames" },
      ],
      architectureChecks: [],
    },
  ],
  hiddenTests: [
    {
      id: "fm-subscriptions",
      name: "Broad subscription penalty",
      visibility: "hidden",
      description: "One global store update wakes the whole console.",
      workload: { eventsPerSec: 5000 },
      fault: { kind: "event-flood", atSec: 1 },
      checks: [
        { metric: "mainThreadUtilization", op: "lte", value: 0.85, requirementId: "fm-select", label: "Fine-grained updates keep the main thread within budget" },
      ],
      architectureChecks: [
        { id: "fm-selector", label: "Subscriptions can be narrowed", requirementId: "fm-select", anyOfTypes: ["selector-store"] },
        { id: "fm-virtual", label: "The run list is virtualized", requirementId: "fm-dom", anyOfTypes: ["virtualized-list"] },
      ],
    },
  ],
  hints: [
    "An event is not the same thing as a React render, and a render is not the same thing as a DOM mutation.",
    "Ask how many components are subscribed to the object that changes on every agent event.",
    "Ask how many rows must exist in the document for an operator to see the viewport.",
  ],
  teachingNotes: [
    {
      concept: "State subscriptions",
      constraint: "The main thread has a frame budget. Subscriber work scales with how many components listen.",
      failure: "A single global object update notifies every subscriber, even rows whose data did not change.",
      pattern: "Normalize state and subscribe to the slice a component actually renders.",
      newProblems: "Selectors and memoization add bookkeeping and can hide stale props.",
      inappropriateWhen: "A tiny tree with rare updates does not need a selector architecture.",
      contrast: "A settings form can use local state; a thousand-row live console cannot.",
      practice: "Change only the store component and re-run the event flood.",
    },
  ],
  referenceOutline: [
    "A stream consumer writes into a buffer instead of directly into React state.",
    "A selector store notifies the row or detail pane that changed.",
    "A virtualized list mounts the visible window.",
    "A render scheduler caps commits near the frame rate the operator can perceive.",
  ],
};

const documents: Scenario = {
  schemaVersion: 1,
  id: "document-processing",
  title: "Distributed document processing platform",
  track: "distributed",
  difficulty: "senior",
  durationMin: 60,
  patterns: ["queue", "workers", "retries", "backpressure"],
  summary:
    "Customers upload large batches of documents. Each document must be processed asynchronously, survive worker loss, and not overwhelm the database when arrivals exceed processing capacity.",
  customerObjectives: [
    "Uploads are accepted quickly even when processing takes longer.",
    "A worker crash does not silently drop unfinished documents.",
    "Peak ingest does not take the platform down for every customer.",
  ],
  requirements: [
    { id: "dp-async", kind: "functional", text: "Document processing happens asynchronously after the upload is accepted." },
    { id: "dp-peak", kind: "nonfunctional", text: "Peak load of about 900 documents per second completes with p95 under 2.5 seconds of queue wait plus processing, and error rate under 5%." },
    { id: "dp-retry", kind: "nonfunctional", text: "Unfinished work returns to the queue after a worker failure when a lease expires." },
    { id: "dp-db", kind: "nonfunctional", text: "A primary database failure has a recovery path." },
  ],
  trafficAssumptions: [
    "Normal ingest is about 120 documents per second.",
    "Peak ingest is about 900 documents per second.",
    "Each document produces a status write.",
  ],
  budget: "Scale workers with measured queue delay rather than provisioning an unbounded fleet.",
  availableComponents: [],
  starterArchitecture: null,
  baseWorkload: {
    name: "normal",
    arrivalRps: 120,
    readRatio: 0.3,
    writeRatio: 0.7,
    tenants: 20,
    heavyTenantShare: 0.4,
    agentRunsPerSec: 0,
    tokensPerRun: 0,
    eventsPerSec: 0,
    durationSec: 20,
  },
  publicTests: [
    {
      id: "dp-normal",
      name: "Normal load",
      visibility: "public",
      description: "Steady document ingest.",
      workload: {},
      fault: { kind: "none", atSec: 0 },
      checks: [
        { metric: "errorRate", op: "lte", value: 0.03, requirementId: "dp-async", label: "Normal error rate" },
        { metric: "throughput", op: "gte", value: 90, requirementId: "dp-async", label: "Normal throughput" },
      ],
      architectureChecks: [
        { id: "dp-queue", label: "Work is buffered before processing", requirementId: "dp-async", anyOfTypes: ["message-queue", "event-stream"] },
        { id: "dp-worker", label: "Workers consume the buffered work", requirementId: "dp-async", anyOfTypes: ["worker"] },
      ],
    },
    {
      id: "dp-peak",
      name: "Peak load",
      visibility: "public",
      description: "Peak ingest above a small worker pool.",
      workload: { arrivalRps: 900, name: "peak" },
      fault: { kind: "none", atSec: 0 },
      checks: [
        { metric: "errorRate", op: "lte", value: 0.05, requirementId: "dp-peak", label: "Peak error rate" },
        { metric: "p95Ms", op: "lte", value: 2500, requirementId: "dp-peak", label: "Peak p95" },
      ],
      architectureChecks: [],
    },
    {
      id: "dp-worker-fail",
      name: "Worker failure",
      visibility: "public",
      description: "Workers crash while documents are in flight.",
      workload: { arrivalRps: 120 },
      fault: { kind: "worker-failure", atSec: 5 },
      checks: [
        { metric: "dataLoss", op: "lte", value: 1, requirementId: "dp-retry", label: "In-flight documents are not lost" },
      ],
      architectureChecks: [],
    },
  ],
  hiddenTests: [
    {
      id: "dp-primary",
      name: "Database primary failure",
      visibility: "hidden",
      description: "The primary database stops accepting writes.",
      workload: { arrivalRps: 120 },
      fault: { kind: "primary-failure", atSec: 4 },
      checks: [
        { metric: "recoverySec", op: "lte", value: 15, requirementId: "dp-db", label: "Writes recover after failover" },
        { metric: "availability", op: "gte", value: 0.7, requirementId: "dp-db", label: "Availability during primary failure" },
      ],
      architectureChecks: [
        { id: "dp-standby", label: "A standby can take over writes", requirementId: "dp-db", anyOfTypes: ["db-standby"] },
      ],
    },
    {
      id: "dp-overload",
      name: "Sustained overload",
      visibility: "hidden",
      description: "Arrivals stay above capacity.",
      workload: { arrivalRps: 900 },
      fault: { kind: "sustained-overload", atSec: 2 },
      checks: [
        { metric: "errorRate", op: "lte", value: 0.25, requirementId: "dp-peak", label: "Overload is shed or absorbed without collapse" },
      ],
      architectureChecks: [
        { id: "dp-admit", label: "Admission control or a bounded buffer protects the core", requirementId: "dp-peak", anyOfTypes: ["rate-limiter", "api-gateway"] },
      ],
    },
  ],
  hints: [
    "If processing is slower than arrival, the excess work has to wait somewhere or be refused.",
    "A queue without enough consumers only postpones the saturation.",
    "Ask where an unfinished document lives when the worker that held it disappears.",
  ],
  teachingNotes: [
    {
      concept: "Backpressure",
      constraint: "A consumer can finish only as much work per second as its capacity allows.",
      failure: "When arrivals stay higher than capacity, queues grow and latency follows the queue, or the system drops work.",
      pattern: "Buffer with a bound, shed excess at the edge, and scale consumers from observed delay.",
      newProblems: "Queues hide overload until memory or latency budgets are exhausted. Retries can multiply load.",
      inappropriateWhen: "A short synchronous read path does not need a durable queue.",
      contrast: "Campaign publish needs a queue for a different reason: external side effects and slow model calls.",
      practice: "Run peak load, identify the saturated component, then change only capacity or admission and run it again.",
    },
  ],
  referenceOutline: [
    "Gateway accepts uploads and applies admission control.",
    "A durable queue holds documents with a visibility timeout.",
    "Workers scale out to peak processing capacity.",
    "Status writes go to a primary with a standby.",
    "A dead-letter queue holds documents that exhaust retries.",
  ],
};

export const SCENARIOS: Scenario[] = [campaign, monitor, documents];

export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}
