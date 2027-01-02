# Architecture Lab

Architecture Lab is a local-first system design interview simulator. You read a product brief, build an architecture on a canvas, run simulated workloads, and revise the design from the evidence.

It covers distributed systems, agentic AI systems, and frontend architecture. All traffic, latency, failures, recovery times, token use, and costs are simulated teaching estimates.

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on `http://127.0.0.1:4317`.

No cloud account, database server, or LLM API key is required. The offline companion can inspect the current architecture and issue validated commands through the shared tool executor. Architecture mutations require a candidate authorization envelope, and saved results stay bound to main's evidence keys and engine version. Tutor mode can explain placement and recommend a change when you ask. Formal interview mode locks the attempt, withholds design advice, and keeps that lock after a refresh. Abandoning the attempt forks the architecture into an ungraded tutor session. Simulation results come only from the deterministic engine.

The workspace companion works offline and does not need a model key. An optional model route stays closed unless the server can authenticate and authorize the caller. A same-origin browser request and the workspace opt-in checkbox are not authentication. Provider calls also stay off until `COMPANION_PROVIDER_CALLS=authorized`, `COMPANION_ACCESS_TOKEN`, and `COMPANION_ALLOWED_SUBJECTS` are set on the server. The key stays on the server. The model receives the scenario, graph, recent decisions, and public simulation evidence. It never writes architecture state or invents authoritative metrics. Hidden tests and reference solutions stay out of an interview companion request.

`npm run build` followed by `npm start` serves the production app and the companion route on `127.0.0.1`. The static build can run offline without that server. Model requests are limited by body size, rate, concurrency, output tokens, timeout, and daily usage ceilings. These limits are configurable with the `COMPANION_*` environment variables in `server/companion-limits.ts`.

## Scripts

- `npm run dev` starts the workspace
- `npm test` runs simulation, command, and grading tests
- `npm run test:e2e` runs the Playwright interview loop
- `npm run build` typechecks and builds the static app
- `npm start` serves the production build and the authenticated companion route on loopback

## What is included

- Scenario dashboard with guided, tutor, interview, sandbox, and failure-drill modes
- Concept library handbook: open Concepts, then a concept, for the explanation, analogy, diagram, trade-offs, example, interview takeaway, and related entries. The handbook stays closed while a formal interview is locked.
- Typed component catalog and React Flow canvas. The plus button opens the catalog in a dialog. Drag a right handle onto a left handle, or use Connect. Components that cannot talk to each other are rejected. Clean up arranges the diagram left to right along the request path.
- Deterministic simulation for capacity, queues, caches, databases, agent constraints, and browser render work
- A graph-driven engine lives beside the current grader. Scenario scores still come from the coordinate-ordered engine until a later grader switch.
- Three complete scenarios: campaign generation, multi-agent monitoring, and document processing
- Local IndexedDB persistence, undo/redo, and a practice assessment

See `docs/adding-scenarios.md` to author another scenario.

## Export

Progress can be copied out as Markdown or JSON from the attempt record. Joyput export is intentionally not wired in this version.
