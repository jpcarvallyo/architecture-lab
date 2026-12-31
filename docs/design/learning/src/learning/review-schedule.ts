/** Days until a concept comes back. A right answer moves one step along, a miss goes back to the start. */
export const INTERVALS = [1, 4, 10, 30];

export interface ReviewState {
  /** Index into INTERVALS. */
  step: number;
  /** Local calendar day, YYYY-MM-DD. */
  dueOn: string;
}

export function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function after(today: Date, days: number): string {
  return dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
}

export function firstReview(today: Date): ReviewState {
  return { step: 0, dueOn: after(today, INTERVALS[0]) };
}

export function nextReview(current: ReviewState, remembered: boolean, today: Date): ReviewState {
  const step = remembered ? Math.min(current.step + 1, INTERVALS.length - 1) : 0;
  return { step, dueOn: after(today, INTERVALS[step]) };
}

export function isDue(review: ReviewState, today: Date): boolean {
  return review.dueOn <= dayKey(today);
}
