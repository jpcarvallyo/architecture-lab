# Concept lessons: build spec

The first lesson is backpressure. The other 17 concepts keep their current page until each gets a lesson of its own.

## What changes and what stays

- The Concepts page becomes the library in `15-library`.
- Backpressure opens its lesson. Every other concept opens the page it has today.
- The current backpressure page becomes the lesson's Reference view. **Keep all of its existing content**, including the diagram, When to use it, the concrete example and related concepts. `13-reference` is a shortened mockup: use its layout, not its cuts. Add its "How to size the limit" section at the top.
- The screens show the older logo. Use whichever logo the app has now.
- Review dates in the library screen are samples.

## Ready-made code

Copy `src/learning/*` from this kit into `src/learning/`. It has no React or styling in it, and its tests pass against `main` at `99af799`.

| File | Holds |
|---|---|
| `queue-model.ts` | The lesson's math, wait formatting, the explanation line, and which fix was found |
| `backpressure-lesson.ts` | All lesson copy, key ideas, review questions and the Apply options |
| `review-schedule.ts` | When a concept comes back |
| `concept-questions.ts` | Library order and the question for each concept |
| `learning.test.ts` | Tests for all of it |

If the concept ids in the working tree differ, update `concept-questions.ts` to match the app, not the other way round.

This queue model is a teaching model. Keep it separate from `src/simulation` and keep the line "A simplified teaching model, not a simulation-engine result."

## Lesson page

Desktop: instructions on the left (about 340 px), lab on the right (about 2.1 times as wide), 56 px gap, page width up to 1360 px. The lab stays in place through the first three steps, so only the left side changes.

Header: track, concept name, five steps, and a Reference button. A step is available once reached, and going back never clears anything.

| Step | Screens | Behavior |
|---|---|---|
| Predict | `01`, `02` | The person draws on the chart. Show nothing that gives the answer away. Run it appears once there is a guess |
| Watch | `03`, `04` | 60 simulated seconds play in about 4 real seconds. The guess stays as a dashed line. The explanation and next button appear at the end |
| Fix | `05` to `08` | Every control recalculates at once. Remember each fix once found. One fix is enough to continue |
| Explain | `09`, `10`, `14` | At least 40 characters before the check. Then the four ideas appear as an honest self-check |
| Apply | `11`, `12` | Any option can be picked, in any order. Each shows its reply. The ending appears after the right one, and finishing sets the first review |

### Drawing the guess

- Use Pointer Events with pointer capture. Store 61 values, one per second, from 0 to 150 s.
- Fill the values between pointer samples, and carry the last value to the right edge on the first stroke. A later stroke edits only what it passes over.
- `touch-action: none` on the chart during Predict only, so the page scrolls normally in every other step.
- The three shape buttons are the keyboard and screen reader way to make a guess. Levels: Stays low is flat at 4 s, Levels off approaches 40 s, Keeps climbing reaches 60 s.
- With reduced motion on, skip the playback and show the end.

### Lab

- Ten queue slots. With no limit, one slot is 1,000 jobs. With a limit, one slot is a tenth of it.
- `load` color only while the longest wait is over 2 seconds. A full queue that meets the goal is neutral.
- The guess line uses the blue `proposal` token.
- In Fix, the vertical scale is the larger of 4 s and 1.2 times the longest wait, with the 2 second goal dashed.
- Give the chart a text description with the longest wait, and announce the explanation line politely when settings change.

### Explain

- No AI grading and no automatic scoring. Do not send the text anywhere.
- Never show the key ideas before the person asks to check.
- Save the text and ticks on this device.

### Phone, under 640 px

`17` and `18`. Stack the diagram with arrows pointing down. Put Run it below the chart, not above it as the screenshot shows. Fix controls come before the lab.

## Library

- One row per concept: the question first, the name under it, status at the right. Two columns on desktop, one on a phone.
- Status: `Due today`, `Back on Jan 4`, `New` for a lesson not finished, and `Reference` for a concept with no lesson yet. The screen shows `New` for those; do not copy that.
- The review area at the top appears only when something is due, and its heading counts what is due. Otherwise the page starts with the heading `Concepts`.
- Review: question, answer box, Show the answer, then I had it or Not quite. Use `nextReview`. Move to the next one due, if any.
- Pick the question for an unticked or missed idea first, then the one asked least recently.
- An overdue concept counts as due today. Never show a streak or a count of missed days.

## Saving

Store lesson progress in its own IndexedDB database, named `architecture-lab-learning`, using the existing `idb` package. Do not change the attempts database, its version or its write queue. Per concept: furthest step, guess, fixes found, explanation text, ticked ideas, review state, and the last time each idea was asked. If storage is unavailable, the lesson still works for the session.

## Links and interview rules

- Use it in Document processing opens that scenario the way the dashboard does, in tutor mode. If a locked interview is active, the existing rules apply: show the current locked notice instead of starting anything.
- Leave access to Concepts during a locked interview as it is today.
- Lessons never write to an attempt, change its assistance level or affect a score.

## Tests to add

- The whole lesson by mouse, and again by keyboard using a shape button.
- Reload in the middle keeps the step, guess and text.
- Finishing makes the concept due tomorrow, and it shows as due when the clock moves forward.
- With a locked interview, the scenario link does not start a new attempt.
- Every concept still opens, and no existing Reference content is missing.
