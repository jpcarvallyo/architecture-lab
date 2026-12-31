export type ConceptTrack = "distributed" | "agentic" | "frontend";

export interface ConceptTradeoffs {
  benefits: string[];
  limitations: string[];
  failureModes: string[];
  alternatives: string[];
}

export interface Concept {
  id: string;
  title: string;
  track: ConceptTrack;
  summary: string;
  constraint: string;
  pattern: string;
  tradeoff: string;
  explanation: string[];
  analogy: string;
  visualCaption: string;
  whenToUse: string[];
  tradeoffs: ConceptTradeoffs;
  example: string;
  interviewTakeaway: string[];
  related: string[];
}

export const CONCEPTS: Concept[] = [
  {
    id: "backpressure",
    title: "Backpressure",
    track: "distributed",
    summary: "Keep producers from outrunning consumers by bounding buffers and refusing or delaying excess work.",
    constraint: "Consumers have finite completion rates.",
    pattern: "Bound queues, shed load, and slow producers when delay rises.",
    tradeoff: "Shedding protects the core and disappoints the requests you refuse.",
    explanation: [
      "A consumer can finish only as much work per second as its capacity allows. When arrivals stay above that rate, the extra work has to wait somewhere or be refused. That mismatch is the whole problem backpressure is meant to contain.",
      "A queue can absorb a short burst. An unbounded queue cannot absorb a sustained overload: memory grows, wait time grows with the queue, and client retries raise the arrival rate further. Latency then follows the queue, not the useful work.",
      "Backpressure is the set of limits and signals that keep producers from outrunning consumers. Bound the buffer, shed or delay new work when delay crosses the latency budget, and scale consumers only after you know the bottleneck is capacity rather than a stuck dependency. A queue with too few workers does not create capacity. It only hides saturation until the latency budget is gone.",
      "Rule of thumb: if arrival rate stays above completion rate, something must slow down or be refused. That is not a guarantee that a particular queue product will save you. The bound, the shed policy, and the retry budget still have to be designed.",
    ],
    analogy:
      "A kitchen has four burners. If tickets print faster than cooks can plate, the ticket rail fills, then the pass fills, then food dies under the heat lamp. A good expediter stops seating new tables and tells the host the wait. Printing more tickets does not make dinner faster, and hiring another cook only helps after the rail is no longer the thing that is on fire.",
    visualCaption:
      "Arrivals above capacity fill a bounded queue. Overflow is delayed or refused instead of growing without limit.",
    whenToUse: [
      "Use it when producers can emit work faster than downstream stages can finish it, especially at peak or after a dependency slows down.",
      "Use it on asynchronous pipelines, upload admission, and fan-in points where retries would otherwise multiply load.",
      "A short synchronous read path with a tight latency budget often needs a timeout and a capacity plan more than a durable queue.",
    ],
    tradeoffs: {
      benefits: [
        "Protects memory, latency, and downstream dependencies during overload.",
        "Makes saturation visible instead of letting an unbounded buffer hide it.",
      ],
      limitations: [
        "Refused requests disappoint callers even when the core stays healthy.",
        "A bound that is too small rejects useful bursts; a bound that is too large recreates hidden overload.",
      ],
      failureModes: [
        "Retries without jitter or a budget turn one slowdown into a retry storm.",
        "Scaling consumers after the queue is already past the latency budget arrives too late.",
      ],
      alternatives: [
        "Increase consumer capacity when the bottleneck is truly CPU or I/O, not a stuck call.",
        "Load-shed at the edge with a clear error, or degrade to a cheaper response.",
      ],
    },
    example:
      "A document pipeline accepts uploads through a gateway, writes jobs to a durable queue, and runs a fixed worker pool. At peak, uploads arrive at 400 jobs per second while workers finish 120. Without a bound, queue depth and p95 climb together. With admission control, the gateway accepts work only while estimated wait stays inside the SLA, returns a retryable refusal for the rest, and scales workers from observed delay rather than from queue length alone.",
    interviewTakeaway: [
      "Start from the completion rate, then name where excess work waits, what happens when that wait exceeds the budget, and how the producer learns to slow down.",
      "Say explicitly that a queue is a buffer, not extra capacity. Then separate burst absorption, sustained overload, and retry amplification. Those are different failure stories.",
    ],
    related: ["isolation", "caching", "observability", "streaming"],
  },
  {
    id: "idempotency",
    title: "Idempotency",
    track: "distributed",
    summary: "Make a retried operation produce one business outcome, even when the caller cannot tell whether the first attempt succeeded.",
    constraint: "Retries and crashes make 'did it happen?' ambiguous.",
    pattern: "Record a key before or with the side effect and ignore duplicates.",
    tradeoff: "Keys need retention, storage, and a definition of sameness.",
    explanation: [
      "A timeout, a crash, or a client retry leaves a hard question: did the first attempt already succeed? If a retry repeats a side effect, a card can be charged twice or a campaign can be published twice.",
      "At-least-once delivery is common. Exactly-once user-visible effects are a property you design, not a default of the network. The network can drop the response after the server already committed the work.",
      "Idempotency means doing the same operation again has the same outcome as doing it once. The usual pattern is a stable operation key, stored with or before the side effect, so a duplicate is recognized and ignored. A new random key on every retry is not idempotent.",
      "A crash before the side effect can often be retried. A crash after the external call returns cannot be retried blindly. Reconciliation uses a durable receipt when the caller cannot tell success from silence. The key has to cover the fields that change the effect, such as amount and destination, and the store has to survive the retry window.",
    ],
    analogy:
      "A hotel desk issues a key card for room 412. If the guest taps the elevator twice, the second tap does not book a second room. The card is the identity of the stay, not of the tap. If the desk opened a new reservation every time someone asked whether the booking went through, the hotel would fill with duplicate stays.",
    visualCaption:
      "A retry with the same operation key is recognized and ignored. A retry with a new key repeats the side effect.",
    whenToUse: [
      "Use it whenever a caller, queue, or worker may retry a write, payment, publish, or other side effect.",
      "Use it at the boundary where an external system cannot tell you whether the first call landed.",
      "A pure read with no side effect can often be retried without an idempotency store.",
    ],
    tradeoffs: {
      benefits: [
        "Turns ambiguous retries into a single business outcome.",
        "Lets workers crash and resume without double-charging or double-publishing.",
      ],
      limitations: [
        "You must define sameness: which fields make two calls the same operation.",
        "Keys consume storage and need a retention window at least as long as retries can arrive.",
      ],
      failureModes: [
        "Generating a new key on each retry defeats the check.",
        "Recording the key after the side effect leaves a crash window that can still duplicate.",
      ],
      alternatives: [
        "Make the side effect naturally idempotent, such as setting a status to a terminal value.",
        "Reconcile from an external receipt when the provider is the source of truth.",
      ],
    },
    example:
      "A campaign worker calls an email provider, then crashes before it writes 'published'. The queue redelivers the job. If the worker publishes again, the audience receives two campaigns. If the worker first stores operation key campaign-1842-publish and the provider or the local receipt already has that key, the retry returns the original outcome and does not send again.",
    interviewTakeaway: [
      "Separate delivery guarantees from business outcomes. At-least-once delivery plus an idempotent handler is a common, honest design. Exactly-once is not something the queue grants by itself.",
      "Name the key, where it is stored, how long it lives, and what happens if the process dies between the external call and the local write.",
    ],
    related: ["durable-execution", "tool-authorization", "consistency"],
  },
  {
    id: "consistency",
    title: "Consistency",
    track: "distributed",
    summary: "Decide which reads must see the latest write once data exists in more than one copy.",
    constraint: "Copies of data do not update at the same instant.",
    pattern: "Choose where a read must see the latest write.",
    tradeoff: "Stronger reads usually cost latency or availability.",
    explanation: [
      "Once data is copied, those copies do not change at the same instant. A write can land on a primary while a replica still shows the old value. Consistency is the promise a read makes about which writes it is allowed to miss.",
      "It is not a yes-or-no property of 'the database.' Two screens in the same product can need different promises. A payment confirmation may need to read its own write. A public activity feed may tolerate a few seconds of lag.",
      "Stronger promises usually wait for the latest copy or talk to a single leader. Weaker promises are faster and keep working when a replica is behind, but a user can see stale status. If every read waits until every copy is current, latency and availability both suffer when one copy is slow.",
      "Rule of thumb: name the read, the writer, and the stale value a user could observe. Do not claim a store is 'consistent' without saying consistent with what, and after which write.",
    ],
    analogy:
      "You send 'I'm outside' in a group chat. Your phone shows it immediately. A friend on the subway may still see the previous message for a few seconds. If the app waits until every phone has the message before showing it to you, sending feels slow. If it never waits, someone can reply to a message they have not seen yet.",
    visualCaption:
      "A write lands on the primary first. Replica reads can lag until the copy catches up.",
    whenToUse: [
      "Use an explicit consistency choice whenever reads can be served from a copy that is not the writer.",
      "Use a stronger read for balances, permissions, and 'did my action succeed?' screens.",
      "A derived dashboard or search index can often lag if the product says so and the lag is bounded.",
    ],
    tradeoffs: {
      benefits: [
        "Lets you spend latency only on the reads that need the latest write.",
        "Makes stale-read bugs a named design choice instead of a surprise.",
      ],
      limitations: [
        "Stronger reads often pin traffic to a leader or wait for replication.",
        "Weaker reads require the product to tolerate a visible stale value.",
      ],
      failureModes: [
        "A user updates a profile, then immediately reads a replica and thinks the save failed.",
        "A failover to a lagging copy can lose acknowledged writes if the consistency story was never defined.",
      ],
      alternatives: [
        "Read-your-writes by routing that user's next reads to the primary for a short window.",
        "Version tokens or session stickiness so a client can refuse a replica that is behind.",
      ],
    },
    example:
      "After a document worker marks a job complete, the uploader refreshes the status page. If that page reads a replica that is two seconds behind, the job still looks running. The design can send the owner's status reads to the primary, while an operations dashboard reads replicas and accepts lag. Those are two different consistency promises on the same data.",
    interviewTakeaway: [
      "Ask which screen must see the latest write. Then say whether that read goes to the leader, waits for a replica, or can be stale.",
      "Distinguish a guarantee, such as linearizable reads from a single leader, from a rule of thumb, such as 'replicas are usually only a little behind.' Lag is not bounded unless you measure and enforce it.",
    ],
    related: ["replication", "caching", "availability"],
  },
  {
    id: "availability",
    title: "Availability",
    track: "distributed",
    summary: "Keep the system useful when machines, zones, or dependencies fail, and bound how long failover takes.",
    constraint: "Machines, zones, and dependencies fail.",
    pattern: "Remove single points of failure and bound failover time.",
    tradeoff: "Redundancy adds cost and split-brain risk.",
    explanation: [
      "Machines, disks, zones, and the services you depend on fail. Availability is the fraction of time the system still answers correctly enough to be useful. A single instance, a single zone, or a dependency with no timeout is a single point of failure.",
      "You raise availability by adding redundant instances, spreading them across failure domains, keeping a standby, and bounding how long a call may wait. Failover itself takes time: health checks, promotion, and load-balancer updates. Users experience that window as errors or stalls.",
      "Two copies that both believe they are in charge can corrupt data, so redundancy needs a clear owner for writes. Extra copies that share the same power, network, or deploy pipeline do not buy as much as they appear to.",
      "Availability is not the same as durability, and it is not the same as consistency. A system can be up and still return a stale or conflicting answer. Say which of those promises you are protecting.",
    ],
    analogy:
      "A grocery store with one cashier is closed whenever that cashier is on break. Two cashiers keep the line moving if one register jams. If both cashiers can also void the same sale without talking to each other, the drawer will not match. Extra registers help only when someone is clearly in charge of the till.",
    visualCaption:
      "One failed instance should not take the service down. Traffic moves to a healthy copy after failover.",
    whenToUse: [
      "Use redundancy when a single failed process, disk, or zone would make the product unusable.",
      "Use timeouts, bulkheads, and fallbacks when a dependency can hang rather than crash.",
      "A brief internal tool with a published maintenance window may not need multi-zone failover.",
    ],
    tradeoffs: {
      benefits: [
        "Removes single points of failure for the paths users actually need.",
        "Gives operators a bounded recovery story instead of an open-ended outage.",
      ],
      limitations: [
        "Redundant capacity costs money even while it is idle.",
        "Failover is not instant, and poorly coordinated failover can be worse than a short outage.",
      ],
      failureModes: [
        "Split brain: two primaries accept writes and later cannot merge them.",
        "A health check that is too aggressive flaps traffic; one that is too slow extends the outage.",
      ],
      alternatives: [
        "Degrade to a read-only or cached mode instead of full write availability.",
        "Queue writes during a dependency outage if the product can accept delayed completion.",
      ],
    },
    example:
      "A status API runs two instances behind a load balancer in two zones, with a primary database and a standby. When one API instance dies, the balancer stops sending it traffic after the health-check window. When the primary database dies, writes pause until the standby is promoted and confirmed to have the latest log. The design names both windows instead of saying 'it is highly available.'",
    interviewTakeaway: [
      "Name what fails, how traffic moves, and how long users wait during that move. Then say who owns writes after failover.",
      "Do not treat replica count as availability. Copies in one zone, or a standby that is hours behind, do not meet a tight recovery objective.",
    ],
    related: ["replication", "isolation", "observability"],
  },
  {
    id: "sharding",
    title: "Sharding",
    track: "distributed",
    summary: "Split data by a key so no single node has to hold or serve every record.",
    constraint: "One node cannot hold or serve all keys.",
    pattern: "Partition by a key that spreads load.",
    tradeoff: "Hot keys and cross-shard queries get harder.",
    explanation: [
      "One machine has a ceiling on disk, memory, and requests. Sharding splits data by a key so each node owns a subset. After the split, a request must know which shard holds the key, and the cluster must be able to add or move shards without rewriting every client.",
      "A good shard key spreads both storage and traffic. A bad key piles most requests onto one shard, which is a hot key, or forces every query to visit every shard. Range shards make scans easy and hotspots common. Hash shards spread load and make range queries expensive.",
      "Cross-shard transactions and joins are possible, but they cost coordination. Prefer a key that keeps the common request on one shard. Plan how a celebrity key, a tenant that grows, or a time-based range will behave before the cluster is full.",
      "'We'll shard later' is not a plan unless the current lookup keys still work after the split. Adding shards does not fix a query that must scan every partition.",
    ],
    analogy:
      "A library that outgrew one room splits books by the first letter of the author's last name. Most days the rooms stay balanced. If a famous author publishes a bestseller, the M room has a line out the door while Q is empty. Asking for every book published this year now means walking every room.",
    visualCaption:
      "Keys are partitioned across shards. A hot key overloads one shard even when the others are idle.",
    whenToUse: [
      "Use sharding when one node can no longer hold the data or serve the request rate, and vertical growth is no longer honest.",
      "Use it when a tenant, user, or document id can route a request to one owner.",
      "A dataset that still fits on one primary with replicas may not need the operational cost of shards.",
    ],
    tradeoffs: {
      benefits: [
        "Raises storage and throughput ceilings by adding nodes.",
        "Keeps a well-keyed request on one owner, which preserves simple local queries.",
      ],
      limitations: [
        "Cross-shard queries, unique constraints, and transactions get harder.",
        "Resharding live data is an operational project, not a config flag.",
      ],
      failureModes: [
        "A hot key saturates one shard while the others look idle.",
        "A client that hashes incorrectly, or a stale shard map, sends traffic to the wrong owner.",
      ],
      alternatives: [
        "Read replicas or caching when the limit is read capacity rather than data size.",
        "Archive cold data so the hot set fits without a split.",
      ],
    },
    example:
      "A multi-tenant document store keys shards by tenant id. Most uploads and status reads stay on one shard. A reporting job that asks for 'all documents processed today' must scatter to every shard and merge. When one enterprise tenant becomes half the traffic, hashing only by tenant id creates a hot shard, so the design may further split that tenant by document id.",
    interviewTakeaway: [
      "Name the shard key, the request that stays local, the request that fans out, and the hot-key story.",
      "Say how the shard map is discovered and what happens when a shard is added. Capacity numbers without a key are not a sharding design.",
    ],
    related: ["replication", "caching", "consistency"],
  },
  {
    id: "replication",
    title: "Replication",
    track: "distributed",
    summary: "Keep extra copies of data for read capacity or failover, and do not confuse those two jobs.",
    constraint: "A single copy is both a capacity and durability limit.",
    pattern: "Use replicas for reads and standbys for failover. They are not the same role.",
    tradeoff: "Lag and promotion windows create stale reads or brief write outages.",
    explanation: [
      "A single copy of data is both a durability risk and a capacity limit. Replication keeps extra copies. Those copies can serve different jobs, and mixing the jobs up is a common interview mistake.",
      "Read replicas can serve queries that tolerate lag, which adds read capacity. A standby exists so another node can take over writes if the primary dies. A lagging read replica is a poor failover target if it is missing the latest writes, and a standby that never serves reads does not add read capacity.",
      "Replication can be synchronous or asynchronous. Synchronous copies reduce data loss and add write latency. Asynchronous copies keep writes fast and create a lag window. Promotion has a window where writes may pause.",
      "Say which copies take writes, which copies take reads, and what a reader may miss while replication is behind. Replica count alone does not answer those questions.",
    ],
    analogy:
      "An accountant keeps the official ledger and makes photocopies for clerks who only need to look up balances. If the office is busy, a clerk can grab a photocopy and keep working, but yesterday's photocopy is not the book you write new entries into. Promoting a photocopy to the ledger requires checking that it has every entry first.",
    visualCaption:
      "The primary accepts writes. Read replicas can lag. A standby is promoted only after it has the latest log.",
    whenToUse: [
      "Use read replicas when read traffic exceeds what the writer should serve and some lag is acceptable.",
      "Use a standby when losing the primary must not lose the ability to accept writes for long.",
      "A tiny dataset with modest traffic may only need backups, not live replicas.",
    ],
    tradeoffs: {
      benefits: [
        "Improves durability and can add read capacity.",
        "Gives failover a prepared target instead of a cold restore.",
      ],
      limitations: [
        "Asynchronous copies can serve stale reads.",
        "Promotion is a coordinated event, not an automatic instant switch.",
      ],
      failureModes: [
        "Promoting a lagging replica drops acknowledged writes.",
        "Sending write traffic to a replica that is not the owner creates conflicts.",
      ],
      alternatives: [
        "Backups for disaster recovery when the recovery time objective is hours, not seconds.",
        "Sharding when the limit is data size or write throughput rather than read fan-out.",
      ],
    },
    example:
      "Document metadata is written to a primary PostgreSQL node. Status dashboards read from two replicas and can lag by a second. A dedicated standby streams the write-ahead log and does not serve dashboard queries. If the primary fails, the standby is promoted only after it has applied the latest received log, and writers retry during that window. The replicas are not treated as automatic failover targets.",
    interviewTakeaway: [
      "Separate three roles: primary writes, replica reads, and standby failover. Then state the lag and the promotion window.",
      "A replica is not a backup. Backups recover from bad writes and operator error; replicas often copy the mistake immediately.",
    ],
    related: ["consistency", "availability", "sharding"],
  },
  {
    id: "caching",
    title: "Caching",
    track: "distributed",
    summary: "Serve repeated reads from a nearer store, and define how cached answers expire or change.",
    constraint: "Repeated reads consume scarce downstream capacity.",
    pattern: "Serve repeats from a nearer store and define invalidation.",
    tradeoff: "Stale data, stampedes, and cache failure change the failure mode.",
    explanation: [
      "Repeated reads of the same data waste downstream capacity and add latency. A cache stores recent answers closer to the reader so the origin does less work. Adding a cache is not the design. The design is what is cached, how long it may be stale, how a write invalidates or updates the copy, and what happens when the cache is empty or down.",
      "A cache hit returns the stored answer. A miss loads the origin and usually fills the cache. A cache stampede happens when many misses hit the origin at once after an expiry or a restart. If the origin was sized assuming cache hits, a cache outage can overload the origin.",
      "Serving stale data may be better than failing, but only if the product can tolerate that staleness. Write-through, write-behind, and TTL expiry are different promises. Name the one you mean.",
      "Rule of thumb: cache popular, expensive, relatively stable reads. That is not a guarantee that every read path should have Redis in front of it. Unique or write-heavy keys often gain little.",
    ],
    analogy:
      "A barista who writes the day's specials on a chalkboard does not walk to the stockroom for every order. When the recipe changes, someone must erase the board. If the board falls down at the morning rush, every barista suddenly runs to the stockroom and the line stops.",
    visualCaption:
      "A hit returns from the cache. A miss or a stampede sends the load through to the origin.",
    whenToUse: [
      "Use a cache when the same expensive read repeats and the product can tolerate a defined staleness window.",
      "Use it to protect an origin that cannot take the full read rate.",
      "Skip it when every request is unique, or when a stale answer is worse than a slower fresh one.",
    ],
    tradeoffs: {
      benefits: [
        "Cuts latency and origin load for repeated reads.",
        "Can keep a product partially available if stale answers are acceptable during an origin blip.",
      ],
      limitations: [
        "Invalidation is easy to get wrong, and stale answers can look like data loss to users.",
        "The cache becomes a new dependency with its own failure mode.",
      ],
      failureModes: [
        "A stampede after mass expiry overloads the origin.",
        "A cache outage sends 100 percent of traffic to an origin sized for the hit rate.",
      ],
      alternatives: [
        "Materialized views or precomputed read models for known expensive queries.",
        "Scale the origin or add read replicas when the data must stay fresh.",
      ],
    },
    example:
      "A brand-guideline service is read on every campaign generation and changes a few times a day. Workers cache the guideline document by brand id with a short TTL and invalidate on publish. If the cache cluster restarts, a single-flight lock lets one worker reload each brand while the others wait, so the origin does not receive a thousand identical misses.",
    interviewTakeaway: [
      "Name the cache key, the TTL or invalidation path, the miss path, and the origin capacity if the cache disappears.",
      "Say whether a stale hit is allowed. 'We added a cache' is not a consistency or availability story until those choices are explicit.",
    ],
    related: ["consistency", "sharding", "observability"],
  },
  {
    id: "isolation",
    title: "Isolation",
    track: "distributed",
    summary: "Keep one tenant, job type, or noisy neighbor from monopolizing shared workers and budgets.",
    constraint: "Shared workers and budgets can be monopolized.",
    pattern: "Fair scheduling and per-tenant limits.",
    tradeoff: "Strict isolation can leave capacity idle.",
    explanation: [
      "Shared workers, connection pools, and rate budgets can be monopolized by one tenant, one job type, or one noisy neighbor. When that happens, everyone else waits even though the cluster still has unused machines on paper.",
      "Isolation is the set of limits that keep one flood from starving the rest. Fair scheduling, per-tenant queues, and separate pools give each tenant a share or a hard cap. The shared resource might be CPU, database connections, model tokens, or outbound publish rate.",
      "Strict isolation can leave capacity idle when one tenant is quiet and another is busy. Soft isolation with borrowing uses idle capacity and risks a slow reclaim when the quiet tenant returns. The reclaim delay is part of the design.",
      "Isolation is a fairness and blast-radius tool. It does not create capacity. If the whole pool is too small, every tenant still fails, only more equally.",
    ],
    analogy:
      "A hospital does not put every patient in one open ward with one crash cart. Rooms and staff assignments keep one emergency from consuming every nurse. Empty rooms look wasteful until two emergencies arrive at once.",
    visualCaption:
      "Without isolation, one tenant can fill the shared pool. Per-tenant limits keep a share free for everyone else.",
    whenToUse: [
      "Use isolation in multi-tenant systems, shared worker fleets, and any pool a single caller can fill.",
      "Use it when one customer's retry storm or bulk job must not exhaust connections for everyone else.",
      "A single-tenant internal tool with one workload class may not need tenant quotas.",
    ],
    tradeoffs: {
      benefits: [
        "Limits blast radius and protects quiet tenants.",
        "Makes overload a local problem instead of a platform-wide outage.",
      ],
      limitations: [
        "Hard partitions can leave expensive capacity unused.",
        "Quotas need identity, accounting, and a story for burst credits.",
      ],
      failureModes: [
        "A global pool with no tenant limit lets one upload flood starve other customers.",
        "Borrowing without a reclaim path lets a noisy tenant keep capacity after others return.",
      ],
      alternatives: [
        "Separate deployments for the largest tenants when fairness inside one pool is not enough.",
        "Priority queues when the split is by job class rather than by tenant.",
      ],
    },
    example:
      "A document platform runs one worker fleet for every customer. Without isolation, a single tenant can enqueue a million pages and occupy every worker. With per-tenant concurrency caps and fair dequeue, that tenant's extra work waits in its own queue while other tenants continue to drain. Idle slots can be borrowed, then returned when a quiet tenant starts sending again.",
    interviewTakeaway: [
      "Ask who can consume the shared resource and what happens to everyone else when they do.",
      "Name the isolated resource, the identity it is keyed by, and whether unused share can be borrowed. Fairness without accounting is only a hope.",
    ],
    related: ["backpressure", "availability", "observability"],
  },
  {
    id: "observability",
    title: "Observability",
    track: "distributed",
    summary: "Make latency, saturation, and error origin visible enough to repair the system from the outside.",
    constraint: "You cannot repair what you cannot see.",
    pattern: "Measure queue depth, saturation, and error origin.",
    tradeoff: "Telemetry itself consumes capacity.",
    explanation: [
      "You cannot repair a system you cannot see. Observability is the ability to ask why a request was slow or wrong from the outside. Metrics show rates and saturation, traces show where time went, and logs show the decision a component made.",
      "A dashboard that only shows CPU can miss a growing queue. Useful signals for this kind of system are queue depth, consumer lag, error origin, and which dependency failed. High-cardinality labels, such as user id on every metric, can make the telemetry system the new bottleneck.",
      "Sample, bound labels, and keep the signals that change a decision. Telemetry itself costs CPU, storage, and bandwidth. Collecting everything is not the same as being able to answer the next incident question.",
      "Observability does not replace a design. It tells you whether the design is holding. If you cannot name the measurement, you cannot claim the system is under control.",
    ],
    analogy:
      "A driver does not wait for the engine to seize before looking at the fuel gauge, temperature, and warning lights. A mechanic still needs those readings after a breakdown to know whether the problem was fuel, cooling, or ignition. Extra sensors add weight, but flying blind costs more.",
    visualCaption:
      "A request path is only repairable if queue depth, latency, and error origin are visible at each hop.",
    whenToUse: [
      "Use explicit signals on every path whose failure would otherwise be inferred from user tickets.",
      "Use traces when a request crosses several services and the slow hop is not obvious.",
      "A throwaway script can log locally; a production pipeline needs saturation and error-origin metrics.",
    ],
    tradeoffs: {
      benefits: [
        "Turns incidents into evidence: which hop, which tenant, which dependency.",
        "Lets you scale or shed from observed delay rather than from guesswork.",
      ],
      limitations: [
        "Telemetry consumes capacity and can itself fail or lag.",
        "A metric without an owner or an alert threshold is decoration.",
      ],
      failureModes: [
        "Dashboards that show only host CPU miss queue growth and dependency timeouts.",
        "Unbounded label cardinality makes the metrics store the outage.",
      ],
      alternatives: [
        "Structured logs with request ids when traces are not yet justified.",
        "Synthetic checks for user journeys that internal metrics do not cover.",
      ],
    },
    example:
      "In a document pipeline, the useful picture is gateway accept rate, queue depth, oldest-job age, worker saturation, and database error origin. When p95 rises, oldest-job age distinguishes a short burst from a stuck consumer. A trace that stops at the worker, with a timeout on the status write, shows whether the delay is processing or persistence.",
    interviewTakeaway: [
      "Say how you would know the design is failing before users file tickets. Name the signal, where it is emitted, and the decision it drives.",
      "Separate a rule of thumb, such as 'watch queue depth,' from a guarantee. A metric is useful only if it is collected, retained, and tied to an action.",
    ],
    related: ["backpressure", "availability", "browser-performance"],
  },
  {
    id: "durable-execution",
    title: "Durable execution",
    track: "agentic",
    summary: "Checkpoint long workflows so a crash resumes from the last completed step instead of guessing.",
    constraint: "Long workflows outlive a single process.",
    pattern: "Checkpoint state and resume after failure.",
    tradeoff: "Checkpoints add writes and recovery complexity.",
    explanation: [
      "Some workflows last longer than a process: generate a campaign, wait for approval, publish, then notify. If the worker dies, in-memory progress dies with it. Restarting from scratch can repeat side effects. Guessing can skip a step that never finished.",
      "Durable execution checkpoints state so a new worker can resume from the last completed step. The checkpoint has to record which steps already had external effects, not only which function was running. Recovery then continues, reconciles, or waits for a human, depending on the step.",
      "Waiting is part of the workflow. An approval that lasts hours cannot live only in a process heap. The durable record is what lets another worker pick the job up later.",
      "Checkpoints add writes and make the workflow engine part of the reliability story. A checkpoint that is not itself durable, or that omits the operation key of a side effect, only moves the ambiguity.",
    ],
    analogy:
      "A long flight itinerary is not stored only in the traveler's head. The ticket, hotel confirmation, and boarding pass are checkpoints. If the traveler falls asleep and misses an announcement, the next agent can resume from the last stamped document instead of rebooking the entire trip from scratch.",
    visualCaption:
      "A crash between steps resumes from the last checkpoint instead of replaying completed side effects.",
    whenToUse: [
      "Use durable execution when a workflow has multiple steps, waits, or external side effects that outlive one process.",
      "Use it for agent runs that call tools, pause for approval, and continue later.",
      "A single pure function that can be retried from the start may not need a workflow log.",
    ],
    tradeoffs: {
      benefits: [
        "Survives process death without restarting completed side effects.",
        "Makes long waits and human approvals part of the same recoverable state machine.",
      ],
      limitations: [
        "Every checkpoint is a write, and recovery logic is more complex than a straight script.",
        "The workflow store becomes a critical dependency.",
      ],
      failureModes: [
        "Checkpointing after a side effect, without recording the effect, still duplicates on replay.",
        "Resuming from the wrong step can skip a required approval or repeat a publish.",
      ],
      alternatives: [
        "An outbox plus an idempotent consumer for a short pipeline with one side effect.",
        "A human-operated runbook when the workflow is rare and the cost of an engine is not justified.",
      ],
    },
    example:
      "Campaign generation drafts copy, retrieves brand rules, waits for approval, then publishes. The worker checkpoints after the draft is stored and after approval is recorded. If it crashes during publish, recovery sees that approval already happened, reuses the publish operation key, and reconciles with the provider instead of drafting a second campaign.",
    interviewTakeaway: [
      "Draw the steps, mark which ones talk to the outside world, and say what a crash between two of those steps should do.",
      "Durable execution is a rule of thumb for long workflows, not a guarantee of exactly-once effects. The side effects still need idempotency or reconciliation.",
    ],
    related: ["idempotency", "tool-authorization", "evaluation-loops"],
  },
  {
    id: "context-management",
    title: "Context management",
    track: "agentic",
    summary: "Treat the model window as a hard token budget and decide what is allowed to occupy it.",
    constraint: "A model window is a hard token budget.",
    pattern: "Retrieve less, summarize, and reserve output tokens.",
    tradeoff: "Aggressive compaction can drop the fact the task needed.",
    explanation: [
      "A model has a hard token window. Instructions, retrieved documents, tool schemas, conversation history, and the reserved output all compete for that budget. Stuffing everything in can crowd out the answer, raise cost, and hide the fact that mattered.",
      "Context management is the practice of deciding what enters the window: retrieve less, summarize older turns, drop unused tools, and leave room for the answer. The budget is not only the user brief. Tool descriptions often consume more tokens than the request.",
      "Aggressive compaction can drop the one constraint the task needed. A summary is useful only if the facts the next step depends on survive. Lost-in-the-middle effects also mean a fact that is present can still be unused if it is buried.",
      "Count the window as a resource like memory. Say what is always included, what is retrieved on demand, and what is summarized. Then say what happens when the next turn no longer fits.",
    ],
    analogy:
      "A carry-on bag has a hard size limit. You pack the passport, one charger, and clothes for this trip. If you also pack every receipt from last year, the bag still closes only by leaving out the shoes you need at the destination. Summarizing those receipts into one page helps until the page omits the confirmation number.",
    visualCaption:
      "Instructions, retrieved text, tools, and history share one token window. Output tokens must still fit.",
    whenToUse: [
      "Use explicit context packing whenever prompts include tools, retrieved documents, or multi-turn history.",
      "Use it when cost, latency, or answer quality degrades as the conversation or tool catalog grows.",
      "A single short prompt with no tools may not need a context manager.",
    ],
    tradeoffs: {
      benefits: [
        "Keeps the required facts and the reserved output inside the window.",
        "Reduces cost and the chance that irrelevant text crowds out the task.",
      ],
      limitations: [
        "Summaries and retrieval can omit a needed fact.",
        "Packing logic is itself a source of bugs and extra latency.",
      ],
      failureModes: [
        "Loading every tool schema leaves no room for the brief or the answer.",
        "Over-summarizing history drops the approval constraint from three turns ago.",
      ],
      alternatives: [
        "Retrieve a smaller document subset instead of summarizing a huge dump.",
        "Split a long task into steps with their own smaller windows.",
      ],
    },
    example:
      "A campaign agent has a 32k window. The system prompt, brand rules, and twenty tool schemas already consume a large share. The context manager retrieves only the two tools likely needed for this step, summarizes earlier draft discussion, and reserves tokens for the model output. If the brand constraint about prohibited claims is summarized away, the later evaluation loop cannot catch what the model never saw.",
    interviewTakeaway: [
      "Inventory the window: instructions, tools, retrieval, history, and reserved output. Then say what is dropped first when the budget is tight.",
      "A larger window is a rule of thumb for relief, not a guarantee of better answers. Irrelevant tokens can still hide the constraint that mattered.",
    ],
    related: ["semantic-retrieval", "evaluation-loops", "tool-authorization"],
  },
  {
    id: "semantic-retrieval",
    title: "Semantic retrieval",
    track: "agentic",
    summary: "Select a relevant, permission-filtered subset of tools or documents that can fit in context.",
    constraint: "Thousands of tools cannot all fit in context.",
    pattern: "Retrieve a relevant, permission-filtered subset.",
    tradeoff: "Relevance estimates can miss the tool the task required.",
    explanation: [
      "When a system has thousands of tools or documents, they cannot all fit in the model window. Semantic retrieval selects a relevant subset, often by embedding similarity, then filters by permission. The model only sees the cart that retrieval brought back.",
      "The risk is a miss: the tool the task required ranked just below the cutoff, or a similar but unauthorized tool ranked high. Retrieval is a guess with a budget, not a guarantee. Similarity is not the same as correctness.",
      "Permission filtering has to happen before the model sees a tool, because seeing a schema is already a form of access. Retrieval that returns an unauthorized tool and hopes the model will not call it is not a permission system.",
      "Name the corpus, the query, the cutoff, and the permission check. Then say how you would notice a miss, such as an evaluation set of tasks whose required tool must appear in the retrieved subset.",
    ],
    analogy:
      "A librarian cannot bring every book to your table. They bring a cart of titles that match your question, and they still check that you are allowed to read each one. If the cart is too small, the book with the actual formula stays on the shelf. If the cart is unfiltered, a restricted archive volume can land in front of the wrong reader.",
    visualCaption:
      "Retrieval ranks a large corpus, then permission-filters a small subset into the model window.",
    whenToUse: [
      "Use retrieval when the tool catalog or document set is larger than the window or the cost budget.",
      "Use permission filters whenever the corpus contains items the current actor must not see.",
      "A handful of always-needed tools can stay pinned in context without retrieval.",
    ],
    tradeoffs: {
      benefits: [
        "Keeps the window small while still exposing likely tools and documents.",
        "Creates a place to enforce permission before the model proposes a call.",
      ],
      limitations: [
        "Relevance ranking can miss the required item.",
        "Embeddings and indexes add freshness and operational cost.",
      ],
      failureModes: [
        "A required tool ranks below the cutoff and the agent improvises a worse path.",
        "An unauthorized but similar tool is retrieved and then proposed.",
      ],
      alternatives: [
        "Hierarchical tool menus or explicit user selection for small catalogs.",
        "Keyword or structured filters when the query has a precise id or name.",
      ],
    },
    example:
      "An agent platform exposes 2,000 tools. For 'draft a campaign and do not publish,' retrieval returns draft, brand-guideline, and preview tools, then drops publish because this actor lacks that capability. If retrieval had included publish, the later authorization gate would still have to refuse it. If retrieval omitted brand-guideline, the draft could violate a constraint the model never saw.",
    interviewTakeaway: [
      "Treat retrieval as a fallible selector with a budget. Say what happens on a miss and where permission is enforced.",
      "Do not describe embedding search as a guarantee that the right tool will appear. Evaluation has to measure recall of required tools, not only average relevance.",
    ],
    related: ["context-management", "tool-authorization", "evaluation-loops"],
  },
  {
    id: "tool-authorization",
    title: "Tool authorization",
    track: "agentic",
    summary: "Authorize a proposed tool call, bound to the actor and the exact arguments, before any side effect.",
    constraint: "Knowing a tool schema is not permission to run it.",
    pattern: "Authorize the capability and bind approval to exact arguments.",
    tradeoff: "Gates add latency and operational load.",
    explanation: [
      "A model can propose any call whose schema it can see, including publish, pay, or delete. Seeing the schema is not permission to run it. If execution trusts the model output, a confused or injected agent can cause a real side effect.",
      "Authorization happens after the proposal and before the side effect: check the actor, the capability, and the exact arguments. Binding approval to the exact audience and payload stops a later edit from riding on an earlier yes.",
      "Draft generation can be automatic. An audience-wide publish usually cannot. Low-risk read tools may not need a human gate. The gate has to show the reviewer the arguments that will actually run.",
      "Gates add latency and can become a bottleneck or a rubber stamp. A gate that approves 'publish' without the audience and creative is weaker than a gate bound to those exact fields.",
    ],
    analogy:
      "A hotel key card that opens the gym does not open the manager's office. Knowing that room 900 exists is not the same as being allowed to enter it. A signed work order for 'replace the lobby bulb' does not authorize replacing every bulb on the floor after someone rewrites the form.",
    visualCaption:
      "The model may propose a tool call. Execution still waits for an authorization check bound to the exact arguments.",
    whenToUse: [
      "Use authorization on every tool that can change external state, spend money, or expose private data.",
      "Use argument-bound approval when a human or policy signs off on a specific action.",
      "A purely local, read-only calculator tool may need less ceremony than publish or pay.",
    ],
    tradeoffs: {
      benefits: [
        "Stops a proposed call from becoming a side effect without authority.",
        "Makes confused-deputy and prompt-injection failures fail closed at the execution boundary.",
      ],
      limitations: [
        "Approvals add latency and reviewer load.",
        "A poorly presented gate becomes a rubber stamp.",
      ],
      failureModes: [
        "The model output is executed directly because the schema was considered trusted.",
        "Approval of an intent is reused after the arguments change.",
      ],
      alternatives: [
        "Capability-scoped credentials that cannot perform the dangerous action at all.",
        "Dry-run or preview tools that never hold the publish credential.",
      ],
    },
    example:
      "A campaign agent proposes publish with audience 'all customers' and a specific creative. The execution boundary checks that this user may publish, that approval is bound to that audience and creative hash, and that the arguments have not changed since approval. If the model later rewrites the audience, the old approval does not apply and the side effect is refused.",
    interviewTakeaway: [
      "Separate proposal from execution. Point to the component that would reject a call whose arguments changed after approval.",
      "Knowing a tool exists is not authorization. Say who is allowed, what exact action is allowed, and what happens when the check fails.",
    ],
    related: ["idempotency", "durable-execution", "semantic-retrieval"],
  },
  {
    id: "evaluation-loops",
    title: "Evaluation loops",
    track: "agentic",
    summary: "Check generated work with deterministic tests, fallible reviewers, and escalation before accepting it.",
    constraint: "Generators and judges both make mistakes.",
    pattern: "Combine deterministic checks with fallible reviewers and escalation.",
    tradeoff: "More evaluation costs latency and can still be wrong.",
    explanation: [
      "Generators make mistakes, and automated judges make mistakes too. Trusting a single model to both write and approve an output leaves no independent check. An evaluation loop is the set of checks that run before a result is accepted or a side effect is allowed.",
      "Cheap deterministic checks catch format, required fields, and banned actions. Fallible reviewers catch softer quality issues and still miss some of them. When checks disagree, or when the stakes are high, the loop escalates to a stronger review or a human.",
      "More evaluation costs latency and money, and a confident judge can still be wrong. The design question is which failures must be caught before a side effect, and which can be sampled after.",
      "An evaluation loop is a rule of thumb for reducing risk, not a guarantee of correctness. Say what the loop can catch, what it can miss, and who decides when reviewers disagree.",
    ],
    analogy:
      "A newspaper does not print a draft because the reporter liked it. A copy editor checks names and numbers, a lawyer reviews the risky claims, and a senior editor sees the pieces those two disagree on. Extra review delays the edition, and even then a mistake can slip through.",
    visualCaption:
      "A generated draft passes deterministic checks, then a reviewer. Disagreement escalates instead of auto-publishing.",
    whenToUse: [
      "Use evaluation loops when generated output can be wrong in ways a single model pass will not reliably catch.",
      "Use deterministic checks before any expensive or irreversible side effect.",
      "A fully deterministic transform with exact tests may not need a model judge.",
    ],
    tradeoffs: {
      benefits: [
        "Catches format, policy, and quality failures before they become user-visible effects.",
        "Creates an escalation path when automated checks disagree.",
      ],
      limitations: [
        "Each extra check adds latency and cost.",
        "Judges share some of the same blind spots as generators.",
      ],
      failureModes: [
        "The generator grades its own work and passes a polished but false draft.",
        "A loop with no escalation retries forever or silently accepts a failing review.",
      ],
      alternatives: [
        "Human review only, for rare high-stakes outputs.",
        "Shadow evaluation after release when the side effect is reversible and sampling is enough.",
      ],
    },
    example:
      "A campaign draft is checked for required brand fields and prohibited claims, then reviewed by a separate model for tone. If the deterministic check fails, the draft is revised without asking a judge. If the judge and the deterministic check disagree, the item goes to a human before publish. Passing the loop still does not authorize publish; that remains a separate gate.",
    interviewTakeaway: [
      "Say which failures must be caught before a side effect and which can be sampled after. Then say what happens when the generator and the judge disagree.",
      "Do not treat a model judge as an oracle. Combine it with deterministic checks, and keep authorization separate from quality review.",
    ],
    related: ["tool-authorization", "durable-execution", "context-management"],
  },
  {
    id: "react-rendering",
    title: "React rendering",
    track: "frontend",
    summary: "Keep render work and DOM commits inside the main-thread budget so input stays responsive.",
    constraint: "Render work and DOM commits compete for the main thread.",
    pattern: "Render less often and commit fewer nodes.",
    tradeoff: "Batching delays visual updates.",
    explanation: [
      "In the browser, JavaScript render work and DOM commits share the main thread with input. An event is not the same thing as a React render, and a render is not the same thing as a DOM mutation. If a live console re-renders a large tree on every event, clicks wait behind that work.",
      "The main thread has a frame budget. Rendering less often, skipping unchanged subtrees, and committing fewer nodes keeps the page responsive. React reconciliation compares the previous tree with the next tree and commits only the differences it finds. That comparison is still work.",
      "Batching updates can delay a visual change by a frame or more, which is usually the right trade for a flood of events and the wrong trade for a drag that must track the pointer.",
      "Separate arrival rate, render rate, and commit rate. Then point to the work that currently runs on every event and ask whether the operator can even perceive that rate.",
    ],
    analogy:
      "Rewriting an entire whiteboard every time one number changes keeps the room waiting. Updating the one cell that changed, and doing it at a readable pace instead of after every sensor tick, lets people keep talking while the board stays current enough.",
    visualCaption:
      "Previous and next trees are reconciled. Only changed nodes need to commit, and events can be batched before that work.",
    whenToUse: [
      "Use render discipline on live UIs where events arrive faster than a person can read, or where the tree is large.",
      "Use memoization and stable props when a parent updates often and most children did not change.",
      "A small form with rare updates does not need an elaborate render architecture.",
    ],
    tradeoffs: {
      benefits: [
        "Protects input latency by reducing unnecessary render and commit work.",
        "Makes the difference between event rate and paint rate explicit.",
      ],
      limitations: [
        "Batching delays visual updates.",
        "Memoization can hide stale props if dependencies are wrong.",
      ],
      failureModes: [
        "A parent state change re-renders a thousand unchanged rows on every event.",
        "Treating every stream event as a React commit saturates the main thread.",
      ],
      alternatives: [
        "Move high-frequency values outside React until a scheduled flush.",
        "Virtualize so the committed tree is only the visible window.",
      ],
    },
    example:
      "A monitoring console receives 200 agent heartbeats per second. If each heartbeat sets React state on a parent of 1,000 rows, reconciliation walks a huge tree many times per frame. The design batches heartbeats, updates only the rows whose status changed, and commits at a rate the operator can perceive. Dragging a splitter still updates immediately because that interaction is not batched with the flood.",
    interviewTakeaway: [
      "Separate event, render, and commit. Then name which tree the next update will walk.",
      "Reconciliation is not free, and memoization is not a guarantee. Say what must stay fresh immediately and what can wait for the next frame.",
    ],
    related: ["state-subscriptions", "streaming", "browser-performance"],
  },
  {
    id: "state-subscriptions",
    title: "State subscriptions",
    track: "frontend",
    summary: "Notify only the components whose displayed slice changed, instead of waking every subscriber.",
    constraint: "A store update wakes its subscribers.",
    pattern: "Select the slice a component displays.",
    tradeoff: "Fine-grained subscriptions are easier to get subtly wrong.",
    explanation: [
      "When a store updates, every subscriber to that store may wake up. Subscriber work scales with how many components listen, not with how many pixels changed. If a thousand rows each listen to the whole console object, one agent heartbeat re-renders the whole table.",
      "Selecting the slice a component actually displays means a row wakes only when its own fields change. Normalized state makes that selection possible. Fine-grained subscriptions are the frontend form of not broadcasting every change to every listener.",
      "These subscriptions are easy to get subtly wrong. A selector that returns a new object every time can still re-render. A missed field can show stale props. Equality checks have to match the shape the component actually uses.",
      "A tiny tree with rare updates does not need a selector architecture. A thousand-row live console cannot subscribe every row to one global object. Ask how many components listen to the object that changes on every event.",
    ],
    analogy:
      "An office intercom that pages the entire building for every visitor wastes everyone's afternoon. Paging only the host is enough. If the host's pager is wired to any change on this floor, they still jump up for someone else's delivery.",
    visualCaption:
      "A store update wakes only the subscribers whose selected slice changed, not every row on the page.",
    whenToUse: [
      "Use fine-grained subscriptions when many components share a store that updates often.",
      "Use normalized entities when rows or detail panes should update independently.",
      "Local component state is enough when the data is not shared and updates are rare.",
    ],
    tradeoffs: {
      benefits: [
        "Keeps render work proportional to the components that actually changed.",
        "Makes high-frequency updates feasible on large trees.",
      ],
      limitations: [
        "Selectors and equality checks add bookkeeping.",
        "A wrong selector is a silent stale-UI bug.",
      ],
      failureModes: [
        "Every row subscribes to the whole store and re-renders on every heartbeat.",
        "A selector returns a new array each time, so the row never skips work.",
      ],
      alternatives: [
        "Split stores by update frequency so a clock tick does not share a store with row data.",
        "Keep ephemeral hover state local instead of putting it in the global store.",
      ],
    },
    example:
      "A console store holds 1,000 agent rows. Agent 42's CPU value changes. If each row selects only its own record, only row 42 re-renders. If each row subscribes to the agents object, all 1,000 rows wake up, even though 999 values are unchanged. The detail pane selects agent 42 as well, so it updates without involving the rest of the table.",
    interviewTakeaway: [
      "Ask how many components are subscribed to the object that changes on every event, and what slice each one actually displays.",
      "Fine-grained subscriptions are a rule of thumb for large live trees, not a guarantee. A selector that allocates a new value every time still wakes the component.",
    ],
    related: ["react-rendering", "streaming", "browser-performance"],
  },
  {
    id: "streaming",
    title: "Streaming",
    track: "frontend",
    summary: "Buffer and coalesce high-rate events before they become UI state updates.",
    constraint: "Events can arrive faster than a UI should commit.",
    pattern: "Buffer and coalesce before state updates.",
    tradeoff: "Coalescing can hide intermediate states.",
    explanation: [
      "Events can arrive faster than a UI should commit, and faster than a person can read. Writing every event straight into React state turns a network flood into a render flood. The stream consumer should land in a buffer first.",
      "Buffering and coalescing combine many arrivals into one state update: the latest status, a batch of rows, or a sampled metric. A render scheduler then caps commits near the frame rate the operator can perceive.",
      "Coalescing can hide intermediate states. Ten progress ticks become one '70 percent.' That is usually right for a monitor and wrong for an audit log that must keep every event. The stream type decides whether dropping intermediates is allowed.",
      "Say where the buffer lives, how often it flushes, and which streams must not drop intermediate events. Streaming is a rate-matching tool, not a license to lose required history.",
    ],
    analogy:
      "A courtroom stenographer cannot type every overlapping shout as its own transcript line in real time. They buffer, keep the latest complete statement, and write at a pace the record can hold. A security camera, by contrast, must keep every frame even if nobody watches live.",
    visualCaption:
      "A fast event stream is buffered and coalesced before the UI commits a state update.",
    whenToUse: [
      "Use buffering when event arrival can exceed the UI commit budget.",
      "Use coalescing for latest-value monitors, progress, and presence.",
      "Do not coalesce an audit or billing stream that must retain every event.",
    ],
    tradeoffs: {
      benefits: [
        "Protects the main thread from event floods.",
        "Keeps the UI readable by committing at a human pace.",
      ],
      limitations: [
        "Intermediate states can disappear.",
        "Buffers add delay and need a bound, or they become a memory leak.",
      ],
      failureModes: [
        "Each event writes React state directly and input stalls.",
        "An unbounded buffer grows when the flush rate stays below arrival rate.",
      ],
      alternatives: [
        "Sample on the server so the client never receives the full flood.",
        "Write the full stream to a log and show a coalesced view on top.",
      ],
    },
    example:
      "A monitoring console receives a burst of 500 status events in one second. The consumer writes them into a buffer keyed by agent id, keeping the latest status per agent. Every animation frame, or every 100 ms, it flushes one batched store update. The operator sees current status. A separate audit panel, if required, records every event and is not coalesced.",
    interviewTakeaway: [
      "Say where the buffer lives, how often it flushes, and which streams must keep every event.",
      "Coalescing is a rule of thumb for live monitors, not a guarantee that the UI saw every transition. Name the events that must not be dropped.",
    ],
    related: ["react-rendering", "state-subscriptions", "backpressure"],
  },
  {
    id: "browser-performance",
    title: "Browser performance",
    track: "frontend",
    summary: "Keep layout, paint, and long tasks from blocking input by virtualizing, deferring, and moving compute off the main thread.",
    constraint: "Layout, paint, and long tasks block input.",
    pattern: "Virtualize, defer, and move compute off the main thread.",
    tradeoff: "Workers and virtualization complicate state and accessibility.",
    explanation: [
      "Layout, paint, and long JavaScript tasks block input. A page with thousands of DOM nodes pays for those nodes on every style recalculation, even if the operator can see only twenty rows. The browser figures in this lab come from a conceptual render model, not a React profiler, but the same bottlenecks apply.",
      "Virtualize long lists so only the visible window and a small overscan mount. Defer offscreen work. Move heavy compute off the main thread. Input stays responsive only if the main thread is free to handle it.",
      "Workers and virtualization complicate shared state, focus, and accessibility. A screen reader still needs a coherent document, and a worker cannot touch the DOM. Keyboard users must still reach rows that are not currently mounted.",
      "Ask how many rows must exist in the document for an operator to see the viewport, and which work currently runs in a long task. Then say how focus and assistive technology still work.",
    ],
    analogy:
      "A kitchen with one cook cannot chop, plate, and greet guests at the same time. Prep work can move to a helper in the back, and only the plates for the current tables stay on the pass. If the helper cannot see the ticket rail, someone still has to carry the right ticket back and forth.",
    visualCaption:
      "Only the visible window of a long list is mounted. Heavy compute can move to a worker, while input stays on the main thread.",
    whenToUse: [
      "Use virtualization when a list or table has far more rows than the viewport can show.",
      "Use a worker when parsing, filtering, or aggregating would otherwise create a long main-thread task.",
      "A short settings page does not need virtualization or workers.",
    ],
    tradeoffs: {
      benefits: [
        "Keeps DOM size and main-thread work proportional to what the user can see.",
        "Moves heavy compute off the input path.",
      ],
      limitations: [
        "Virtualization complicates find-in-page, focus, and measurement.",
        "Workers cannot touch the DOM and need an explicit message protocol.",
      ],
      failureModes: [
        "Mounting 10,000 rows makes every update pay for layout of the whole list.",
        "A virtualized list that drops unmounted rows from the accessibility tree hides content from keyboard and screen-reader users.",
      ],
      alternatives: [
        "Pagination when the product can ask the user to move page by page.",
        "Windowing on the server so the client never receives the full dataset.",
      ],
    },
    example:
      "A monitoring table has 10,000 agent rows. The viewport shows about 20. Virtualization mounts those 20 plus a small overscan, and a worker filters the full dataset when the operator types a query. The main thread receives the filtered ids and mounts only the visible slice. Focus management keeps the selected row reachable even after it scrolls out and remounts.",
    interviewTakeaway: [
      "Ask how many nodes must exist for the operator to see the viewport, and which work is a long task on the main thread.",
      "Virtualization is a rule of thumb for long lists, not a guarantee of accessibility. Say how keyboard focus and assistive technology still reach rows that are not mounted.",
    ],
    related: ["react-rendering", "state-subscriptions", "streaming"],
  },
];

const CONCEPT_BY_ID = new Map(CONCEPTS.map((concept) => [concept.id, concept]));

export function conceptById(id: string): Concept | undefined {
  return CONCEPT_BY_ID.get(id);
}

export function relatedConcepts(concept: Concept): Concept[] {
  return concept.related.map((id) => {
    const related = CONCEPT_BY_ID.get(id);
    if (!related) throw new Error(`Unknown related concept: ${id}`);
    return related;
  });
}

export const TRACK_LABEL: Record<ConceptTrack, string> = {
  distributed: "Distributed systems",
  agentic: "Agentic AI engineering",
  frontend: "Frontend architecture",
};
