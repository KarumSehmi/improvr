import { beforeEach, describe, expect, it } from 'vitest';
import { allHabits, defaultSettings } from './config';
import { addDays, dateKey } from './dates';
import { summarize } from './engine';
import { applyPicks, awayBreak, pickGroups, regradeSleep } from './freshStart';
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

  it('starts with a handful: sleep, pills, water, no nicotine, the gym and weight', () => {
    const on = pickGroups(settings).filter((g) => g.suggested).map((g) => g.key);
    expect(on).toEqual(['sleep', 'pills', 'water', 'vape', 'gym', 'weigh']);
  });

  it('switches off everything not picked, and back on what is', () => {
    const groups = pickGroups({ ...settings, hiddenHabits: ['water'] });
    const out = applyPicks({ ...settings, hiddenHabits: ['water'] }, groups, new Set(['sleep', 'water']));
    expect(out.hiddenHabits).not.toContain('water');
    expect(out.hiddenHabits).not.toContain('sleep');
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

describe('the time away', () => {
  const days: Record<string, DayLog> = {
    '2026-09-21': { done: { pills: true } },
    '2026-09-22': { mood: 3 },
    '2026-09-23': {}, // opened but nothing logged
  };

  it('becomes a break: from the day after you last logged anything, to yesterday', () => {
    expect(awayBreak(days, '2026-10-20', START)).toEqual({ from: '2026-09-23', to: '2026-10-19' });
  });

  it("isn't a break if you were only gone a day or two, or never logged at all", () => {
    expect(awayBreak(days, '2026-09-24', START)).toBeNull();
    expect(awayBreak({}, '2026-10-20', START)).toBeNull();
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
  const today = dateKey();
  const before = addDays(today, -40);
  beforeEach(() => {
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

  it('wipes the fines, turns the time away into a break and re-marks sleep', () => {
    runMigrations();
    const { settings: s, days } = useApp.getState();
    expect(s.slipFines).toBeUndefined();
    expect(s.fineAmount).toBeUndefined();
    expect(s.breaks).toEqual([{ from: addDays(before, 1), to: addDays(today, -1) }]);
    expect(s.features).toEqual({ budget: true }); // the extras go back to off; card spending stays as it was
    expect(days[before].done).toMatchObject({ pills: true, sleep: true });
    const data: AppData = { ...useApp.getState(), events: {}, birthdays: {}, todos: {}, spending: {} } as AppData;
    expect(summarize(data, today).owed).toBe(0);
    runMigrations(); // only once
    expect(useApp.getState().settings.breaks).toHaveLength(1);
  });
});
