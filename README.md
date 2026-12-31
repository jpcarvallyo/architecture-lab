# Architecture Lab

Architecture Lab is a local-first system design interview simulator. You read a product brief, build an architecture on a canvas, run simulated workloads, and revise the design from the evidence.

It covers distributed systems, agentic AI systems, and frontend architecture. All traffic, latency, failures, recovery times, token use, and costs are simulated teaching estimates.

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on `http://127.0.0.1:4317`.

No cloud account, database server, or LLM API key is required. The implementation assistant works offline and can only issue validated architecture commands. Simulation results come only from the deterministic engine.

## Scripts

- `npm run dev` starts the workspace
- `npm test` runs simulation, command, and grading tests
- `npm run test:e2e` runs the Playwright interview loop
- `npm run build` typechecks and builds the static app

## What is included

- Scenario dashboard with guided, interview, sandbox, and failure-drill modes
- Typed component catalog and React Flow canvas. Drag a right handle onto a left handle, or use Connect. Components that cannot talk to each other are rejected.
- Deterministic simulation for capacity, queues, caches, databases, agent constraints, and browser render work
- Three complete scenarios: campaign generation, multi-agent monitoring, and document processing
- Local IndexedDB persistence, undo/redo, and a practice assessment

See `docs/adding-scenarios.md` to author another scenario.

## Export

Progress can be copied out as Markdown or JSON from the attempt record. Joyput export is intentionally not wired in this version.
