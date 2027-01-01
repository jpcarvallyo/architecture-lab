# Graph engine activation readiness

The active grader remains `src/grading/evaluate.ts`, which imports `runSimulation` from `src/simulation/engine.ts`. Graph results are calibration evidence only.

## Grader switch, only after separate authorization

1. Point `evaluateScenarioTest` at `runGraphSimulation`.
2. Set `ACTIVE_ENGINE_VERSION` to `graph-timestep-v3`.
3. Treat a graph diagnostic or a null result as a failed test. Do not substitute zero metrics.
4. Re-run public tests before grading when saved evidence is missing, stale, or stamped with another engine.

## Rollback

1. Restore `evaluateScenarioTest` to `runSimulation` from `src/simulation/engine.ts`.
2. Set `ACTIVE_ENGINE_VERSION` back to `coordinate-timestep-v1`.
3. Leave saved graph-stamped results readable. They must not grade as current legacy evidence.
4. Confirm `src/grading/evaluate.ts` imports `runSimulation` and does not import the graph engine.

Thresholds are unchanged. Activation still requires separate founder authorization.
