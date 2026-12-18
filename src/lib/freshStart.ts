/**
 * A fresh start: the welcome-back screen's choices, and the one-off clean-up of your data when the app
 * stopped fining and started forgiving. Pure functions, so they're easy to test.
 */
import { allHabits, timeCounts, sleepTargets, type Habit } from './config';
import { type DateKey } from './dates';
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
  { key: 'wake', emoji: '☀️', label: 'Getting up', detail: 'What time you got up, scored on a scale', ids: ['wake'], suggested: true },
  { key: 'pills', emoji: '💊', label: 'Pills', detail: 'At night, and refilling the organiser every other Sunday', ids: ['pills', 'pillRefill'], suggested: true },
  { key: 'water', emoji: '🚰', label: 'Water', ids: ['water'], suggested: true },
  { key: 'vape', emoji: '🚭', label: 'No nicotine', detail: 'With the reward jar', ids: ['vape'], suggested: true },
  { key: 'gym', emoji: '🏋️', label: 'Gym', detail: 'Sessions a week', ids: [], gym: true, suggested: true },
  { key: 'weigh', emoji: '⚖️', label: 'Weight', detail: 'Not daily. A nudge after a week', ids: ['weigh'], suggested: true },
  { key: 'bedtime', emoji: '😴', label: 'Bedtime', detail: 'When you fell asleep', ids: ['sleep'], suggested: false },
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

/** The day the fresh start began. */
export const FRESH_START = '2026-12-18';

/**
 * Day 1 of the fresh start: everything counts from here, and nothing before it (your history's still saved,
 * and the start date can be moved back in Settings). It's the day it began, or if you didn't open the app
 * until later, the first day you logged anything since then, so days you never saw don't count as missed.
 */
export function freshStartDate(days: Record<DateKey, DayLog>, today: DateKey, from: DateKey = FRESH_START): DateKey {
  if (today <= from) return today;
  const first = Object.keys(days)
    .filter((d) => d >= from && d <= today && hasAnswers(days[d]))
    .sort()[0];
  return first ?? today;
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
