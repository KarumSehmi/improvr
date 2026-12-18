/**
 * A fresh start: the welcome-back screen's choices, and the one-off clean-up of your data when the app
 * stopped fining and started forgiving. Pure functions, so they're easy to test.
 */
import { allHabits, timeCounts, sleepTargets, type Habit } from './config';
import { addDays, diffDays, type DateKey } from './dates';
import { hasAnswers } from './engine';
import type { DayLog, Settings } from './types';

export interface PickGroup {
  key: string;
  emoji: string;
  label: string;
  detail?: string;
  /** The habits it switches on or off together. */
  ids: string[];
  /** The gym target (Training), rather than habits. */
  gym?: boolean;
  /** On to start with. */
  suggested: boolean;
}

/** The built-in habits, in a handful of plain choices. The first six are the suggested start. */
const BUILT_IN_GROUPS: PickGroup[] = [
  { key: 'sleep', emoji: '😴', label: 'Sleep', detail: 'When you fell asleep and got up, scored on a scale', ids: ['sleep', 'wake'], suggested: true },
  { key: 'pills', emoji: '💊', label: 'Pills', detail: 'And refilling the organiser every other Sunday', ids: ['pills', 'pillRefill'], suggested: true },
  { key: 'water', emoji: '🚰', label: 'Water', ids: ['water'], suggested: true },
  { key: 'vape', emoji: '🚭', label: 'No nicotine', detail: 'With the reward jar', ids: ['vape'], suggested: true },
  { key: 'gym', emoji: '🏋️', label: 'Gym', detail: 'Sessions a week', ids: [], gym: true, suggested: true },
  { key: 'weigh', emoji: '⚖️', label: 'Weight', detail: 'Not daily. A nudge after a week', ids: ['weigh'], suggested: true },
  { key: 'teeth', emoji: '🪥', label: 'Teeth', detail: 'Brush morning and night, floss', ids: ['teethAm', 'teethPm', 'floss'], suggested: false },
  { key: 'food', emoji: '🍗', label: 'Food', detail: 'MacroFactor, protein, creatine', ids: ['macro', 'protein', 'creatine'], suggested: false },
  { key: 'room', emoji: '🧹', label: 'Room and washing', detail: 'The daily tidy and the weekly jobs', ids: ['clothes', 'glasses', 'rubbish', 'bin', 'surfaces', 'bathroom', 'hoover', 'washing', 'sheets'], suggested: false },
  { key: 'skin', emoji: '🧴', label: 'Skincare', detail: "Face morning and night, Paula's Choice", ids: ['faceAm', 'facePm', 'paulas'], suggested: false },
  { key: 'hair', emoji: '💆', label: 'Hair', detail: 'Minoxidil and finasteride', ids: ['minoxidil', 'fin'], suggested: false },
  { key: 'uni', emoji: '📚', label: 'Bud + Canvas', detail: 'Tuesdays', ids: ['budCanvas'], suggested: false },
  { key: 'porn', emoji: '🔞', label: 'No porn', ids: ['porn'], suggested: false },
  { key: 'caffeine', emoji: '☕', label: 'No caffeine after 2pm', ids: ['caffeine'], suggested: false },
];

/** Everything to choose from: the built-in groups, then your own habits one by one (on if they're on now). */
export function pickGroups(settings: Settings): PickGroup[] {
  const hidden = new Set(settings.hiddenHabits ?? []);
  const own = allHabits(settings)
    .filter((h: Habit) => h.custom)
    .map((h) => ({ key: h.id, emoji: h.emoji, label: h.label, ids: [h.id], suggested: !hidden.has(h.id) }));
  return [...BUILT_IN_GROUPS, ...own];
}

/** What the picks change: which habits are switched off, and the gym target (0 = Training hidden). */
export function applyPicks(settings: Settings, groups: PickGroup[], picked: Set<string>): Pick<Settings, 'hiddenHabits' | 'workoutTarget'> {
  const hidden = new Set(settings.hiddenHabits ?? []);
  let workoutTarget = settings.workoutTarget;
  for (const g of groups) {
    const on = picked.has(g.key);
    if (g.gym) workoutTarget = on ? workoutTarget || 2 : 0;
    for (const id of g.ids) {
      if (on) hidden.delete(id);
      else hidden.add(id);
    }
  }
  return { hiddenHabits: [...hidden], workoutTarget };
}

/**
 * The weeks you were away become a break, so they don't count against you: from the day after the last day
 * you logged anything, to yesterday. Only for a gap of a few days or more (null otherwise).
 */
export function awayBreak(days: Record<DateKey, DayLog>, today: DateKey, startDate: DateKey): { from: DateKey; to: DateKey } | null {
  const logged = Object.keys(days)
    .filter((d) => d < today && d >= startDate && hasAnswers(days[d]))
    .sort();
  const last = logged.at(-1);
  if (!last) return null;
  const from = addDays(last, 1);
  const to = addDays(today, -1);
  return diffDays(to, from) >= 2 ? { from, to } : null;
}

/**
 * Sleep and wake are graded now (up to an hour late still counts), so nights you logged before get
 * re-marked the same way. Returns only the days that change, with their new ticks.
 */
export function regradeSleep(days: Record<DateKey, DayLog>, settings: Settings): Record<DateKey, Record<string, boolean>> {
  const out: Record<DateKey, Record<string, boolean>> = {};
  for (const [date, log] of Object.entries(days)) {
    const targets = sleepTargets(settings, date);
    for (const id of ['sleep', 'wake'] as const) {
      const time = log.times?.[id] ?? (id === 'sleep' ? log.sleepAuto?.asleep : log.sleepAuto?.awake);
      if (!time) continue;
      const counts = timeCounts(id, time, targets);
      if (log.done?.[id] !== counts) out[date] = { ...out[date], [id]: counts };
    }
  }
  return out;
}
