/**
 * Every change you can make from a tap: ticking habits off (one or many), answering the honest
 * questions, to-dos, and editing your habits. Today, Quick log, Wrap up and the habit sheet all
 * go through here so they behave the same.
 */
import { notifications } from '@mantine/notifications';
import { floatXp, notifyUndo } from './feedback';
import { burst, fireworks, pop } from './celebrate';
import { BONUS, CHECKINS, WATER_TARGET, WORKOUTS, allHabits, sleepTargets, timeCounts, timeCredit, type CheckinId, type ChoreSchedule, type Habit, type HabitEdit } from './config';
import { logUrge } from './cravings';
import { sound } from './sound';
import type { DayLog, Settings, Todo, WorkoutType } from './types';
import type { DateKey } from './dates';
import { addDays, dateKey } from './dates';
import { everyOn, slipCost } from './engine';
import { newId, removeItem, setDay, updateDay, updateSettings, upsert, useApp } from './store';

type At = { clientX: number; clientY: number } | undefined;

// ---------------------------------------------------------------------------
// One habit
// ---------------------------------------------------------------------------

/** How many make a water / count habit done. */
export const targetOf = (h: Habit) => Math.max(1, h.target ?? (h.kind === 'water' ? WATER_TARGET : 1));

/** Change a day's log so the habit is done (or not). Mutates `l`. */
export function applyDone(l: DayLog, h: Habit, done: boolean, settings: Settings) {
  const id = h.id;
  if (l.missed?.[id]) delete l.missed[id];
  switch (h.kind) {
    case 'avoid': {
      const avoid = { ...l.avoid };
      if (done) avoid[id] = 'clean';
      else delete avoid[id];
      l.avoid = avoid;
      return;
    }
    case 'dose':
      l.finMl = done ? (l.finMl || settings.finTargetMl) : null;
      return;
    case 'water':
      l.water = done ? Math.max(l.water ?? 0, targetOf(h)) : 0;
      return;
    case 'count':
      l.counts = { ...l.counts, [id]: done ? Math.max(l.counts?.[id] ?? 0, targetOf(h)) : 0 };
      return;
    case 'time': {
      // Sleep / wake: "yes" (a time already logged on target stays), or back to unanswered.
      const kept = done && l.done?.[id] === true;
      l.done = { ...l.done, [id]: done ? true : undefined } as Record<string, boolean>;
      if (l.times && !kept) delete l.times[id];
      return;
    }
    default:
      l.done = { ...l.done, [id]: done };
      if (l.skipped) delete l.skipped[id];
  }
}

/** Tick a habit off for a day (or untick it). */
export function setDone(date: DateKey, h: Habit, done: boolean, e?: At) {
  const { settings } = useApp.getState();
  updateDay(date, (l) => applyDone(l, h, done, settings));
  if (done) {
    pop(e);
    floatXp(e, `+${h.points}`);
  }
}

/** Weigh in, with the number if you want to keep track of it (kg, to one decimal). */
export function logWeight(date: DateKey, kg: number | null, e?: At) {
  const { days, settings } = useApp.getState();
  const before = days[date]?.done?.weigh === true;
  updateDay(date, (l) => {
    if (kg != null && kg > 0) l.weight = Math.round(kg * 10) / 10;
    l.done = { ...l.done, weigh: true };
    if (l.missed) delete l.missed.weigh;
  });
  if (!before) {
    pop(e);
    floatXp(e, `+${allHabits(settings).find((h) => h.id === 'weigh')?.points ?? 10}`);
  }
}

/** Your weights over time, oldest first. */
export function weightHistory(days: Record<DateKey, DayLog>): { date: DateKey; kg: number }[] {
  return Object.keys(days)
    .filter((d) => (days[d].weight ?? 0) > 0)
    .sort()
    .map((d) => ({ date: d, kg: days[d].weight! }));
}

/** Water and count habits: one more (or one fewer). Returns the new amount. */
export function bump(date: DateKey, h: Habit, delta: number, e?: At): number {
  const log = useApp.getState().days[date];
  const before = h.kind === 'water' ? (log?.water ?? 0) : (log?.counts?.[h.id] ?? 0);
  const next = Math.max(0, before + delta);
  updateDay(date, (l) => {
    if (h.kind === 'water') l.water = next;
    else l.counts = { ...l.counts, [h.id]: next };
    if (l.missed) delete l.missed[h.id];
  });
  if (delta > 0) {
    pop(e);
    if (before < targetOf(h) && next >= targetOf(h)) floatXp(e, `+${h.points}`);
  }
  return next;
}

/**
 * Stay-clean answer: clean, slipped, or back to unanswered. A slip that costs a charity fine (only if you
 * put one on the habit) says so straight away; returns what it cost (0 = free), so callers only add their
 * own message when it's free.
 */
export function answerClean(date: DateKey, h: Habit, value: 'clean' | 'slip' | null, e?: At): number {
  const before = useApp.getState().days[date]?.avoid?.[h.id];
  updateDay(date, (l) => {
    const avoid = { ...l.avoid };
    if (value) avoid[h.id] = value;
    else delete avoid[h.id];
    l.avoid = avoid;
  });
  if (value === 'clean') {
    pop(e);
    floatXp(e, `+${h.points}`);
  }
  if (value !== 'slip') return 0;
  const { days, settings } = useApp.getState();
  const cost = slipCost({ days, settings }, h, date);
  if (cost && before !== 'slip') {
    notifications.show({
      color: 'red',
      autoClose: 8000,
      title: `💷 £${cost} to ${settings.charity}`,
      message: `That's the deal you set for every ${slipWord(h)} slip. Donate it, then tap "I've paid" under Progress → Money. Tomorrow is a fresh start.`,
    });
  }
  return cost;
}

/** Every day you've answered "clean" on a stay-clean habit. */
export function cleanDays(habitId: string): number {
  return Object.values(useApp.getState().days).filter((l) => l.avoid?.[habitId] === 'clean').length;
}

/** What to say after an honest slip: kind, and about what's still yours. */
export function slipMessage(h: Habit, cleanBefore: number): { title: string; message: string } {
  if (h.id === 'vape') {
    return {
      title: 'Logged. Thanks for being honest.',
      message: cleanBefore
        ? `One slip doesn't undo ${cleanBefore} nicotine-free day${cleanBefore === 1 ? '' : 's'}, and nothing comes out of your jar. Tomorrow's a fresh start.`
        : "Nothing comes out of your jar. Cravings get weaker every day you don't. Tomorrow's a fresh start.",
    };
  }
  return {
    title: 'Logged. Honesty beats streaks.',
    message: cleanBefore ? `It doesn't undo the ${cleanBefore} clean day${cleanBefore === 1 ? '' : 's'} before it. Tomorrow's a fresh start.` : "Tomorrow's a fresh start.",
  };
}

/** "nicotine" from "No nicotine" — what a stay-clean habit is keeping you off. */
export const slipWord = (h: Habit) => h.label.replace(/^No /i, '').toLowerCase();

/**
 * A charity fine for every slip on a stay-clean habit (0 = none). It counts from the day it's turned on
 * (changing the amount keeps that day), so it never charges for slips before the deal was made.
 */
export function setSlipFine(habitId: string, amount: number) {
  const { slipFines } = useApp.getState().settings;
  const next = { ...slipFines };
  if (amount > 0) next[habitId] = { amount, from: slipFines?.[habitId]?.from ?? dateKey() };
  else delete next[habitId];
  updateSettings({ slipFines: next });
}

/** A craving came and went without giving in: +5 XP (up to a few a day), and it remembers when. */
export function beatUrge(date: DateKey, h: Habit, e?: At) {
  const before = useApp.getState().days[date]?.urges?.[h.id] ?? 0;
  updateDay(date, (l) => logUrge(l, h.id, Date.now()));
  pop(e);
  if (before < BONUS.urgeCap) floatXp(e, `+${BONUS.urge}`);
  notifications.show({ color: 'teal', title: `💪 Urge beaten${before ? ` (${before + 1} today)` : ''}`, message: 'Cravings peak and pass in about 10 minutes. Ride it out.' });
}

/**
 * Sleep / wake from the time you give (null = back to unanswered). It counts as done on target or up to an hour
 * late (for less credit), by that day's targets. Mutates `l`.
 */
export function applyTime(l: DayLog, h: Habit, time: string | null, settings: Settings, date: DateKey) {
  const times = { ...l.times };
  if (time) times[h.id] = time;
  else delete times[h.id];
  l.times = times;
  l.done = { ...l.done, [h.id]: time ? timeCounts(h.id, time, sleepTargets(settings, date)) : undefined } as Record<string, boolean>;
  if (l.missed?.[h.id]) delete l.missed[h.id];
}

/** Log when you fell asleep or got up, or null to clear it. Returns whether it counts (on target, or close). */
export function logTime(date: DateKey, h: Habit, time: string | null, e?: At): boolean {
  const { settings } = useApp.getState();
  updateDay(date, (l) => applyTime(l, h, time, settings, date));
  const ok = useApp.getState().days[date]?.done?.[h.id] === true;
  // Every bit earlier counts: the XP is the share of the points this time earns.
  const xp = time ? Math.round(h.points * timeCredit(h.id, time, sleepTargets(settings, date))) : 0;
  if (xp > 0) {
    pop(e);
    floatXp(e, `+${xp}`);
  }
  return ok;
}

/** Skip a skippable job today (its cycle restarts), or undo the skip. */
export function setSkipped(date: DateKey, h: Habit, skipped: boolean) {
  updateDay(date, (l) => {
    l.skipped = { ...l.skipped, [h.id]: skipped };
    if (!skipped) delete l.skipped[h.id];
    if (skipped && l.done?.[h.id]) l.done = { ...l.done, [h.id]: false };
  });
}

/** Change a day's log so the habit is an honest "didn't do it" (or not). Mutates `l`. */
export function applyMissed(l: DayLog, h: Habit, missed: boolean) {
  if (h.kind === 'time') {
    l.done = { ...l.done, [h.id]: missed ? false : undefined } as Record<string, boolean>;
    return;
  }
  if (h.kind === 'avoid') {
    const avoid = { ...l.avoid };
    if (missed) avoid[h.id] = 'slip';
    else delete avoid[h.id];
    l.avoid = avoid;
    return;
  }
  l.missed = { ...l.missed, [h.id]: missed };
  if (!missed) delete l.missed[h.id];
}

/** "Didn't do it" — an honest no, so its section can close (doing it later still counts). */
export function setMissed(date: DateKey, h: Habit, missed: boolean) {
  updateDay(date, (l) => applyMissed(l, h, missed));
}

// ---------------------------------------------------------------------------
// Many at once
// ---------------------------------------------------------------------------

export function tickAll(date: DateKey, habits: Habit[], e?: At) {
  if (!habits.length) return;
  const { days, settings } = useApp.getState();
  const before = structuredClone(days[date] ?? {});
  updateDay(date, (l) => {
    for (const h of habits) applyDone(l, h, true, settings);
  });
  pop(e);
  floatXp(e, `+${habits.reduce((s, h) => s + h.points, 0)}`);
  notifyUndo(`${habits.length} ticked off`, () => setDay(date, before));
}

/** "Didn't do the rest": mark what's left as not done, so its section closes. Ticking one later still counts. */
export function markNotDone(date: DateKey, habits: Habit[]) {
  if (!habits.length) return;
  const before = structuredClone(useApp.getState().days[date] ?? {});
  updateDay(date, (l) => {
    for (const h of habits) {
      // Sleep / wake already have their own "no".
      if (h.kind === 'time') l.done = { ...l.done, [h.id]: false };
      else l.missed = { ...l.missed, [h.id]: true };
    }
  });
  notifyUndo(`${habits.length} marked not done`, () => setDay(date, before));
}

export function addWater(date: DateKey) {
  updateDay(date, (l) => {
    l.water = (l.water ?? 0) + 1;
  });
  pop();
}

/** Log a session (e.g. Monday football) straight from "Up next". */
export function logWorkout(date: DateKey, id: WorkoutType, e?: At) {
  const w = WORKOUTS.find((x) => x.id === id);
  if (!w || useApp.getState().days[date]?.workouts?.includes(id)) return;
  updateDay(date, (l) => {
    l.workouts = [...(l.workouts ?? []), id];
  });
  pop(e);
  floatXp(e, `+${w.points}`);
}

/** Add or remove a session. */
export function toggleWorkout(date: DateKey, id: WorkoutType, e?: At) {
  const has = useApp.getState().days[date]?.workouts?.includes(id);
  if (!has) return logWorkout(date, id, e);
  updateDay(date, (l) => {
    l.workouts = (l.workouts ?? []).filter((w) => w !== id);
  });
}

// ---------------------------------------------------------------------------
// Check-ins and the bonus quest
// ---------------------------------------------------------------------------

/** Log a check-in for the window that's open right now, with how your energy is. */
export function checkIn(date: DateKey, id: CheckinId, energy: number, e?: At) {
  updateDay(date, (l) => {
    l.checkins = { ...l.checkins, [id]: { at: Date.now(), energy } };
  });
  pop(e);
  const all = Object.keys(useApp.getState().days[date]?.checkins ?? {}).length >= CHECKINS.length;
  floatXp(e, `+${BONUS.checkin + (all ? BONUS.allCheckins : 0)}`);
  if (all) {
    fireworks();
    notifications.show({ color: 'yellow', title: '🎯 Hat-trick!', message: `Checked in morning, afternoon and evening: +${BONUS.allCheckins} bonus XP.` });
  } else sound.chime();
}

/** Tick today's bonus quest off (or back on). */
export function toggleQuest(date: DateKey, done: boolean, e?: At) {
  if (!done) {
    burst();
    floatXp(e, `+${BONUS.quest}`);
  }
  updateDay(date, (l) => {
    l.quest = { ...l.quest, done: !done };
  });
}

// ---------------------------------------------------------------------------
// To-dos
// ---------------------------------------------------------------------------

/**
 * Tick a to-do off, or back on. A repeating one schedules its next one (N days after today),
 * and unticking takes that back. Returns true if it's now done.
 */
export function toggleTodo(todo: Todo, today: DateKey): boolean {
  if (todo.doneOn) {
    const next = todo.next ? useApp.getState().todos[todo.next] : undefined;
    if (next && !next.doneOn) removeItem('todos', next.id);
    upsert('todos', { ...todo, doneOn: null, next: null });
    return false;
  }
  let next: string | null = null;
  if (todo.repeat) {
    next = newId();
    upsert('todos', {
      id: next,
      title: todo.title,
      notes: todo.notes,
      repeat: todo.repeat,
      list: todo.list ?? null,
      time: todo.time ?? null,
      important: todo.important,
      date: addDays(today, todo.repeat),
      doneOn: null,
      createdAt: Date.now(),
    });
  }
  upsert('todos', { ...todo, doneOn: today, next });
  return true;
}

/** Add a to-do (today unless you say otherwise). */
export function addTodo(t: Partial<Todo> & { title: string }, today: DateKey): Todo {
  const todo: Todo = {
    id: newId(),
    title: t.title.trim(),
    date: t.date === undefined ? today : t.date,
    time: t.time ?? null,
    list: t.list ?? null,
    important: t.important || undefined,
    repeat: t.date === null ? null : (t.repeat ?? null),
    notes: t.notes,
    doneOn: null,
    createdAt: Date.now(),
  };
  upsert('todos', todo);
  return todo;
}

/** Move a to-do to another day (or someday), with Undo. */
export function moveTodo(todo: Todo, date: DateKey | null, label?: string) {
  upsert('todos', { ...todo, date, repeat: date ? todo.repeat : null });
  notifyUndo(`Moved to ${label ?? (date ?? 'someday')}`, () => upsert('todos', todo));
}

export function deleteTodo(todo: Todo) {
  removeItem('todos', todo.id);
  notifyUndo('To-do deleted', () => upsert('todos', todo));
}

// ---------------------------------------------------------------------------
// Your habits
// ---------------------------------------------------------------------------

/** How often a habit is due from today on (earlier days keep the old rule). 1 = every day. */
export function setFrequency(habitId: string, every: number, current?: number) {
  const { settings } = useApp.getState();
  const today = dateKey();
  if (every < 1 || (current ?? everyOn(settings, habitId, today)) === every) return;
  const periods = (settings.frequency?.[habitId] ?? []).filter((p) => p.from < today);
  updateSettings({ frequency: { ...settings.frequency, [habitId]: [...periods, { from: today, every }] } });
}

const isCustom = (settings: Settings, id: string) => (settings.customHabits ?? []).some((h) => h.id === id);

/** Change a habit's name, emoji, section, XP, targets… (built-in or your own). */
export function editHabit(id: string, patch: HabitEdit) {
  const { settings } = useApp.getState();
  if (isCustom(settings, id)) {
    updateSettings({ customHabits: (settings.customHabits ?? []).map((h) => (h.id === id ? { ...h, ...patch } : h)) });
    return;
  }
  const edits = { ...settings.habitEdits };
  const next: HabitEdit = { ...edits[id], ...patch };
  for (const k of Object.keys(next) as (keyof HabitEdit)[]) if (next[k] === undefined) delete next[k];
  if (Object.keys(next).length) edits[id] = next;
  else delete edits[id];
  updateSettings({ habitEdits: edits });
}

/** Put a built-in habit back how it came (name, emoji, section, XP, schedule, allowance). */
export function resetHabit(id: string) {
  const { settings } = useApp.getState();
  const strip = <T extends object | undefined>(o: T) => {
    if (!o) return o;
    const next = { ...o } as Record<string, unknown>;
    delete next[id];
    return next as T;
  };
  updateSettings({ habitEdits: strip(settings.habitEdits), scheduleOverrides: strip(settings.scheduleOverrides), weeklyLimits: strip(settings.weeklyLimits) });
}

export function setSchedule(id: string, schedule: ChoreSchedule) {
  const { settings } = useApp.getState();
  if (isCustom(settings, id)) updateSettings({ customHabits: (settings.customHabits ?? []).map((h) => (h.id === id ? { ...h, schedule } : h)) });
  else updateSettings({ scheduleOverrides: { ...settings.scheduleOverrides, [id]: schedule } });
}

/** Track it or switch it off (it keeps its history either way). */
export function setHabitOn(id: string, on: boolean) {
  const hidden = new Set(useApp.getState().settings.hiddenHabits ?? []);
  if (on) hidden.delete(id);
  else hidden.add(id);
  updateSettings({ hiddenHabits: [...hidden] });
}

/** Move a habit up or down inside its section. */
export function moveHabit(id: string, dir: -1 | 1) {
  const { settings } = useApp.getState();
  const all = allHabits(settings);
  const h = all.find((x) => x.id === id);
  if (!h) return;
  const section = all.filter((x) => x.section === h.section);
  const i = section.indexOf(h);
  const j = i + dir;
  if (j < 0 || j >= section.length) return;
  [section[i], section[j]] = [section[j], section[i]];
  // Store a full order so every habit keeps its place.
  const order = all.map((x) => x.id);
  const sectionIds = new Set(section.map((x) => x.id));
  const rest = order.filter((x) => !sectionIds.has(x));
  updateSettings({ habitOrder: [...rest, ...section.map((x) => x.id)] });
}

export function addHabit(habit: Omit<Habit, 'id' | 'since'>): Habit {
  const { settings } = useApp.getState();
  const h: Habit = { ...habit, id: `c_${newId()}`, since: dateKey() };
  delete h.custom;
  updateSettings({ customHabits: [...(settings.customHabits ?? []), h] });
  return h;
}

export function deleteHabit(id: string) {
  const { settings } = useApp.getState();
  updateSettings({ customHabits: (settings.customHabits ?? []).filter((c) => c.id !== id) });
}

// ---------------------------------------------------------------------------
// Breaks: for when life gets heavy. Nothing's due, nothing counts, streaks pause.
// ---------------------------------------------------------------------------

/** Take a break from today, for as long as you need. */
export function startBreak(today: DateKey) {
  const breaks = (useApp.getState().settings.breaks ?? []).filter((b) => b.to != null);
  updateSettings({ breaks: [...breaks, { from: today, to: null }] });
}

/** Back from a break: it ends yesterday, so today counts again (one started today is just taken back). */
export function endBreak(today: DateKey) {
  const breaks = (useApp.getState().settings.breaks ?? []).flatMap((b) => (b.to != null ? [b] : b.from >= today ? [] : [{ ...b, to: addDays(today, -1) }]));
  updateSettings({ breaks });
}

// ---------------------------------------------------------------------------

export function scrollToAndFlash(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
