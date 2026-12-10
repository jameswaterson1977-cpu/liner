/** Pure scoring functions. Each returns points out of 100 unless stated. */

/**
 * Ordering score: exact positions are worth the most, and nearness earns the rest.
 * 60% of the points come from items in exactly the right place; 40% from how close every item is
 * (1 minus the total distance moved, relative to the worst possible).
 */
export function scoreOrder(player: string[], correct: string[]): { points: number; exact: number } {
  const n = correct.length;
  const exact = player.filter((k, i) => k === correct[i]).length;
  let distance = 0;
  correct.forEach((key, i) => {
    const j = player.indexOf(key);
    distance += Math.abs((j < 0 ? n : j) - i);
  });
  const worst = Math.floor((n * n) / 2);
  const closeness = worst ? 1 - Math.min(1, distance / worst) : 1;
  return { points: Math.round(100 * (0.6 * (exact / n) + 0.4 * closeness)), exact };
}

/** Date guess: full marks inside the correct range, falling to zero at `tolerance` days away. */
export function scoreWhen(guessTs: number, startTs: number, endTs: number, toleranceDays: number): { points: number; daysOff: number } {
  const daysOff = guessTs < startTs ? Math.ceil((startTs - guessTs) / 86400) : guessTs > endTs ? Math.ceil((guessTs - endTs) / 86400) : 0;
  return { points: Math.round(100 * Math.max(0, 1 - daysOff / toleranceDays)), daysOff };
}

export const whenTolerance = (spanDays: number): number => Math.min(900, Math.max(30, spanDays * 0.2));

/** Matching: 15 points per correct pair, plus up to 25 for finishing fast with every pair right. */
export function scoreMatch(correctPairs: number, total: number, seconds: number): number {
  const base = (correctPairs * 75) / total;
  const bonus = correctPairs === total ? Math.max(0, 25 * (1 - seconds / (total * 12))) : 0;
  return Math.round(base + bonus);
}

/** Clue games: start at 100, pay for each extra clue and each wrong guess. */
export function scoreClues(cluesShown: number, wrongGuesses: number, perClue = 12, perWrong = 8): number {
  return Math.max(10, 100 - perClue * (cluesShown - 1) - perWrong * wrongGuesses);
}
