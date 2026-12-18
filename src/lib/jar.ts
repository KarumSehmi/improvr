/**
 * The reward jar: a reason to stay off nicotine that isn't a punishment. Every clean day pays into a jar
 * towards a treat you've picked — what nicotine used to cost you a day, and more for days in a row (up to
 * double after a week). A slip never takes anything out: it only starts the bonus again.
 */
// .js endings so this can run on the server too.
import { fromNum, toNum, type DateKey } from './dates.js';
import type { DayLog, RewardJar } from './types.js';

/** Days in a row it takes to double what a clean day is worth. */
export const JAR_DOUBLE_AFTER = 7;

const pence = (n: number) => Math.round(n * 100) / 100;

/** What a clean day adds when it's the `run`th in a row: the daily amount, rising to double after a week. */
export function jarDayValue(perDay: number, run: number): number {
  const bonus = Math.min(Math.max(run - 1, 0), JAR_DOUBLE_AFTER) / JAR_DOUBLE_AFTER;
  return pence(perDay * (1 + bonus));
}

export interface JarState {
  /** In the jar now: everything paid in, minus treats already claimed. */
  total: number;
  /** Everything paid in so far. */
  earned: number;
  claimed: number;
  /** Clean days counted. */
  days: number;
  /** Clean days in a row (a day you didn't answer doesn't break it; a slip does). */
  run: number;
  /** What today has added (null until today is answered clean). */
  today: number | null;
  /** What the next clean day will add. */
  next: number;
  /** Towards the treat, 0–1. */
  progress: number;
  /** Enough in the jar for the treat. */
  ready: boolean;
}

export function jarState(jar: RewardJar, days: Record<DateKey, DayLog>, today: DateKey): JarState {
  let earned = 0;
  let count = 0;
  let run = 0;
  let todayValue: number | null = null;
  for (let n = toNum(jar.from), end = toNum(today); n <= end; n++) {
    const d = fromNum(n);
    const answer = days[d]?.avoid?.[jar.habitId];
    if (answer === 'clean') {
      run++;
      count++;
      const value = jarDayValue(jar.perDay, run);
      earned += value;
      if (d === today) todayValue = value;
    } else if (answer === 'slip') {
      run = 0;
    }
  }
  earned = pence(earned);
  const claimed = pence((jar.claims ?? []).reduce((sum, c) => sum + c.amount, 0));
  const total = pence(Math.max(0, earned - claimed));
  // Today not answered yet? Then today is the next one; otherwise it's tomorrow.
  const next = jarDayValue(jar.perDay, run + 1);
  return {
    total,
    earned,
    claimed,
    days: count,
    run,
    today: todayValue,
    next,
    progress: jar.price > 0 ? Math.min(1, total / jar.price) : 0,
    ready: jar.price > 0 && total >= jar.price,
  };
}

/** Roughly how many more clean days until the treat, at the current pace (null once you're there). */
export function daysToGo(jar: RewardJar, state: JarState): number | null {
  if (state.ready || jar.perDay <= 0) return null;
  let left = jar.price - state.total;
  let run = state.run;
  let n = 0;
  while (left > 0 && n < 3650) {
    run++;
    n++;
    left -= jarDayValue(jar.perDay, run);
  }
  return n;
}

/** '£4', '£4.50', '£12.35'. */
export function pounds(n: number): string {
  const v = pence(n);
  return `£${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/** A new jar from today (or the day given). */
export function newJar(habitId: string, goal: string, price: number, perDay: number, from: DateKey): RewardJar {
  return { habitId, goal: goal.trim(), price: Math.max(0, price), perDay: Math.max(0, pence(perDay)), from, claims: [] };
}
