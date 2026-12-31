# Build spec

How the approved screens map to this codebase. File names and fields are from `main` at `99af799`. If the working tree is newer, trust the working tree for code and this file for intent.

## Where the screenshots are ahead of the engine

The screens were drawn with real engine output, but some details need data the current engine does not return. Build the right-hand column.

| In the screenshot | Build now |
|---|---|
| Rates and thickness on connections (`899/s`) | No rates, one width. The engine has no per-edge throughput. |
| `500 of 899/s` on an overloaded node | `500/s max`, from `NodeSample.throughput`. The arrival rate goes in the evidence sentence, from the test workload. |
| `Run 14`, `Run 13` | `rev 38`, `rev 37`, from `simulation.architectureRevision`. There is no run counter. |
| Structured tool-result and proposal cards | Phase 4. The conversation stores plain text today. |
| Everything in `10-future-engine-patterns` | Nothing. Reference only. |

## Workspace layout

Below 1024 px keep the existing one-pane-at-a-time tabs. From 1024 px:

| Region | Size | Contents |
|---|---|---|
| Top bar | 48 px, one row | Logo mark, scenario title, progress steps, Undo, Redo, theme, Submit |
| Left: Brief | 272 px, resizable, collapsible | Summary, requirements with verdicts, traffic, budget, hint |
| Center | fluid | Canvas, with floating tools at bottom left |
| Bottom: Evidence | 252 px, resizable, collapsible | Test tabs, verdict, chart, checks, justification |
| Right: Companion | 344 px, resizable, collapsible | Full height. The mode sits in its header: `Tutor mode, offline` |

- In the workspace this one bar replaces the app header, session bar, canvas title and canvas toolbar.
- Screenshots omit Progress, Concepts, Redo, Connect, Fit and Clean up to save space. Keep all of them reachable. Cmd/Ctrl+K keeps working.
- The top bar shows no app name, mode or revision. The revision appears in the evidence dock.
- `session-mode` moves to the companion header with the same text it has today. When the companion is collapsed, show it on the collapsed rail. Below 1024 px keep it in the top bar, so the mode is always visible.
- `PaneLayout` needs new meanings, so bump `STORAGE_KEY` to `architecture-lab-layout-v3`. Keep `clampLayout`.
- Progress steps are derived, never stored: Build until a public test has run, or while one fails. Test when evidence is stale. Explain when every public test passes on the current design. Understand when the canvas is empty.

## Node

`LabNode.tsx`. 152 px wide, 84 px tall (60 px with no gauge), radius 5 px, padding 10/12 px, 1 px `line-strong` border on `card`. No status dot.

1. Name, 13 px, weight 500, one line.
2. Metric, 12 px mono. Replica count (`×4`) at the right when above 1.
3. Gauge.

| `health` | Look | Metric |
|---|---|---|
| no sample | neutral, empty gauge | `4 replicas` |
| `healthy`, `warn` | neutral | `91% load` |
| `saturated` | `load` border, text and gauge | `500/s max` |
| `unavailable` | `fail` border and text, empty gauge | `down` |

- **Load gauge:** 5 px bar, scale 0 to 200%, with a tick at 50% of the width marking 100% capacity. Fill is `min(utilization, 2) / 2`. Load past the tick reads as overload without color.
- **Queues** (`message-queue`, `event-stream`): ten slots, one per 1,000 waiting, metric `7,977 waiting` from that node's own `queueDepth`. Never show `queueDepth` for workers or `throughput` for queues: the current engine double-counts both under overload.
- **Data family:** 4 px double bottom border. **Replicas:** up to three offset card edges behind the node.
- **Selected:** 2 px `foreground` outline, 3 px offset. Keep the New and Changed marks.
- **Stale:** metric in `ink-3`, gauge at 40% opacity, no `load` color.
- **Zoom:** at 0.75 and above show everything. Below that, name and state only, name at 17 px. Below 0.45, a filled block in the state color with the name still in the accessible label. Subscribe to a zoom band, not the raw zoom, so panning does not re-render every node.
- Put the state in words in the accessible name.

## Connections

- Solid is sync, dashed `5 4` is async. This replaces dashes meaning a boundary.
- A boundary is a short bar across the line plus its name.
- Remove `animated: Boolean(active)`. It dashes every edge after a run and hides the sync/async difference.
- A refused connection shows the existing `connectionError` text next to the drop point as well as in `connect-notice`.

## Inspector

A panel anchored beside the selected node with React Flow's `NodeToolbar`, 296 px wide. Flip or shift it to stay inside the canvas, scroll it when tall, close on Escape and return focus to the node. Edges get the same treatment.

- Compute nodes start with a replica stepper and the sum `2 × 250/s = 500/s`.
- Then every field in `catalogEntry(type).fields`, trust zone, tenant scope, data owner, Clone and Remove. Keep every field editable.
- Below 1024 px it stays the Inspector pane.

## Requirements with verdicts

Join `scenario.requirements[].id` to `CheckOutcome.requirementId` across public results.

| Condition | Text |
|---|---|
| All its public checks pass | `Met in Peak load` |
| Any fails | `Not met.` plus the failing check's label and actual value, in `fail` |
| Has public checks, none run | `Not tested yet` |
| No public check refers to it | `No public test covers this` |
| Evidence is stale | Same text plus `at rev 38`, in `ink-3` |

Before the report exists, never read `hiddenTests` here, not even to count them. Selecting a requirement opens its test.

## Evidence

- One tab per public test: name plus Passed, Failed or Not run. Overflow scrolls; the campaign scenario has nine.
- **Run all tests** is the primary button. Each tab also keeps its own run button.
- Run all needs one additive store action, `runAllPublicTests`. Looping `runTest` breaks the comparison, because each call overwrites `previousResults`. Evaluate every public test first, then set `previousResults`, `results` and `activeResultId` once and persist once.
- **Verdict:** one 15 px heading and one or two sentences, in a pure function `describeOutcome(outcome, scenario)` with unit tests:
  - Name a component as the cause only when its sample is `saturated` or `unavailable`. `bottleneckNodeId` is just the busiest node and is set even when everything is idle.
  - If an architecture check fails, say what is missing, such as `Nothing in this design is a React application`. Do not blame a node.
  - Otherwise state the failed check and its limit.
- **Chart:** `timeline[].p95Ms`, log scale, previous run as a thin `ink-3` line, limit dashed when the test checks `p95Ms`. The active line is `load` when failing, `foreground` when passing.
- **Checks table:** check, limit, previous, current. Red only for a failing current value. Show `recoverySec` of `Infinity` as `Never`.
- **Frontend track:** replace the chart with one commit drawn against 16.7 ms frames, using `p50Ms`, which holds render time on this track. Label it render time, not latency. Show main-thread use and dropped frames.
- **Workflow faults:** keep the full workflow trace.
- Keep the simulated-estimates disclaimer.
- **Justification** is the last tab: eight questions on the left, one answer on the right.

## Stale evidence

A result is stale when the design differs from the one it ran on. Comparing revisions alone is not enough: undo followed by a different edit can reuse a revision number.

- When a test runs, store a key per `testId` in session state: a stable string of the nodes (type, config, position) and edges. Fall back to comparing revisions after a reload.
- Include position. The current engine processes nodes by x position, so moving one can change the result. Leave a comment to drop position when the graph engine lands.
- Heading: `These results are from rev 38`. The dock shows `Out of date` in `load`.
- `submit` reuses existing results even when they are stale. Do not change `submit`. When evidence is stale, the Submit button offers **Run all tests, then submit**, and submitting as is.

## Companion

- User turns are bordered blocks at the right. Companion turns are plain 14 px text with no bubble.
- Activity entries appear in the conversation as one quiet mono line, such as `Updated Document worker, rev 39, by you`. Entries and turns have no timestamps today, so keep the existing order unless you add one additively.
- Keep suggested prompts, model opt-in, offline state and the draft input.

### Proposals (phase 4, stop and ask first)

Nothing emits a structured proposal today; tutor recommendations are prose. Do not parse prose into commands.

- Type: `{ id, commands: ArchitectureCommand[], reason, baseRevision }`.
- Show only when `capabilitiesFor(...)` includes `recommend-component`.
- Dashed `proposal` outline on affected nodes, and a card titled `Proposed change, not applied`.
- Apply goes through `dispatch(command, "assistant")`, so grading still counts it as assisted. Refuse if the design changed since `baseRevision`.
- Never predict a simulation result in a proposal.
- Commands the user types keep applying directly, with undo.

## Interview mode

- Inverted top bar reading `Interview in progress`, with Abandon and Submit.
- Panel title `Interviewer`, plus one line saying what it can and cannot do.
- No hints, proposals or suggested design changes.
- No diagnosis: do not name the bottleneck, do not use `load` color on nodes, and hide `originLabel` and `consequence` on failed checks. Show the check, expected and actual. Put this behind one constant, `HIDE_DIAGNOSIS_IN_INTERVIEW = true`.
- The time left is display only, from `startedAt` and `durationMin`. At zero show `Time is up`. Never submit or lock automatically.
- After submission the review shows everything.

## Assessment

Order: a plain sentence saying what held and what broke, then the score, requirements against evidence, where it broke, how the score is built, and unanswered questions. Keep every section `ReportView` shows today, including the senior explanation, follow-up drills, cost and disclaimer.

- Group categories by what they measure, without changing any value:
  - Simulation tests: Scalability, Reliability, Security, Testing
  - Your changes to the design: Architecture
  - How much you wrote, not how good it is: Requirements, Communication
- The with-a-standby comparison in the screenshot needs a second run the report does not have. Leave it out.

## Home

- Resume strip only when an unfinished attempt exists, using its real state. Otherwise go straight to scenarios.
- Scenarios are rows, not cards. The mode is chosen beside the selected scenario, showing what you start with, what the companion does and how it is scored.
- Drill starts with a flawed design. The other scenario modes start empty. Sandbox has no brief.
- What your attempts show comes from saved reports. With none, omit it. The copy in the screenshot is sample data.
- Keep the locked-interview notice, the difficulty and track filters, and `Architecture Lab` as a heading.

## Logo

Files are in `docs/design/brand`. See `screens/11-logo.png`.

- Copy `brand/public/*` into `public/`, replacing the current `favicon.svg`. Replace the icon link in `index.html` with `brand/head.html`.
- Copy `brand/src/Logo.tsx` to `src/ui/Logo.tsx`. On the dashboard, report, progress and concepts pages, use `<Logo />` (mark and name) in the existing home button.
- In the workspace, use `<LogoMark className="size-6.5" />` alone, in a 36 px button with the accessible name and tooltip `Dashboard`. It replaces both the app-name button and the separate Dashboard button.
- The interview bar shows no logo, since it is not a way out.
- One color, always the surrounding text color. Never `load`, `fail` or `proposal`.
- `brand/logo` holds SVG and PNG copies for the README and other sites. The app does not need them.

## Type and copy

- Geist for everything. Geist Mono only for numbers from the engine or the design.
- Sizes: 28 page heading, 15 verdict, 14 companion text, 13 interface, 12 minimum.
- Sentence case. No uppercase labels. No em dashes in interface copy.

## Test hooks to keep

These are used by `e2e/`. Keep each id and its behavior.

`abandon-to-tutor` `activity-entry` `add-{type}` `add-component` `add-component-dialog` `assistant-input` `assistant-panel` `canvas-section` `catalog-filter` `clean-up-diagram` `connect-mode` `connect-notice` `connection-blocked` `failed-check` `handle-source-{label}` `handle-target-{label}` `inspector-panel` `justify-{key}` `mode-{mode}` `model-opt-in` `node-{label}` `node-mark-{label}` `open-review` `overall-score` `report-view` `requirements-panel` `resize-left` `run-{testId}` `session-mode` `simulation-panel` `start-{scenarioId}` `submit-interview` `suggested-prompts` `test-outcome` `workflow-trace`

- `run-{testId}` must still run that test on click. Give the tab its own id, `test-tab-{testId}`.
- `simulation-panel` is now the evidence dock. `inspector-panel` is the anchored inspector.
- Keep the accessible names Dashboard, Undo, Redo, Send, Collapse, Progress, Concepts, Add component and Return to attempt, the text `Submit justification`, and field labels starting with `replicas` and `capacityPerReplica`.
- `test-outcome` still contains Passed or Failed.

## Fixtures

Load one with `dispatch({ type: "replace_architecture", architecture })` in a test. Expected results at seed 42:

| Fixture | Test | Expect |
|---|---|---|
| `document-processing-2-workers` | `dp-peak` | Fails. p95 104,717.7 ms, 500/s. Queue 7,976.9 waiting. Worker saturated |
| `document-processing-4-workers` | `dp-peak` | Passes. p95 66.1 ms, 898.85/s. Worker at 0.906, neutral color |
| `document-processing-no-standby` | `dp-primary`, after submission | Fails. Recovery `Infinity`, shown as `Never` |
| `monitoring-console-no-browser-ui` | `fm-normal` | Fails. Main thread 1.8, 960 dropped frames, no React application. Every node healthy, so no node is blamed |
