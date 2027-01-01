# Graph engine activation

The active grader is `src/grading/evaluate.ts`. `evaluateScenarioTest` calls `runGraphSimulation`, and `ACTIVE_ENGINE_VERSION` is `graph-timestep-v3`.

A graph diagnostic or a null simulation fails the test. Metric checks record `simulation unavailable` and do not substitute zero metrics. Public and hidden tests use this same path.

Saved evidence is current only when it is stamped `graph-timestep-v3` on the outcome and, when a simulation is present, on the simulation. Missing, unstamped, stale, or foreign-engine public evidence is rerun before grading. Legacy `coordinate-timestep-v1` results stay readable and do not grade as current graph results.

## Rollback

1. Restore `evaluateScenarioTest` to `runSimulation` from `src/simulation/engine.ts`.
2. Set `ACTIVE_ENGINE_VERSION` back to `coordinate-timestep-v1`.
3. Leave saved graph-stamped results readable. They must not grade as current legacy evidence.
4. Confirm `src/grading/evaluate.ts` imports `runSimulation` and does not import the graph engine.

Thresholds are unchanged.
