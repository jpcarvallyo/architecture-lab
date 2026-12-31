import { BACKPRESSURE } from "../../learning/backpressure-lesson";
import { hasGuess } from "../../learning/guess";
import { formatWait, runQueue, START } from "../../learning/queue-model";

const LIMIT_IDEA = "limit-sets-wait";
const SIZE_LIMIT_SENTENCE = "It will start with how to size the limit, which you left out.";
const UNTICKED_SENTENCE = "It will start with an idea you left unticked.";
const NO_GUESS_HEADING = "The wait passes two minutes.";

export function endingReviewSentence(tickedIdeas: string[]): string | null {
  const firstUnticked = BACKPRESSURE.ideas.find((idea) => !tickedIdeas.includes(idea.id));
  if (!firstUnticked) return null;
  if (firstUnticked.id === LIMIT_IDEA) return SIZE_LIMIT_SENTENCE;
  return UNTICKED_SENTENCE;
}

export function watchDoneCopy(guess: number[] | null): { heading: string; guessSentence: string | null } {
  if (!hasGuess(guess)) {
    return { heading: NO_GUESS_HEADING, guessSentence: null };
  }
  const guessed = guess[60] ?? 0;
  return {
    heading: guessed >= 105 ? BACKPRESSURE.watch.guessedClose : BACKPRESSURE.watch.guessedLow,
    guessSentence: `You guessed ${formatWait(guessed)}. After one minute, a new job waits ${formatWait(runQueue(START).longestWait)}, and it’s still climbing.`,
  };
}
