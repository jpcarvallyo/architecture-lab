You are implementing an approved UI redesign of Architecture Lab in this repository. The design is done. Your job is to build it faithfully without changing how the app works.

## Read first
1. `docs/design/SPEC.md`: the source of truth for behavior, data mapping and test hooks.
2. `docs/design/screens/*.png`: the source of truth for appearance.
3. `docs/design/theme.css`: colors, radius and mono font, mapped to our shadcn tokens.
4. `docs/design/reference/*.html`: static markup for exact spacing and sizes. Read it for values. Do not copy its inline styles or import it.
5. `docs/design/brand/`: the logo component, favicon set and `index.html` tags. Use them as they are; do not redraw the mark.
6. The current `src/ui`, `src/store/lab-store.ts` and `e2e`.

If they disagree, the order is: existing functional behavior, then SPEC.md, then the screenshots. The working tree may be newer than the commit named in the spec.

## Do not change
- `src/simulation`, `src/grading`, `src/scenarios`, `src/ai/policy.ts`, `src/ai/interview-guard.ts`, `src/session`, `src/persistence` or `server`.
- Any simulation number, score, authorization rule or interview restriction.
- Local-first and offline behavior.
- The meaning of an existing store action. You may add session state and the one new action named in the spec.

Do not merge, deploy or push. Do not start the graph simulation engine. Do not show anything that implies it exists.

## Rules
- React, TypeScript, Tailwind v4, the existing `src/components/ui` components, React Flow and Zustand. The only new dependency is `@fontsource-variable/geist-mono`.
- Use theme tokens, never raw hex, in components. `load`, `fail` and `proposal` appear only when something needs attention.
- Put derived logic (requirement verdicts, outcome text, staleness, progress step, node display) in pure functions with unit tests, not in JSX.
- Every number on screen comes from the engine, the design or the scenario. If the data does not exist, leave the element out and tell me. Never invent a value.
- Everything works by keyboard, focus is visible, text meets 4.5:1, state is never color alone, and `prefers-reduced-motion` is respected.
- Do not weaken a test to make it pass. If a layout change truly requires editing an e2e test, change only the selector or step, and list it with the reason.

## Phases
Work on a new branch, `design/workspace-redesign`. Stop at the end of each phase and wait for me.

0. **Plan.** Change nothing. Run the checks below for a baseline. Tell me what differs between the working tree and the spec, which files you will touch, and any conflict you see.
1. **Foundation.** Logo and icons, theme, mono font, `LabNode`, edges and zoom levels. Matches `01`, `01b`, `09`, `11`.
2. **Workspace.** Top bar, layout, brief with verdicts, evidence dock, anchored inspector, run all, stale evidence, catalog. Matches `01` to `05`.
3. **Modes and pages.** Companion styling, interview, assessment, home. Matches `06` to `08`.
4. **Proposals.** Propose the data contract and wait for approval before writing code.

## Done means, for each phase
- `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e` pass, or match the baseline with every difference explained.
- You ran the app and compared it with the screenshots at 1440×900 in both themes, and checked 1024 px and 390 px widths.
- The fixtures in `docs/design/fixtures` give the results listed in the spec.
- You report what changed, what you left out and why, and any test you edited.

Start with phase 0.
