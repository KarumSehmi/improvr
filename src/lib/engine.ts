/**
 * Pure logic: what's due, scores, streaks, fines, XP. No React, no storage — easy to test.
 */
// .js endings because this file also runs on the server (server/notify.ts).
import { BONUS, LEVEL_TITLES, WATER_TARGET, WORKOUTS, easyDays, habitsFor, sleepTargets, timeCounts, timeCredit, type Habit } from './config.js';
import { addDays, diffDays, fromNum, maxKey, toNum, weekday, weekStart, type DateKey } from './dates.js';
import type { AppData, DayLog, Settings } from './types.js';

// ---------------------------------------------------------------------------
// Breaks: life happens. Nothing is due, streaks pause, nothing counts against you.
// ---------------------------------------------------------------------------

/** Is this day inside a break you took (Settings → Take a break, or the weeks before a fresh start)? */
export function onBreak(settings: Pick<Settings, 'breaks'>, date: DateKey): boolean {
  return (settings.breaks ?? []).some((b) => date >= b.from && (b.to == null || date <= b.to));
}

/** The break you're on right now, if any. */
export function currentBreak(settings: Pick<Settings, 'breaks'>, today: DateKey) {
  return (settings.breaks ?? []).find((b) => today >= b.from && (b.to == null || today <= b.to)) ?? null;
}

/** Did you log anything at all on this day? That's all "logged" means: there's no locking in. */
export function hasAnswers(log: DayLog | undefined): boolean {
  if (!log) return false;
  const some = (o: Record<string, unknown> | undefined, ok: (v: unknown) => boolean) => !!o && Object.values(o).some(ok);
  return !!(
    log.closedAt ||
    log.dayOff ||
    log.mood ||
    log.note?.trim() ||
    (log.water ?? 0) > 0 ||
    (log.finMl ?? 0) > 0 ||
    (log.weight ?? 0) > 0 ||
    log.workouts?.length ||
    log.quest?.done ||
    some(log.done, (v) => v === true) ||
    some(log.times, Boolean) ||
    some(log.avoid, Boolean) ||
    some(log.missed, Boolean) ||
    some(log.skipped, Boolean) ||
    some(log.counts, (v) => (v as number) > 0) ||
    some(log.urges, (v) => (v as number) > 0) ||
    some(log.checkins, Boolean)
  );
}

// ---------------------------------------------------------------------------
// Chores: carry over every day until done
// ---------------------------------------------------------------------------

export interface ChoreDay {
  due: boolean;
  overdueDays: number;
  done: boolean;
  skipped: boolean;
  /** Reminders (weigh-ins): days since you last did it, null if never. */
  since?: number | null;
}

export interface ChoreTrack {
  byDate: Record<DateKey, ChoreDay>;
  /** Next due date after everything up to and including `until`. */
  nextDue: DateKey;
}

function weeklyAnchor(h: Habit, settings: Settings, wd: number, start: DateKey): DateKey {
  const custom = settings.anchors?.[h.id];
  if (custom && weekday(custom) === wd) return custom;
  return addDays(start, (wd - weekday(start) + 7) % 7);
}

function occurrenceOnOrAfter(anchor: DateKey, period: number, from: DateKey): DateKey {
  const n = Math.ceil(diffDays(from, anchor) / period);
  return addDays(anchor, n * period);
}

export function trackChore(h: Habit, data: AppData, until: DateKey): ChoreTrack {
  const { settings, days } = data;
  const s = h.schedule;
  if (!s) throw new Error(`${h.id} has no schedule`);
  const start = maxKey(settings.startDate, h.since ?? settings.startDate);

  /** When it first comes round if you start (or come back from a break) on this day. */
  let first: (from: DateKey) => DateKey;
  let advance: (doneOn: DateKey, due: DateKey) => DateKey;
  if ('every' in s) {
    // Room jobs every few days skip your easy days (football Monday, chilled Friday) and land on the next normal day.
    const easy = new Set(s.every > 1 && h.section === 'room' ? easyDays(settings) : []);
    const land = (d: DateKey) => {
      for (let i = 0; i < 7; i++) if (!easy.has(weekday(addDays(d, i)))) return addDays(d, i);
      return d;
    };
    first = (from) => land(addDays(from, s.offset ?? 0));
    advance = (doneOn) => land(addDays(doneOn, s.every));
  } else {
    const period = 7 * (s.everyWeeks ?? 1);
    const anchor = weeklyAnchor(h, settings, s.weekday, start);
    first = (from) => occurrenceOnOrAfter(anchor, period, from);
    // Doing it early covers the upcoming one; doing it late covers everything missed.
    advance = (doneOn, due) => occurrenceOnOrAfter(anchor, period, addDays(maxKey(doneOn, due), 1));
  }
  let nextDue = first(start);

  const byDate: Record<DateKey, ChoreDay> = {};
  let away = false;
  for (let n = toNum(start), end = toNum(until); n <= end; n++) {
    const d = fromNum(n);
    const log = days[d];
    if (onBreak(settings, d)) {
      // Nothing piles up while you're away: it starts again from the day you're back.
      const done = log?.done?.[h.id] === true;
      byDate[d] = { due: false, overdueDays: 0, done, skipped: false };
      if (done) nextDue = advance(d, nextDue);
      away = true;
      continue;
    }
    if (away && nextDue < d) nextDue = first(d);
    away = false;
    const due = nextDue <= d;
    const done = log?.done?.[h.id] === true;
    const skipped = !done && log?.skipped?.[h.id] === true;
    byDate[d] = { due, overdueDays: due ? diffDays(d, nextDue) : 0, done, skipped };
    if (done || skipped) nextDue = advance(d, nextDue);
  }
  return { byDate, nextDue };
}

// ---------------------------------------------------------------------------
// How often: daily habits can be set to every N days (e.g. finasteride every 3)
// ---------------------------------------------------------------------------

/** Kinds that can be set to "every N days". */
export const FLEXIBLE_KINDS = ['check', 'water', 'count', 'dose'] as const;

/** Every how many days a habit is due on `date` (1 = daily). */
export function everyOn(settings: Settings, habitId: string, date: DateKey): number {
  let every = 1;
  for (const p of settings.frequency?.[habitId] ?? []) if (p.from <= date) every = p.every;
  return every;
}

/** Due again once it's been `every` days since you last did it, and carries over until you do. */
function trackFrequency(h: Habit, data: AppData, until: DateKey): ChoreTrack {
  const start = maxKey(data.settings.startDate, h.since ?? data.settings.startDate);
  const byDate: Record<DateKey, ChoreDay> = {};
  let last: DateKey | null = null;
  let away = false;
  for (let n = toNum(start), end = toNum(until); n <= end; n++) {
    const d = fromNum(n);
    const every = everyOn(data.settings, h.id, d);
    const done = isDone(h, data.days[d]);
    if (onBreak(data.settings, d)) {
      if (every > 1) byDate[d] = { due: false, overdueDays: 0, done, skipped: false };
      if (done) last = d;
      away = true;
      continue;
    }
    // Back from a break: due today, not weeks overdue.
    if (away && last && diffDays(d, last) > every) last = addDays(d, -every);
    away = false;
    if (every > 1) {
      const gap = last ? diffDays(d, last) : null;
      const due = gap == null || gap >= every;
      byDate[d] = { due, overdueDays: due && gap != null ? gap - every : 0, done, skipped: false };
    }
    if (done) last = d;
  }
  const every = everyOn(data.settings, h.id, until);
  return { byDate, nextDue: last && every > 1 ? addDays(last, every) : until };
}

/** How many days after the last one a reminder habit shows up again: your "How often", or its default. */
export function remindEvery(h: Habit, settings: Settings, date: DateKey): number {
  return settings.frequency?.[h.id]?.length ? everyOn(settings, h.id, date) : (h.remindAfter ?? 7);
}

/** Shows up once it's been a while since you last did it (weigh-ins). A nudge, never a miss. */
function trackReminder(h: Habit, data: AppData, until: DateKey): ChoreTrack {
  const start = maxKey(data.settings.startDate, h.since ?? data.settings.startDate);
  const byDate: Record<DateKey, ChoreDay> = {};
  // The last one before tracking started still counts.
  let last: DateKey | null = null;
  for (const d of Object.keys(data.days)) if (d < start && isDone(h, data.days[d]) && (!last || d > last)) last = d;
  for (let n = toNum(start), end = toNum(until); n <= end; n++) {
    const d = fromNum(n);
    const done = isDone(h, data.days[d]);
    const since = last ? diffDays(d, last) : null;
    const due = !onBreak(data.settings, d) && (since == null || since >= remindEvery(h, data.settings, d));
    byDate[d] = { due, overdueDays: 0, done, skipped: false, since };
    if (done) last = d;
  }
  return { byDate, nextDue: last ? addDays(last, remindEvery(h, data.settings, until)) : until };
}

// ---------------------------------------------------------------------------
// Single day
// ---------------------------------------------------------------------------

export function isDone(h: Habit, log: DayLog | undefined): boolean {
  if (!log) return false;
  switch (h.kind) {
    case 'water':
      return (log.water ?? 0) >= (h.target ?? WATER_TARGET);
    case 'count':
      return (log.counts?.[h.id] ?? 0) >= Math.max(1, h.target ?? 1);
    case 'dose':
      return (log.finMl ?? 0) > 0;
    case 'avoid':
      return log.avoid?.[h.id] === 'clean';
    default: {
      const ticked = log.done?.[h.id];
      if (ticked != null) return ticked === true;
      // Weigh-in used to be a number; those days still count.
      return h.id === 'weigh' && (log.weight ?? 0) > 0;
    }
  }
}

export interface ItemEval {
  habit: Habit;
  /** Shown on this day's checklist. */
  visible: boolean;
  /** Counts towards the day's score. */
  required: boolean;
  done: boolean;
  skipped: boolean;
  overdueDays: number;
  /** Explicit "no": missed sleep/wake target, slipped past your allowance, or marked "didn't do it". */
  missed: boolean;
  /** Reminders (weigh-ins): days since you last did it before this day, null if never. */
  sinceLast?: number | null;
  /** Stay-clean habits with a weekly allowance: slips used this week so far. */
  allowance?: { used: number; limit: number; allowed: boolean };
  /**
   * How much it counts towards the day's score, 0–1. Usually all or nothing, but sleep and wake are graded
   * (half an hour late is still 75%) and water counts each bottle.
   */
  credit: number;
}

export interface DayEval {
  date: DateKey;
  log: DayLog | undefined;
  /** A day off, or a day inside a break: nothing's judged. */
  dayOff: boolean;
  /** Inside a break (Settings → Take a break). */
  paused: boolean;
  /** You wrapped the day up (optional). */
  closed: boolean;
  /** You logged anything at all (or took the day off). There's no deadline. */
  logged: boolean;
  items: ItemEval[];
  required: number;
  completed: number;
  /** 0–100, null on a day off. */
  pct: number | null;
  points: number;
  perfect: boolean;
  workoutCount: number;
  /** Went to the gym — the only thing that counts towards the weekly target. */
  gym: boolean;
  /** Check-ins done (morning, afternoon, evening). */
  checkins: number;
}

/** The sleep or wake time logged on a day: yours, or the Apple Watch's. */
function timeLogged(id: string, log: DayLog | undefined): string | undefined {
  return log?.times?.[id] ?? (id === 'sleep' ? log?.sleepAuto?.asleep : id === 'wake' ? log?.sleepAuto?.awake : undefined);
}

export function evaluateDay(date: DateKey, data: AppData, tracks: Record<string, ChoreTrack>, habits = habitsFor(data.settings)): DayEval {
  const log = data.days[date];
  const paused = onBreak(data.settings, date);
  const dayOff = !!log?.dayOff || paused;

  const items: ItemEval[] = habits.map((habit) => {
    if ((habit.since && date < habit.since) || habit.restDays?.includes(weekday(date))) {
      return { habit, visible: false, required: false, done: false, skipped: false, overdueDays: 0, missed: false, credit: 0 };
    }
    if (habit.kind === 'chore') {
      const cd = tracks[habit.id]?.byDate[date];
      const done = !!cd?.done;
      const skipped = !!cd?.skipped;
      const visible = !!cd && (cd.due || done || skipped);
      // Not done today still carries over to tomorrow.
      const missed = visible && !done && !skipped && log?.missed?.[habit.id] === true;
      return { habit, visible, required: visible && !skipped, done, skipped, overdueDays: cd?.overdueDays ?? 0, missed, credit: done ? 1 : 0 };
    }
    const done = isDone(habit, log);
    // Weigh-ins: only there once it's been a while, and never counted against you.
    if (habit.remindAfter) {
      const rd = tracks[habit.id]?.byDate[date];
      return { habit, visible: done || !!rd?.due, required: false, done, skipped: false, overdueDays: 0, missed: false, credit: done ? 1 : 0, sinceLast: rd?.since ?? null };
    }
    // A bonus: always there to tick, never counted against you.
    if (habit.optional) return { habit, visible: true, required: false, done, skipped: false, overdueDays: 0, missed: false, credit: done ? 1 : 0 };
    // Set to every few days: only shows when it's due (or done).
    const fd = tracks[habit.id]?.byDate[date];
    if (fd) {
      const visible = done || fd.due;
      const missed = visible && !done && log?.missed?.[habit.id] === true;
      return { habit, visible, required: visible, done, skipped: false, overdueDays: done ? 0 : fd.overdueDays, missed, credit: done ? 1 : 0 };
    }
    if (habit.kind === 'avoid') {
      const slipped = log?.avoid?.[habit.id] === 'slip';
      if (habit.weeklyLimit != null) {
        // e.g. one a week is fine; the second one counts as a slip.
        const used = slipsThisWeek(data, habit.id, date);
        const allowed = slipped && used <= habit.weeklyLimit;
        const ok = done || allowed;
        return { habit, visible: true, required: true, done: ok, skipped: false, overdueDays: 0, missed: slipped && !allowed, allowance: { used, limit: habit.weeklyLimit, allowed }, credit: ok ? 1 : 0 };
      }
      return { habit, visible: true, required: true, done, skipped: false, overdueDays: 0, missed: slipped, credit: done ? 1 : 0 };
    }
    if (habit.kind === 'time') {
      // Graded, not pass or fail: on target is full marks, and every minute earlier counts. Up to an hour late is "done".
      // A logged time decides it; a plain yes or no without one is taken as it is.
      const time = timeLogged(habit.id, log);
      const targets = sleepTargets(data.settings, date);
      const hit = time ? timeCounts(habit.id, time, targets) : done;
      const credit = time ? timeCredit(habit.id, time, targets) : hit ? 1 : 0;
      const missed = !hit && (log?.done?.[habit.id] === false || log?.missed?.[habit.id] === true || !!time);
      return { habit, visible: true, required: true, done: hit, skipped: false, overdueDays: 0, missed, credit };
    }
    // Only an honest "no" is a miss ("didn't do it"). Unticking something isn't.
    const missed = !done && log?.missed?.[habit.id] === true;
    // Water and counts get credit for each one on the way.
    const amount = habit.kind === 'water' ? (log?.water ?? 0) : habit.kind === 'count' ? (log?.counts?.[habit.id] ?? 0) : null;
    const target = Math.max(1, habit.target ?? (habit.kind === 'water' ? WATER_TARGET : 1));
    const credit = done ? 1 : amount != null ? Math.min(1, amount / target) : 0;
    return { habit, visible: true, required: true, done, skipped: false, overdueDays: 0, missed, credit };
  });

  const req = items.filter((i) => i.required);
  const required = dayOff ? 0 : req.length;
  const completed = dayOff ? 0 : req.filter((i) => i.done).length;
  const credit = req.reduce((sum, i) => sum + i.credit, 0);
  const pct = dayOff ? null : required === 0 ? 100 : Math.round((credit / required) * 100);
  const closed = !!log?.closedAt;
  const logged = dayOff || hasAnswers(log);
  const perfect = !dayOff && required > 0 && completed === required;

  const workouts = new Set(log?.workouts ?? []);
  // A slip inside your allowance keeps the streak alive but doesn't earn XP. Sleep and wake earn their share.
  let points = items.reduce((sum, i) => sum + (i.allowance?.allowed ? 0 : i.habit.kind === 'time' ? Math.round(i.habit.points * i.credit) : i.done ? i.habit.points : 0), 0);
  for (const n of Object.values(log?.urges ?? {})) points += BONUS.urge * Math.min(n, BONUS.urgeCap);
  points += WORKOUTS.reduce((sum, w) => sum + (workouts.has(w.id) ? w.points : 0), 0);
  if (logged && !paused) points += BONUS.logged;
  if (perfect) points += BONUS.perfectDay;
  const checkins = Object.keys(log?.checkins ?? {}).length;
  points += checkins * BONUS.checkin + (checkins >= 3 ? BONUS.allCheckins : 0);
  if (log?.quest?.done) points += BONUS.quest;
  if (data.spending?.[date]) points += BONUS.budget;
  points += log?.chest ?? 0;

  return { date, log, dayOff, paused, closed, logged, items, required, completed, pct, points, perfect, workoutCount: workouts.size, gym: workouts.has('gym'), checkins };
}

/** Slip days for a habit from Monday up to and including `date`. */
export function slipsThisWeek(data: Pick<AppData, 'days'>, habitId: string, date: DateKey): number {
  let n = 0;
  for (let d = weekStart(date); d <= date; d = addDays(d, 1)) if (data.days[d]?.avoid?.[habitId] === 'slip') n++;
  return n;
}

export function grade(pct: number | null): { letter: string; color: string } {
  if (pct == null) return { letter: '😌', color: 'blue' };
  if (pct >= 100) return { letter: 'S', color: 'yellow' };
  if (pct >= 85) return { letter: 'A', color: 'teal' };
  if (pct >= 70) return { letter: 'B', color: 'green' };
  if (pct >= 50) return { letter: 'C', color: 'lime' };
  if (pct >= 30) return { letter: 'D', color: 'orange' };
  return { letter: 'F', color: 'red' };
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

export type Outcome = 'success' | 'fail' | 'neutral';

export interface Streak {
  current: number;
  best: number;
  /** Forgiving streaks: the last day that counted was a miss. One more and it's gone (never miss twice). */
  missedLast?: boolean;
}

/**
 * Days in a row, skipping neutral days. With `forgive`, one miss doesn't end it: only two in a row do
 * ("never miss twice"). The missed day just doesn't add to it. A `hard` miss (a slip) always ends it.
 */
export function runStreak(outcomes: Outcome[], forgive = false, hard?: boolean[]): Streak {
  let best = 0;
  let run = 0;
  let missed = false;
  outcomes.forEach((o, i) => {
    if (o === 'success') {
      best = Math.max(best, ++run);
      missed = false;
    } else if (o === 'fail') {
      if (!forgive || missed || run === 0 || hard?.[i]) run = 0;
      missed = true;
    }
  });
  return forgive ? { current: run, best, missedLast: missed && run > 0 } : { current: run, best };
}

/**
 * A day is "open" until its logging deadline (midnight at the end of the next day) passes —
 * nothing counts against you before then. Equivalent to `now < logDeadline(date)`.
 */
export function isOpen(date: DateKey, today: DateKey): boolean {
  return diffDays(today, date) < 2;
}

/**
 * Due the day before `date` and not done: miss it on `date` too and the streak ends ("never miss twice").
 * Only for a streak worth keeping.
 */
export function missedYesterday(summary: Summary, habitId: string, date: DateKey): boolean {
  const y = summary.evalByDate[addDays(date, -1)];
  const item = y?.items.find((i) => i.habit.id === habitId);
  return !!item && item.required && !item.done && !item.skipped && !y.dayOff && (summary.habitStreaks[habitId]?.current ?? 0) > 0;
}

export function habitOutcome(item: ItemEval, e: DayEval, open: boolean): Outcome {
  if (item.done) return 'success';
  if (item.missed) return 'fail';
  if (!item.required) return 'neutral';
  return open || e.dayOff ? 'neutral' : 'fail';
}

export function logOutcome(e: DayEval, open: boolean): Outcome {
  if (e.paused) return 'neutral';
  if (e.logged) return 'success';
  return open ? 'neutral' : 'fail';
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

export interface LevelInfo {
  level: number;
  title: string;
  into: number;
  need: number;
}

/**
 * Each level costs 1,300 XP more than the last (1,000 for level 2), so GOAT (level 13) is 97,800 XP:
 * a bit over a year of solid days (~250 XP) and about 9 months of near-perfect ones (~370 XP).
 */
const LEVEL_BASE = 1000;
const LEVEL_STEP = 1300;

export function levelFor(xp: number): LevelInfo {
  let level = 1;
  let need = LEVEL_BASE;
  let rem = Math.max(0, xp);
  while (rem >= need) {
    rem -= need;
    level++;
    need = LEVEL_BASE + LEVEL_STEP * (level - 1);
  }
  return { level, title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)], into: rem, need };
}

// ---------------------------------------------------------------------------
// Everything at once
// ---------------------------------------------------------------------------

export interface WeekTraining {
  start: DateKey;
  sessions: number;
  outcome: Outcome;
}

export interface Summary {
  today: DateKey;
  settings: Settings;
  habits: Habit[];
  tracks: Record<string, ChoreTrack>;
  evals: DayEval[];
  evalByDate: Record<DateKey, DayEval>;
  habitStreaks: Record<string, Streak>;
  logStreak: Streak;
  trainingStreak: Streak;
  weeks: WeekTraining[];
  totalXp: number;
  level: LevelInfo;
  /** Slips on stay-clean habits you've put a fine on (off unless you switch it on), oldest first. */
  slipFines: SlipFine[];
  fineTotal: number;
  paid: number;
  owed: number;
  /** Recent days (today and yesterday) with nothing logged yet. */
  openUnlogged: DateKey[];
}

export function summarize(data: AppData, today: DateKey): Summary {
  const start = data.settings.startDate;
  const until = maxKey(today, start);
  const habits = habitsFor(data.settings);
  const tracks: Record<string, ChoreTrack> = {};
  for (const h of habits) {
    if (h.kind === 'chore') tracks[h.id] = trackChore(h, data, until);
    else if (h.remindAfter) tracks[h.id] = trackReminder(h, data, until);
    else if (data.settings.frequency?.[h.id]?.length && (FLEXIBLE_KINDS as readonly string[]).includes(h.kind)) tracks[h.id] = trackFrequency(h, data, until);
  }

  const evals: DayEval[] = [];
  if (start <= today) {
    for (let n = toNum(start), end = toNum(today); n <= end; n++) evals.push(evaluateDay(fromNum(n), data, tracks, habits));
  }
  const evalByDate = Object.fromEntries(evals.map((e) => [e.date, e]));
  const openFlags = evals.map((e) => isOpen(e.date, today));

  // Streaks forgive one miss: only two in a row break them. A slip on a stay-clean habit isn't a miss, though:
  // it starts the count again, so "days nicotine-free" means just that.
  const habitStreaks: Record<string, Streak> = {};
  habits.forEach((h, idx) => {
    habitStreaks[h.id] = runStreak(
      evals.map((e, i) => {
        const item = e.items[idx];
        // A bonus streak is still days in a row: a finished day without it counts as a miss (but not against your score).
        if (h.optional && item.visible && !item.done && !openFlags[i] && !e.dayOff) return 'fail';
        return habitOutcome(item, e, openFlags[i]);
      }),
      true,
      h.kind === 'avoid' ? evals.map((e) => e.items[idx].missed && e.log?.avoid?.[h.id] === 'slip') : undefined,
    );
  });
  const logStreak = runStreak(
    evals.map((e, i) => logOutcome(e, openFlags[i])),
    true,
  );

  // Training: X gym sessions per Mon–Sun week. The 15 min workout and football are extra.
  const target = data.settings.workoutTarget;
  const weeks: WeekTraining[] = [];
  if (evals.length) {
    const byWeek = new Map<DateKey, number>();
    for (const e of evals) {
      const w = weekStart(e.date);
      byWeek.set(w, (byWeek.get(w) ?? 0) + (e.gym ? 1 : 0));
    }
    const current = weekStart(today);
    const pausedWeeks = new Set(evals.filter((e) => e.paused).map((e) => weekStart(e.date)));
    for (const [w, sessions] of byWeek) {
      let outcome: Outcome = sessions >= target ? 'success' : 'fail';
      // The current week isn't over, a first week that started mid-week isn't fair to judge, and nor is a week with a break in it.
      if (outcome === 'fail' && (w === current || w < start || pausedWeeks.has(w))) outcome = 'neutral';
      weeks.push({ start: w, sessions, outcome });
    }
  }
  const trainingStreak = runStreak(
    weeks.map((w) => w.outcome),
    true,
  );

  const totalXp = evals.reduce((s, e) => s + e.points, 0);
  const slipFines = evals.flatMap((e) => finedSlips(e, data.settings));
  const fineTotal = slipFines.reduce((sum, f) => sum + f.amount, 0);
  const paid = Object.values(data.payments).reduce((s, p) => s + p.amount, 0);
  const openUnlogged = evals.filter((e, i) => openFlags[i] && !e.logged).map((e) => e.date);

  return {
    today,
    settings: data.settings,
    habits,
    tracks,
    evals,
    evalByDate,
    habitStreaks,
    logStreak,
    trainingStreak,
    weeks,
    totalXp,
    level: levelFor(totalXp),
    slipFines,
    fineTotal,
    paid,
    owed: Math.max(0, fineTotal - paid),
    openUnlogged,
  };
}

export interface SlipFine {
  date: DateKey;
  habit: Habit;
  amount: number;
}

/**
 * What a slip on this habit costs on this date (0 = nothing). Slips inside a weekly allowance are free,
 * and so is anything before the fine was turned on. A day off doesn't excuse one: slips you log still count.
 */
export function slipFineAmount(settings: Pick<Settings, 'slipFines'>, habitId: string, date: DateKey): number {
  const rule = settings.slipFines?.[habitId];
  return rule && rule.amount > 0 && date >= rule.from ? rule.amount : 0;
}

/** Stay-clean habits that cost a fine for every slip, with the amount (e.g. £5 a nicotine slip). */
export function slipFineRules(habits: Habit[], settings: Pick<Settings, 'slipFines'>): { habit: Habit; amount: number }[] {
  return habits.flatMap((habit) => {
    const amount = habit.kind === 'avoid' ? (settings.slipFines?.[habit.id]?.amount ?? 0) : 0;
    return amount > 0 ? [{ habit, amount }] : [];
  });
}

/** What the slip logged on this date costs, once any weekly allowance is used up (0 = free). Read after logging it. */
export function slipCost(data: Pick<AppData, 'days' | 'settings'>, h: Habit, date: DateKey): number {
  const amount = slipFineAmount(data.settings, h.id, date);
  if (!amount) return 0;
  if (h.weeklyLimit != null && slipsThisWeek(data, h.id, date) <= h.weeklyLimit) return 0;
  return amount;
}

/** The fined slips logged on one day (never on a break). */
export function finedSlips(e: DayEval, settings: Pick<Settings, 'slipFines'>): SlipFine[] {
  const out: SlipFine[] = [];
  if (e.paused) return out;
  for (const i of e.items) {
    if (i.habit.kind !== 'avoid' || !i.missed) continue;
    const amount = slipFineAmount(settings, i.habit.id, e.date);
    if (amount) out.push({ date: e.date, habit: i.habit, amount });
  }
  return out;
}

/** One day off per Mon–Sun week. Returns the day already used this week, if any. */
export function dayOffUsedInWeek(days: Record<DateKey, DayLog>, date: DateKey): DateKey | null {
  const ws = weekStart(date);
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    if (d !== date && days[d]?.dayOff) return d;
  }
  return null;
}

export interface SlipStats {
  habit: Habit;
  slips7: number;
  slips30: number;
  slipsAll: number;
  cleanDays: number;
  daysSinceSlip: number | null;
  lastSlip: DateKey | null;
  urges7: number;
  urgesPrev7: number;
  urgesAll: number;
  /** £ not spent: clean days × what it cost per day (null if you haven't set a cost). */
  saved: number | null;
  savedSinceSlip: number | null;
}

export function slipStats(summary: Summary): SlipStats[] {
  const { evals, today } = summary;
  return summary.habits.filter((h) => h.kind === 'avoid').map((habit) => {
    let slips7 = 0;
    let slips30 = 0;
    let slipsAll = 0;
    let cleanDays = 0;
    let cleanSinceSlip = 0;
    let urges7 = 0;
    let urgesPrev7 = 0;
    let urgesAll = 0;
    let lastSlip: DateKey | null = null;
    for (const e of evals) {
      const a = e.log?.avoid?.[habit.id];
      const u = e.log?.urges?.[habit.id] ?? 0;
      const ago = diffDays(today, e.date);
      urgesAll += u;
      if (ago < 7) urges7 += u;
      else if (ago < 14) urgesPrev7 += u;
      if (a === 'clean') {
        cleanDays++;
        cleanSinceSlip++;
      }
      if (a !== 'slip') continue;
      cleanSinceSlip = 0;
      slipsAll++;
      lastSlip = e.date;
      if (ago < 7) slips7++;
      if (ago < 30) slips30++;
    }
    const perDay = (summary.settings.costPerWeek?.[habit.id] ?? 0) / 7;
    return {
      habit,
      slips7,
      slips30,
      slipsAll,
      cleanDays,
      lastSlip,
      daysSinceSlip: lastSlip ? diffDays(today, lastSlip) : null,
      urges7,
      urgesPrev7,
      urgesAll,
      saved: perDay > 0 ? Math.round(cleanDays * perDay) : null,
      savedSinceSlip: perDay > 0 ? Math.round(cleanSinceSlip * perDay) : null,
    };
  });
}

/** Total £ saved across every stay-clean habit you've given a cost to (null if none set). */
export function totalSaved(summary: Summary): number | null {
  const list = slipStats(summary).filter((s) => s.saved != null);
  return list.length ? list.reduce((sum, s) => sum + (s.saved ?? 0), 0) : null;
}

/** Longest run of days actually answered "Clean" (allowances and days off don't extend it). */
export function cleanBest(summary: Summary, habitId: string): number | null {
  if (!summary.habits.some((h) => h.id === habitId)) return null;
  let best = 0;
  let run = 0;
  for (const e of summary.evals) {
    const a = e.log?.avoid?.[habitId];
    if (a === 'clean') best = Math.max(best, ++run);
    else if (a === 'slip' || (!e.dayOff && !isOpen(e.date, summary.today))) run = 0;
  }
  return best;
}

/** Completion % for a habit over the last `n` days (only days it was required, excluding days off). */
export function completionRate(summary: Summary, habitId: string, n: number): number | null {
  const idx = summary.habits.findIndex((h) => h.id === habitId);
  if (idx < 0) return null;
  let req = 0;
  let done = 0;
  for (const e of summary.evals.slice(-n)) {
    if (e.dayOff) continue;
    const it = e.items[idx];
    // Bonuses count every day they were on offer, so the % is how often you did it.
    if (!it.required && !it.done && !(it.habit.optional && it.visible)) continue;
    req++;
    if (it.done) done++;
  }
  return req ? Math.round((done / req) * 100) : null;
}

// ---------------------------------------------------------------------------
// Weeks
// ---------------------------------------------------------------------------

export interface HabitRate {
  habit: Habit;
  done: number;
  required: number;
  rate: number;
}

export interface WeekStats {
  start: DateKey;
  /** Days of this week that have been tracked so far. */
  days: number;
  logged: number;
  perfect: number;
  daysOff: number;
  avgPct: number | null;
  xp: number;
  sessions: number;
  slips: Record<string, number>;
  moodAvg: number | null;
  rates: HabitRate[];
}

/** Completion per habit over a set of days (days off excluded). Bonuses aren't judged, so they're left out. */
export function habitRates(summary: Summary, evals: DayEval[]): HabitRate[] {
  return summary.habits
    .map((habit, idx) => {
      let done = 0;
      let required = 0;
      for (const e of evals) {
        if (e.dayOff) continue;
        const it = e.items[idx];
        if (!it?.required && !it?.done) continue;
        required++;
        if (it.done) done++;
      }
      return { habit, done, required, rate: required ? done / required : 0 };
    })
    .filter((r) => !r.habit.optional);
}

/** Stats for the Mon–Sun week starting `start`, optionally only up to `until` (for like-for-like comparisons). */
export function weekStats(summary: Summary, start: DateKey, until?: DateKey): WeekStats {
  const end = until && until < addDays(start, 6) ? until : addDays(start, 6);
  const evals = summary.evals.filter((e) => e.date >= start && e.date <= end);
  const scored = evals.filter((e) => e.pct != null);
  const moods = evals.filter((e) => e.log?.mood).map((e) => e.log!.mood as number);
  const slips: Record<string, number> = {};
  for (const h of summary.habits) if (h.kind === 'avoid') slips[h.id] = evals.filter((e) => e.log?.avoid?.[h.id] === 'slip').length;
  return {
    start,
    days: evals.length,
    logged: evals.filter((e) => e.logged && !e.paused).length,
    perfect: evals.filter((e) => e.perfect).length,
    daysOff: evals.filter((e) => e.dayOff).length,
    avgPct: scored.length ? Math.round(scored.reduce((s, e) => s + (e.pct ?? 0), 0) / scored.length) : null,
    xp: evals.reduce((s, e) => s + e.points, 0),
    sessions: evals.filter((e) => e.gym).length,
    slips,
    moodAvg: moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
    rates: habitRates(summary, evals),
  };
}
