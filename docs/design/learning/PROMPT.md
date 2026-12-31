Build the first interactive concept lesson, backpressure, and the new concept library. The design is approved. Build it faithfully.

Read first, in this order:
1. docs/design/learning/SPEC.md: behavior, copy rules, saving and tests.
2. docs/design/learning/screens/*.png: how every step looks. All are desktop, dark or light, except 17 and 18.
3. docs/design/learning/reference/*.html: static markup for exact spacing and sizes. Read values from it. Do not import it or copy its inline styles.
4. docs/design/learning/src/learning/*: finished, tested logic and copy. Copy it into src/learning/ and use it. Do not rewrite the math or the wording.
5. The current concepts page and its content in the working tree, which may be newer than the spec.

If they disagree: existing app behavior first, then SPEC.md, then the screenshots.

DO NOT CHANGE
- src/simulation, src/grading, src/scenarios, src/ai, src/session, server, or the attempts database.
- Any interview restriction, score or existing data-testid.
- Any existing concept content. It moves into the Reference view; none of it is deleted.

RULES
- React, TypeScript, Tailwind, the existing UI components and theme tokens. No new dependencies, and no raw hex in components.
- Keep lesson state out of the main lab store. Use a small store or hook of its own.
- Make the lesson shell (steps, Explain, Apply, review) reusable, with the lab passed in. Do not build a general lesson engine or lessons for other concepts yet.
- Everything works by keyboard, focus is visible and moves to the new step's heading, and reduced motion is respected.
- No AI grading, streaks, points or badges.

WORK IN THREE PARTS, and stop after each for my review:
1. Tell me your plan and any conflict with the working tree. Then copy src/learning in and get its tests passing.
2. Build the lesson, with saving and the Reference view.
3. Build the library and reviews, then add the tests listed in the spec.

DONE MEANS, for each part:
- npm run lint, npm test, npm run build and npm run test:e2e pass, or match how they were before you started. Do not weaken a test. If one has to change, tell me which and why.
- You ran the app and compared it with the screenshots at 1440x920 and at 390px wide, in light and dark.
- You tell me what changed and anything you left out.

Work on a new branch, design/concept-lessons. Do not merge, push or deploy. Start with part 1.
