# Adding a scenario

Scenarios are TypeScript objects in `src/scenarios/catalog.ts` that satisfy `Scenario` in `src/scenarios/types.ts`.

1. Add a new object with `schemaVersion: 1`, a stable `id`, track, difficulty, requirements, base workload, public tests, and hidden tests.
2. Keep hidden tests out of the assistant context. The assistant receives public requirements only.
3. Express pass/fail with simulation metric checks and optional architecture checks. Prefer metrics so more than one design can pass.
4. Add the object to `SCENARIOS`.
5. Run `npm test` and exercise the scenario in the workspace.

Do not put a single ideal graph in the candidate-facing requirements. `referenceOutline` is shown only after submission.
