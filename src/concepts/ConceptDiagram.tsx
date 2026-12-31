import { useState, type ReactNode } from "react";
import { Arrow, Caption, DiagramFrame, NodeBox, Toggle } from "./diagram-kit";
import type { ConceptVisualId } from "./visual-ids";

function BackpressureDiagram() {
  const [bounded, setBounded] = useState(true);
  return (
    <DiagramFrame
      label="Backpressure diagram: incoming demand exceeding downstream capacity"
      controls={<Toggle pressed={bounded} onPressedChange={setBounded}>{bounded ? "Bounded queue" : "Unbounded queue"}</Toggle>}
    >
      <NodeBox x={24} y={108} title="Producers" detail="400 jobs/s" tone="load" />
      <Arrow x1={148} y1={134} x2={196} y2={134} label="arrivals" />
      <rect x={200} y={70} width={220} height={140} rx="8" fill="var(--panel)" stroke="var(--line-strong)" />
      <Caption x={214} y={92}>{bounded ? "Queue bound = 8" : "Queue bound = none"}</Caption>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((slot) => (
        <rect key={slot} x={214 + slot * 24} y={112} width={20} height={36} rx="3" fill={slot < (bounded ? 8 : 8) ? "var(--load)" : "var(--muted)"} opacity={bounded || slot < 8 ? 0.85 : 0.4} />
      ))}
      {!bounded ? (
        <>
          {[0, 1, 2, 3, 4, 5].map((slot) => (
            <rect key={`extra-${slot}`} x={214 + slot * 24} y={156} width={20} height={36} rx="3" fill="var(--fail)" opacity="0.7" />
          ))}
          <Caption x={214} y={204}>Depth keeps growing</Caption>
        </>
      ) : (
        <Caption x={214} y={176}>Full: refuse or delay</Caption>
      )}
      <Arrow x1={424} y1={134} x2={476} y2={134} label="drain" />
      <NodeBox x={480} y={108} title="Consumers" detail="120 jobs/s" tone="ok" />
      <Caption x={24} y={250}>Demand exceeds completion rate. The bound decides whether wait is limited.</Caption>
    </DiagramFrame>
  );
}

function IdempotencyDiagram() {
  const [sameKey, setSameKey] = useState(true);
  return (
    <DiagramFrame
      label="Idempotency diagram: duplicate requests producing one business outcome"
      controls={<Toggle pressed={sameKey} onPressedChange={setSameKey}>{sameKey ? "Retry reuses key" : "Retry makes a new key"}</Toggle>}
    >
      <NodeBox x={24} y={48} title="First call" detail="key = pay-19" />
      <Arrow x1={148} y1={74} x2={210} y2={74} />
      <NodeBox x={214} y={48} w={150} title="Charge $40" detail="receipt stored" tone="ok" />
      <NodeBox x={24} y={156} title="Retry" detail={sameKey ? "key = pay-19" : "key = pay-20"} tone={sameKey ? "ok" : "fail"} />
      <Arrow x1={148} y1={182} x2={210} y2={182} />
      <NodeBox x={214} y={156} w={150} title={sameKey ? "Same receipt" : "Second charge"} detail={sameKey ? "ignored duplicate" : "duplicate effect"} tone={sameKey ? "ok" : "fail"} />
      <NodeBox x={430} y={100} w={250} h={72} title="Business outcome" detail={sameKey ? "one charge of $40" : "two charges of $40"} tone={sameKey ? "ok" : "fail"} />
      <Caption x={24} y={250}>The network may deliver twice. The key decides whether the business effect happens twice.</Caption>
    </DiagramFrame>
  );
}

function ConsistencyDiagram() {
  const [lagging, setLagging] = useState(true);
  return (
    <DiagramFrame
      label="Consistency diagram: a write on the primary and a possibly stale replica read"
      controls={<Toggle pressed={lagging} onPressedChange={setLagging}>{lagging ? "Replica still lagging" : "Replica caught up"}</Toggle>}
    >
      <NodeBox x={40} y={40} title="Writer" detail="status = done" />
      <Arrow x1={164} y1={66} x2={230} y2={66} label="write" />
      <NodeBox x={234} y={40} title="Primary" detail="done" tone="ok" />
      <Arrow x1={354} y1={66} x2={430} y2={66} label="replicate" />
      <NodeBox x={434} y={40} title="Replica" detail={lagging ? "running" : "done"} tone={lagging ? "load" : "ok"} />
      <NodeBox x={40} y={160} title="Owner read" detail="primary: done" tone="ok" />
      <NodeBox x={234} y={160} w={160} title="Dashboard read" detail={lagging ? "replica: running" : "replica: done"} tone={lagging ? "load" : "ok"} />
      <Caption x={40} y={250}>Name the read. The owner may need the latest write; the dashboard may tolerate lag.</Caption>
    </DiagramFrame>
  );
}

function AvailabilityDiagram() {
  const [failed, setFailed] = useState(true);
  return (
    <DiagramFrame
      label="Availability diagram: traffic moving away from a failed instance"
      controls={<Toggle pressed={failed} onPressedChange={setFailed}>{failed ? "Instance B failed" : "Both instances healthy"}</Toggle>}
    >
      <NodeBox x={40} y={114} title="Clients" />
      <Arrow x1={164} y1={140} x2={230} y2={140} />
      <NodeBox x={234} y={114} title="Balancer" detail={failed ? "skips B" : "A and B"} />
      <Arrow x1={358} y1={120} x2={430} y2={70} />
      <Arrow x1={358} y1={160} x2={430} y2={200} />
      <NodeBox x={434} y={40} title="Instance A" detail="serving" tone="ok" />
      <NodeBox x={434} y={176} title="Instance B" detail={failed ? "failed" : "serving"} tone={failed ? "fail" : "ok"} />
      <Caption x={40} y={250}>Redundancy helps only if traffic can move and writes still have one owner.</Caption>
    </DiagramFrame>
  );
}

function ShardingDiagram() {
  const [hot, setHot] = useState(false);
  return (
    <DiagramFrame
      label="Sharding diagram: partition keys distributing requests across databases"
      controls={<Toggle pressed={hot} onPressedChange={setHot}>{hot ? "Hot key on shard B" : "Keys spread evenly"}</Toggle>}
    >
      <NodeBox x={24} y={114} title="Router" detail="hash(key)" />
      <Arrow x1={148} y1={140} x2={200} y2={70} />
      <Arrow x1={148} y1={140} x2={200} y2={140} />
      <Arrow x1={148} y1={140} x2={200} y2={210} />
      <NodeBox x={204} y={40} w={150} title="Shard A" detail={hot ? "tenant-2" : "tenants 1,4"} />
      <NodeBox x={204} y={114} w={150} title="Shard B" detail={hot ? "tenant-9 flood" : "tenants 2,5"} tone={hot ? "load" : "default"} />
      <NodeBox x={204} y={188} w={150} title="Shard C" detail={hot ? "tenant-3" : "tenants 3,6"} />
      <NodeBox x={430} y={114} w={250} h={72} title={hot ? "Hot shard" : "Balanced load"} detail={hot ? "B is saturated; A and C idle" : "each shard owns a subset"} tone={hot ? "load" : "ok"} />
      <Caption x={24} y={258}>A shard key that concentrates traffic creates a hotspot even when other shards are free.</Caption>
    </DiagramFrame>
  );
}

function ReplicationDiagram() {
  return (
    <DiagramFrame label="Replication diagram: primary writes, replica reads, and standby failover">
      <NodeBox x={40} y={40} title="Writers" />
      <Arrow x1={164} y1={66} x2={230} y2={66} label="writes" />
      <NodeBox x={234} y={40} title="Primary" detail="owns writes" tone="ok" />
      <Arrow x1={354} y1={50} x2={430} y2={50} label="async" />
      <Arrow x1={354} y1={82} x2={430} y2={150} label="stream" />
      <NodeBox x={434} y={24} title="Read replica" detail="may lag" tone="load" />
      <NodeBox x={434} y={124} title="Standby" detail="failover target" />
      <NodeBox x={40} y={160} w={160} title="Dashboard reads" detail="from replica" />
      <Arrow x1={204} y1={186} x2={430} y2={70} />
      <Caption x={40} y={250}>Read replicas add read capacity. A standby exists to take over writes. Those are different roles.</Caption>
    </DiagramFrame>
  );
}

function CachingDiagram() {
  const [hit, setHit] = useState(true);
  return (
    <DiagramFrame
      label="Caching diagram: a cache hit versus a miss that reaches the origin"
      controls={<Toggle pressed={hit} onPressedChange={setHit}>{hit ? "Cache hit" : "Cache miss"}</Toggle>}
    >
      <NodeBox x={24} y={114} title="Reader" />
      <Arrow x1={148} y1={140} x2={210} y2={140} />
      <NodeBox x={214} y={114} title="Cache" detail={hit ? "HIT brand-7" : "MISS brand-7"} tone={hit ? "ok" : "load"} />
      {hit ? (
        <Arrow x1={214} y1={170} x2={90} y2={200} label="cached answer" />
      ) : (
        <>
          <Arrow x1={338} y1={140} x2={420} y2={140} label="load" />
          <NodeBox x={424} y={114} title="Origin" detail="guideline store" />
        </>
      )}
      <Caption x={24} y={250}>{hit ? "A hit never touches the origin." : "A miss, or a stampede of misses, spends origin capacity."}</Caption>
    </DiagramFrame>
  );
}

function IsolationDiagram() {
  const [isolated, setIsolated] = useState(true);
  return (
    <DiagramFrame
      label="Isolation diagram: one tenant flooding a shared pool versus per-tenant limits"
      controls={<Toggle pressed={isolated} onPressedChange={setIsolated}>{isolated ? "Per-tenant caps" : "No isolation"}</Toggle>}
    >
      <NodeBox x={24} y={40} title="Tenant A" detail="bulk upload" tone="load" />
      <NodeBox x={24} y={114} title="Tenant B" detail="normal" />
      <NodeBox x={24} y={188} title="Tenant C" detail="normal" />
      <Arrow x1={148} y1={66} x2={230} y2={120} />
      <Arrow x1={148} y1={140} x2={230} y2={140} />
      <Arrow x1={148} y1={214} x2={230} y2={160} />
      <rect x={234} y={70} width={200} height={140} rx="8" fill="var(--panel)" stroke="var(--line-strong)" />
      <Caption x={248} y={92}>Shared workers</Caption>
      {[0, 1, 2, 3, 4, 5].map((slot) => (
        <rect
          key={slot}
          x={250 + (slot % 3) * 56}
          y={110 + Math.floor(slot / 3) * 40}
          width={48}
          height={28}
          rx="4"
          fill={!isolated || slot < 2 ? "var(--load)" : "var(--proposal)"}
          opacity="0.8"
        />
      ))}
      <Caption x={460} y={130}>{isolated ? "A can use 2 slots." : "A occupies every slot."}</Caption>
      <Caption x={460} y={150}>{isolated ? "B and C still run." : "B and C wait."}</Caption>
      <Caption x={24} y={258}>Isolation limits blast radius. It does not create extra workers.</Caption>
    </DiagramFrame>
  );
}

function ObservabilityDiagram() {
  return (
    <DiagramFrame label="Observability diagram: signals along a request path">
      <NodeBox x={20} y={50} w={130} title="Gateway" detail="accept rate" />
      <Arrow x1={154} y1={76} x2={190} y2={76} />
      <NodeBox x={194} y={50} w={130} title="Queue" detail="depth, age" tone="load" />
      <Arrow x1={328} y1={76} x2={364} y2={76} />
      <NodeBox x={368} y={50} w={130} title="Worker" detail="saturation" />
      <Arrow x1={502} y1={76} x2={538} y2={76} />
      <NodeBox x={542} y={50} w={150} title="Database" detail="error origin" />
      <NodeBox x={194} y={160} w={320} h={64} title="Incident question" detail="Which hop added the delay?" />
      <Caption x={20} y={250}>CPU alone would miss the growing queue. Depth, lag, and error origin change the repair.</Caption>
    </DiagramFrame>
  );
}

function DurableExecutionDiagram() {
  const [crashed, setCrashed] = useState(true);
  return (
    <DiagramFrame
      label="Durable execution diagram: checkpoint and resume after a crash"
      controls={<Toggle pressed={crashed} onPressedChange={setCrashed}>{crashed ? "Crash after approval" : "Happy path"}</Toggle>}
    >
      <NodeBox x={16} y={70} w={120} title="Draft" detail="checkpoint 1" tone="ok" />
      <Arrow x1={140} y1={96} x2={176} y2={96} />
      <NodeBox x={180} y={70} w={120} title="Approve" detail="checkpoint 2" tone="ok" />
      <Arrow x1={304} y1={96} x2={340} y2={96} />
      <NodeBox x={344} y={70} w={120} title="Publish" detail={crashed ? "crashed" : "side effect"} tone={crashed ? "fail" : "ok"} />
      <Arrow x1={468} y1={96} x2={504} y2={96} />
      <NodeBox x={508} y={70} w={180} title="Notify" detail={crashed ? "not yet" : "done"} tone={crashed ? "muted" : "ok"} />
      <NodeBox x={180} y={170} w={360} h={60} title={crashed ? "Recovery resumes at publish" : "No recovery needed"} detail={crashed ? "reuse publish key; do not redraft" : "each step checkpointed"} />
      <Caption x={16} y={258}>The checkpoint records completed side effects, not only the last function name.</Caption>
    </DiagramFrame>
  );
}

function ContextManagementDiagram() {
  return (
    <DiagramFrame label="Context management diagram: competing occupants of a token window">
      <rect x={40} y={50} width={640} height={70} rx="8" fill="var(--panel)" stroke="var(--line-strong)" />
      <rect x={48} y={62} width={120} height={46} rx="4" fill="var(--proposal)" opacity="0.35" />
      <rect x={176} y={62} width={150} height={46} rx="4" fill="var(--load)" opacity="0.35" />
      <rect x={334} y={62} width={110} height={46} rx="4" fill="var(--muted)" />
      <rect x={452} y={62} width={90} height={46} rx="4" fill="var(--muted)" />
      <rect x={550} y={62} width={118} height={46} rx="4" fill="var(--fail)" opacity="0.25" />
      <Caption x={70} y={90}>Instructions</Caption>
      <Caption x={210} y={90}>Tool schemas</Caption>
      <Caption x={352} y={90}>Retrieval</Caption>
      <Caption x={468} y={90}>History</Caption>
      <Caption x={568} y={90}>Reserved out</Caption>
      <NodeBox x={40} y={160} w={300} title="Fits" detail="pinned rules + 2 tools + summary" tone="ok" />
      <NodeBox x={380} y={160} w={300} title="Does not fit" detail="all tools + full history" tone="fail" />
      <Caption x={40} y={250}>The window is a hard budget. Output tokens have to remain after everything else is packed.</Caption>
    </DiagramFrame>
  );
}

function SemanticRetrievalDiagram() {
  return (
    <DiagramFrame label="Semantic retrieval diagram: ranking a corpus and filtering by permission">
      <NodeBox x={20} y={40} w={150} title="Corpus" detail="2,000 tools" />
      <Arrow x1={174} y1={66} x2={220} y2={66} label="rank" />
      <NodeBox x={224} y={40} w={150} title="Top matches" detail="draft, publish, preview" />
      <Arrow x1={378} y1={66} x2={424} y2={66} label="permit" />
      <NodeBox x={428} y={40} w={260} title="Allowed subset" detail="draft, preview; publish dropped" tone="ok" />
      <NodeBox x={224} y={160} w={200} title="Miss risk" detail="brand-rules below cutoff" tone="load" />
      <NodeBox x={448} y={160} w={240} title="Window" detail="only the allowed subset" />
      <Caption x={20} y={250}>Retrieval is a guess with a budget. Permission is a separate filter, applied before the model sees a tool.</Caption>
    </DiagramFrame>
  );
}

function ToolAuthorizationDiagram() {
  const [changed, setChanged] = useState(false);
  return (
    <DiagramFrame
      label="Tool authorization diagram: proposal, argument-bound approval, and execution"
      controls={<Toggle pressed={changed} onPressedChange={setChanged}>{changed ? "Arguments changed" : "Arguments match approval"}</Toggle>}
    >
      <NodeBox x={16} y={70} w={130} title="Model" detail="proposes publish" />
      <Arrow x1={150} y1={96} x2={196} y2={96} />
      <NodeBox x={200} y={70} w={160} title="Approval" detail="audience + creative" />
      <Arrow x1={364} y1={96} x2={410} y2={96} />
      <NodeBox x={414} y={70} w={140} title="Gate" detail={changed ? "hash mismatch" : "actor + args"} tone={changed ? "fail" : "ok"} />
      <Arrow x1={558} y1={96} x2={604} y2={96} />
      <NodeBox x={608} y={70} w={96} title={changed ? "Refuse" : "Execute"} tone={changed ? "fail" : "ok"} />
      <Caption x={16} y={180}>{changed ? "A later rewrite of the audience cannot ride on the earlier yes." : "Seeing the publish schema did not authorize the call."}</Caption>
      <Caption x={16} y={250}>Authorization sits after the proposal and before the side effect.</Caption>
    </DiagramFrame>
  );
}

function EvaluationLoopsDiagram() {
  const [disagree, setDisagree] = useState(false);
  return (
    <DiagramFrame
      label="Evaluation loop diagram: deterministic checks, a reviewer, and escalation"
      controls={<Toggle pressed={disagree} onPressedChange={setDisagree}>{disagree ? "Reviewers disagree" : "Checks agree"}</Toggle>}
    >
      <NodeBox x={16} y={70} w={120} title="Generator" detail="draft" />
      <Arrow x1={140} y1={96} x2={176} y2={96} />
      <NodeBox x={180} y={70} w={140} title="Deterministic" detail="fields, bans" tone="ok" />
      <Arrow x1={324} y1={96} x2={360} y2={96} />
      <NodeBox x={364} y={70} w={130} title="Judge" detail={disagree ? "fails tone" : "passes"} tone={disagree ? "load" : "ok"} />
      <Arrow x1={498} y1={96} x2={534} y2={96} />
      <NodeBox x={538} y={70} w={160} title={disagree ? "Escalate" : "Accept draft"} detail={disagree ? "human review" : "still not publish"} tone={disagree ? "load" : "ok"} />
      <Caption x={16} y={180}>Quality review is not authorization. Publish still needs its own gate.</Caption>
      <Caption x={16} y={250}>Generators and judges both miss failures. Disagreement is a reason to escalate, not to guess.</Caption>
    </DiagramFrame>
  );
}

function ReactRenderingDiagram() {
  const [batched, setBatched] = useState(true);
  return (
    <DiagramFrame
      label="React rendering diagram: previous and next component trees"
      controls={<Toggle pressed={batched} onPressedChange={setBatched}>{batched ? "Batched commit" : "Commit every event"}</Toggle>}
    >
      <Caption x={40} y={40}>Previous tree</Caption>
      <NodeBox x={40} y={52} w={90} h={36} title="List" />
      <NodeBox x={20} y={110} w={70} h={36} title="Row A" detail="12%" />
      <NodeBox x={100} y={110} w={70} h={36} title="Row B" detail="40%" />
      <Caption x={250} y={40}>Next tree</Caption>
      <NodeBox x={250} y={52} w={90} h={36} title="List" />
      <NodeBox x={230} y={110} w={70} h={36} title="Row A" detail="18%" tone="ok" />
      <NodeBox x={310} y={110} w={70} h={36} title="Row B" detail="40%" tone="muted" />
      <Arrow x1={180} y1={90} x2={230} y2={90} label="reconcile" />
      <NodeBox x={430} y={70} w={250} h={80} title={batched ? "One commit" : "Many commits"} detail={batched ? "events coalesced this frame" : "main thread stays busy"} tone={batched ? "ok" : "load"} />
      <Caption x={40} y={200}>Only Row A changed. Reconciliation still walks the tree; committing fewer nodes keeps input free.</Caption>
      <Caption x={40} y={250}>An event is not a render, and a render is not a DOM mutation.</Caption>
    </DiagramFrame>
  );
}

function StateSubscriptionsDiagram() {
  const [fine, setFine] = useState(true);
  return (
    <DiagramFrame
      label="Fine-grained subscriptions diagram: only relevant rows wake"
      controls={<Toggle pressed={fine} onPressedChange={setFine}>{fine ? "Select row slice" : "Subscribe to whole store"}</Toggle>}
    >
      <NodeBox x={24} y={40} w={200} title="Store update" detail="agent-42 cpu = 81%" tone="load" />
      {[0, 1, 2, 3, 4].map((row) => (
        <NodeBox
          key={row}
          x={280}
          y={24 + row * 44}
          w={180}
          h={36}
          title={`Row ${row === 2 ? "42" : row + 40}`}
          detail={!fine || row === 2 ? "woke" : "skipped"}
          tone={!fine || row === 2 ? "load" : "muted"}
        />
      ))}
      <Caption x={24} y={250}>{fine ? "Only the row whose slice changed re-renders." : "Every subscriber to the whole store wakes, including unchanged rows."}</Caption>
    </DiagramFrame>
  );
}

function StreamingDiagram() {
  const [coalesce, setCoalesce] = useState(true);
  return (
    <DiagramFrame
      label="Streaming diagram: events buffered and coalesced before a UI commit"
      controls={<Toggle pressed={coalesce} onPressedChange={setCoalesce}>{coalesce ? "Coalesce latest" : "Commit every event"}</Toggle>}
    >
      <NodeBox x={20} y={50} w={140} title="Event stream" detail="500 / s" tone="load" />
      <Arrow x1={164} y1={76} x2={210} y2={76} />
      <NodeBox x={214} y={50} w={160} title="Buffer" detail={coalesce ? "latest per agent" : "unbounded flood"} tone={coalesce ? "ok" : "fail"} />
      <Arrow x1={378} y1={76} x2={424} y2={76} label={coalesce ? "flush 10/s" : "500/s"} />
      <NodeBox x={428} y={50} w={250} title="UI state" detail={coalesce ? "readable commits" : "main thread blocked"} tone={coalesce ? "ok" : "fail"} />
      <Caption x={20} y={170}>{coalesce ? "Ten progress ticks can become one 70% update." : "Every event becomes a state write and a render."}</Caption>
      <Caption x={20} y={250}>An audit log must keep every event. A live monitor usually should not commit every event.</Caption>
    </DiagramFrame>
  );
}

function BrowserPerformanceDiagram() {
  const [virtual, setVirtual] = useState(true);
  return (
    <DiagramFrame
      label="Virtualization diagram: a large dataset with only viewport-adjacent rows mounted"
      controls={<Toggle pressed={virtual} onPressedChange={setVirtual}>{virtual ? "Virtualized window" : "Mount every row"}</Toggle>}
    >
      <rect x={40} y={28} width={280} height={214} rx="8" fill="var(--panel)" stroke="var(--line-strong)" />
      <Caption x={52} y={46}>Dataset: 10,000 rows</Caption>
      {Array.from({ length: 12 }, (_, index) => {
        const mounted = !virtual || (index >= 4 && index <= 8);
        return (
          <rect
            key={index}
            x={56}
            y={54 + index * 14}
            width={248}
            height={11}
            rx="2"
            fill={mounted ? "var(--proposal)" : "var(--muted)"}
            opacity={mounted ? 0.75 : 0.3}
          />
        );
      })}
      <rect x={48} y={106} width={264} height={74} rx="4" fill="none" stroke="var(--foreground)" strokeDasharray="4 3" />
      <Caption x={52} y={232}>Dashed box = viewport; dim rows are not mounted</Caption>
      <NodeBox x={380} y={70} w={300} title={virtual ? "Mounted: viewport + overscan" : "Mounted: all 10,000"} detail={virtual ? "layout stays cheap" : "every update pays for every row"} tone={virtual ? "ok" : "load"} />
      <NodeBox x={380} y={150} w={300} title="Worker" detail="filter off the main thread" />
      <Caption x={40} y={258}>Unmounted rows still need a focus and accessibility story.</Caption>
    </DiagramFrame>
  );
}

const DIAGRAMS: Record<ConceptVisualId, () => ReactNode> = {
  backpressure: BackpressureDiagram,
  idempotency: IdempotencyDiagram,
  consistency: ConsistencyDiagram,
  availability: AvailabilityDiagram,
  sharding: ShardingDiagram,
  replication: ReplicationDiagram,
  caching: CachingDiagram,
  isolation: IsolationDiagram,
  observability: ObservabilityDiagram,
  "durable-execution": DurableExecutionDiagram,
  "context-management": ContextManagementDiagram,
  "semantic-retrieval": SemanticRetrievalDiagram,
  "tool-authorization": ToolAuthorizationDiagram,
  "evaluation-loops": EvaluationLoopsDiagram,
  "react-rendering": ReactRenderingDiagram,
  "state-subscriptions": StateSubscriptionsDiagram,
  streaming: StreamingDiagram,
  "browser-performance": BrowserPerformanceDiagram,
};

export function ConceptDiagram({ id }: { id: string }) {
  const Diagram = DIAGRAMS[id as ConceptVisualId];
  if (!Diagram) {
    return <p className="text-sm text-fail">No diagram is registered for this concept.</p>;
  }
  return <Diagram />;
}
