import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allHabits, defaultSettings } from './config';
import { addDays, dateKey } from './dates';
import { summarize } from './engine';
import { applyPicks, FRESH_START, freshStartDate, pickGroups, regradeSleep } from './freshStart';
import { runMigrations } from './migrations';
import { useApp } from './store';
import type { AppData, DayLog } from './types';

const START = '2026-09-21';
const settings = defaultSettings(START);

describe('welcome back', () => {
  it('every built-in habit is in exactly one group, so nothing is left on by accident', () => {
    const groups = pickGroups(settings);
    const ids = groups.flatMap((g) => g.ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(allHabits(settings).map((h) => h.id)));
  });

  it('starts with a handful: getting up, pills, water, no nicotine, the gym and weight', () => {
    const on = pickGroups(settings).filter((g) => g.suggested).map((g) => g.key);
    expect(on).toEqual(['wake', 'pills', 'water', 'vape', 'gym', 'weigh']);
  });

  it('switches off everything not picked, and back on what is', () => {
    const groups = pickGroups({ ...settings, hiddenHabits: ['water'] });
    const out = applyPicks({ ...settings, hiddenHabits: ['water'] }, groups, new Set(['wake', 'water']));
    expect(out.hiddenHabits).not.toContain('water');
    expect(out.hiddenHabits).not.toContain('wake');
    expect(out.hiddenHabits).toContain('sleep'); // bedtime is its own choice, off to start with
    expect(out.hiddenHabits).toContain('vape');
    expect(out.hiddenHabits).toContain('teethAm');
    expect(out.workoutTarget).toBe(0); // gym not picked: Training is hidden
    expect(applyPicks({ ...settings, workoutTarget: 0 }, groups, new Set(['gym'])).workoutTarget).toBe(2);
    expect(applyPicks({ ...settings, workoutTarget: 4 }, groups, new Set(['gym'])).workoutTarget).toBe(4);
  });

  it('your own habits are there too, one by one', () => {
    const custom = { id: 'c_read', label: 'Read', emoji: '📖', section: 'night' as const, kind: 'check' as const, points: 5 };
    const groups = pickGroups({ ...settings, customHabits: [custom] });
    expect(groups.at(-1)).toMatchObject({ key: 'c_read', ids: ['c_read'], suggested: true });
  });
});

describe('Day 1', () => {
  it('is the day the fresh start began', () => {
    expect(freshStartDate({ '2026-12-10': { mood: 3 } }, FRESH_START)).toBe(FRESH_START);
  });

  it("is the first day you logged since then, so days you never opened the app don't count as missed", () => {
    const days: Record<string, DayLog> = {
      '2026-12-10': { mood: 3 }, // before the fresh start
      '2026-12-19': {}, // opened but nothing logged
      '2026-12-20': { done: { pills: true } },
    };
    expect(freshStartDate(days, '2026-12-22')).toBe('2026-12-20');
    expect(freshStartDate({}, '2026-12-22')).toBe('2026-12-22');
  });
});

describe('sleep is re-marked on the new scale', () => {
  it('nights up to an hour late now count; the rest stay as they were', () => {
    const days: Record<string, DayLog> = {
      '2026-09-22': { times: { sleep: '01:30', wake: '08:30' }, done: { sleep: false, wake: true } },
      '2026-09-23': { times: { sleep: '03:00' }, done: { sleep: false } },
      '2026-09-24': { sleepAuto: { asleep: '01:20', awake: '09:40', at: 0 }, done: { sleep: false, wake: false } },
    };
    expect(regradeSleep(days, settings)).toEqual({ '2026-09-22': { sleep: true }, '2026-09-24': { sleep: true, wake: true } });
  });
});

describe('the fresh-start migration', () => {
  // Opened on the day it began, after weeks away.
  const today = FRESH_START;
  const before = addDays(today, -40);
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 18, 12));
    const days: Record<string, DayLog> = {
      [before]: { done: { pills: true }, times: { sleep: '01:30' } },
    };
    useApp.setState({
      days,
      payments: {},
      settings: {
        ...defaultSettings(addDays(today, -60)),
        fineAmount: 5,
        slipFines: { vape: { amount: 5, from: addDays(today, -50) } },
        features: { quest: true, upnext: true, budget: true },
        migrations: ['haircut-todo', 'fin-every-3', 'dentist-todo', 'home-workout-to-training', 'sophia-dates', 'nicotine-slip-fine', 'blood-donation-2026-11-06'],
      },
    });
  });

  afterEach(() => vi.useRealTimers());

  it('starts again from Day 1, wipes the fines and re-marks sleep, keeping your history', () => {
    expect(dateKey()).toBe(today);
    runMigrations();
    const { settings: s, days } = useApp.getState();
    expect(s.startDate).toBe(today);
    expect(s.slipFines).toBeUndefined();
    expect(s.fineAmount).toBeUndefined();
    expect(s.features).toEqual({ budget: true }); // the extras go back to off; card spending stays as it was
    expect(days[before].done).toMatchObject({ pills: true, sleep: true }); // still there, re-marked
    const data: AppData = { ...useApp.getState(), events: {}, birthdays: {}, todos: {}, spending: {} } as AppData;
    const summary = summarize(data, today);
    expect(summary.owed).toBe(0);
    expect(summary.evals.map((e) => e.date)).toEqual([today]); // Day 1
    expect(summary.totalXp).toBe(0);
    runMigrations(); // only once
    expect(useApp.getState().settings.startDate).toBe(today);
  });
});

describe('bedtime off, pills at night', () => {
  it('hides bedtime (getting up stays) and moves pills to the night, once', () => {
    useApp.setState({ settings: { ...defaultSettings(START), habitEdits: { pills: { section: 'morning', points: 20 } }, migrations: [] } });
    runMigrations();
    const s = useApp.getState().settings;
    expect(s.hiddenHabits).toContain('sleep');
    expect(s.hiddenHabits).not.toContain('wake');
    const pills = allHabits(s).find((h) => h.id === 'pills')!;
    expect(pills.section).toBe('night');
    expect(pills.points).toBe(20); // your other changes stay
  });
});
