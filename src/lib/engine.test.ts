import { describe, expect, it } from 'vitest';
import { BONUS, BUILT_IN_BY_ID as HABIT_BY_ID, WORKOUTS, defaultSettings } from './config';
import { addDays, logDeadline, startOfDay } from './dates';
import { dayOffUsedInWeek, levelFor, runStreak, slipCost, slipFineAmount, summarize, trackChore } from './engine';
import type { AppData, DayLog } from './types';

const START = '2026-09-21'; // a Monday

function data(days: Record<string, DayLog> = {}, extra: Partial<AppData['settings']> = {}): AppData {
  return {
    days,
    events: {},
    birthdays: {},
    todos: {},
    spending: {},
    payments: {},
    settings: { ...defaultSettings(START), ...extra },
  };
}

const at = (date: string, hour = 12) => startOfDay(date) + hour * 3_600_000;

describe('chores carry over', () => {
  it('rolling chores are due every N days after they were last done', () => {
    const bin = HABIT_BY_ID.bin;
    const t = trackChore(bin, data({ '2026-09-21': { done: { bin: true } }, '2026-09-26': { done: { bin: true } } }, { easyDays: [] }), '2026-09-30');
    expect(t.byDate['2026-09-21']).toMatchObject({ due: true, done: true });
    expect(t.byDate['2026-09-23'].due).toBe(false);
    expect(t.byDate['2026-09-24']).toMatchObject({ due: true, overdueDays: 0 });
    expect(t.byDate['2026-09-25']).toMatchObject({ due: true, overdueDays: 1 });
    expect(t.byDate['2026-09-26']).toMatchObject({ due: true, overdueDays: 2, done: true });
    expect(t.nextDue).toBe('2026-09-29');
  });

  it('room jobs every few days wait until after an easy day (football Monday, chilled Friday)', () => {
    const bin = HABIT_BY_ID.bin;
    // Started on a Monday: the first one waits until Tuesday.
    const t = trackChore(bin, data({ '2026-09-22': { done: { bin: true } }, '2026-09-26': { done: { bin: true } } }), '2026-10-03');
    expect(t.byDate['2026-09-21'].due).toBe(false);
    expect(t.byDate['2026-09-22']).toMatchObject({ due: true, done: true });
    // Tuesday + 3 = Friday, an easy day → Saturday.
    expect(t.byDate['2026-09-25'].due).toBe(false);
    expect(t.byDate['2026-09-26']).toMatchObject({ due: true, overdueDays: 0, done: true });
    // Saturday + 3 = Tuesday, a normal day.
    expect(t.byDate['2026-09-28'].due).toBe(false);
    expect(t.byDate['2026-09-29'].due).toBe(true);
    // Once it's late it still carries over, easy day or not.
    expect(t.byDate['2026-10-02']).toMatchObject({ due: true, overdueDays: 3 });
  });

  it('easy days can be changed, and only move room jobs that repeat every few days', () => {
    const bin = HABIT_BY_ID.bin;
    const wed = trackChore(bin, data({}, { easyDays: [1, 2] }), '2026-09-24');
    expect(wed.byDate['2026-09-22'].due).toBe(false);
    expect(wed.byDate['2026-09-23'].due).toBe(true);
    // Daily tidy-ups and the night-time skincare aren't moved.
    expect(trackChore(HABIT_BY_ID.clothes, data(), '2026-09-21').byDate['2026-09-21'].due).toBe(true);
    const paulas = trackChore(HABIT_BY_ID.paulas, data({ '2026-09-22': { done: { paulas: true } } }), '2026-09-26');
    expect(paulas.byDate['2026-09-25'].due).toBe(true);
    // Every day being an easy day doesn't stop it ever coming round.
    expect(trackChore(bin, data({}, { easyDays: [0, 1, 2, 3, 4, 5, 6] }), '2026-09-21').byDate['2026-09-21'].due).toBe(true);
  });

  it('washing is on Sundays, and the week leaves Monday and Friday free of jobs', () => {
    const t = trackChore(HABIT_BY_ID.washing, data({}, { startDate: '2026-10-01' }), '2026-10-12');
    expect(t.byDate['2026-10-04']).toBeUndefined(); // added on 5 October
    expect(t.byDate['2026-10-10'].due).toBe(false);
    expect(t.byDate['2026-10-11']).toMatchObject({ due: true, overdueDays: 0 });
    const weekly = Object.values(HABIT_BY_ID).filter((h) => h.kind === 'chore' && h.schedule && 'weekday' in h.schedule);
    const days = weekly.map((h) => (h.schedule as { weekday: number }).weekday);
    expect(days).not.toContain(1);
    expect(days).not.toContain(5);
  });

  it('bed sheets come round every other Sunday, starting the first Sunday after they were added', () => {
    const t = trackChore(HABIT_BY_ID.sheets, data({ '2026-10-11': { done: { sheets: true } } }, { startDate: '2026-10-01' }), '2026-10-25');
    expect(t.byDate['2026-10-05']).toBeUndefined(); // added on 6 October
    expect(t.byDate['2026-10-11']).toMatchObject({ due: true, done: true });
    expect(t.byDate['2026-10-18'].due).toBe(false);
    expect(t.byDate['2026-10-25']).toMatchObject({ due: true, overdueDays: 0 });
  });

  it('staggers rolling chores with an offset', () => {
    const t = trackChore(HABIT_BY_ID.paulas, data(), '2026-09-23');
    expect(t.byDate['2026-09-21'].due).toBe(false);
    expect(t.byDate['2026-09-22'].due).toBe(true);
  });

  it('skipping a skippable chore restarts its cycle', () => {
    const t = trackChore(HABIT_BY_ID.paulas, data({ '2026-09-22': { skipped: { paulas: true } } }), '2026-09-26');
    expect(t.byDate['2026-09-22']).toMatchObject({ skipped: true });
    expect(t.byDate['2026-09-24'].due).toBe(false);
    expect(t.byDate['2026-09-25'].due).toBe(true);
  });

  it('weekly chores land on their weekday and carry over until done', () => {
    const hoover = HABIT_BY_ID.hoover; // Saturday
    const t = trackChore(hoover, data({ '2026-09-28': { done: { hoover: true } } }), '2026-10-04');
    expect(t.byDate['2026-09-25'].due).toBe(false);
    expect(t.byDate['2026-09-26']).toMatchObject({ due: true, overdueDays: 0 });
    expect(t.byDate['2026-09-27']).toMatchObject({ due: true, overdueDays: 1 });
    expect(t.byDate['2026-09-28']).toMatchObject({ due: true, done: true, overdueDays: 2 });
    expect(t.byDate['2026-09-29'].due).toBe(false);
    expect(t.byDate['2026-10-03'].due).toBe(true);
  });

  it('doing a weekly chore early covers the upcoming one', () => {
    const t = trackChore(HABIT_BY_ID.hoover, data({ '2026-09-25': { done: { hoover: true } } }), '2026-10-04');
    expect(t.byDate['2026-09-26'].due).toBe(false);
    expect(t.byDate['2026-10-03'].due).toBe(true);
  });

  it('every-other-Sunday chores respect the anchor', () => {
    const refill = HABIT_BY_ID.pillRefill;
    const t1 = trackChore(refill, data(), '2026-10-11');
    expect(t1.byDate['2026-09-27'].due).toBe(true);
    const t2 = trackChore(refill, data({}, { anchors: { pillRefill: '2026-10-04' } }), '2026-10-11');
    expect(t2.byDate['2026-09-27'].due).toBe(false);
    expect(t2.byDate['2026-10-04'].due).toBe(true);
    const t3 = trackChore(refill, data({ '2026-09-27': { done: { pillRefill: true } } }), '2026-10-11');
    expect(t3.byDate['2026-10-04'].due).toBe(false);
    expect(t3.nextDue).toBe('2026-10-11');
  });
});

describe('no fines for missing a day', () => {
  it('a day you never logged costs nothing, however long ago it was', () => {
    const s = summarize(data({}), '2026-10-10');
    expect(s.fineTotal).toBe(0);
    expect(s.owed).toBe(0);
    expect(s.openUnlogged).toEqual(['2026-10-09', '2026-10-10']);
  });

  it('any answer at all counts as logged: no locking in', () => {
    const s = summarize(data({ '2026-09-21': { done: { pills: true } }, '2026-09-22': { mood: 3 }, '2026-09-23': {} }), '2026-09-26');
    expect(['2026-09-21', '2026-09-22', '2026-09-23'].map((d) => s.evalByDate[d].logged)).toEqual([true, true, false]);
    expect(s.evalByDate['2026-09-21'].closed).toBe(false);
  });

  it('payments never make you owe less than nothing', () => {
    const d = data({});
    d.payments = { a: { id: 'a', amount: 5, paidAt: 0 } };
    expect(summarize(d, '2026-09-24').owed).toBe(0);
  });
});

describe('slip fines (only if you choose them)', () => {
  const onTime = (date: string, log: DayLog = {}): DayLog => ({ ...log, closedAt: logDeadline(date) - 1 });
  const nicotine = { slipFines: { vape: { amount: 5, from: '2026-09-22' } } };

  it('every nicotine slip from the day the fine started costs £5, and slips before it stay free', () => {
    const d = data(
      {
        '2026-09-21': onTime('2026-09-21', { avoid: { vape: 'slip' } }),
        '2026-09-22': onTime('2026-09-22', { avoid: { vape: 'slip' } }),
        '2026-09-23': onTime('2026-09-23', { avoid: { vape: 'clean' } }),
        '2026-09-24': onTime('2026-09-24', { avoid: { vape: 'slip' } }),
      },
      nicotine,
    );
    const s = summarize(d, '2026-09-24');
    expect(s.slipFines.map((f) => [f.date, f.habit.id, f.amount])).toEqual([
      ['2026-09-22', 'vape', 5],
      ['2026-09-24', 'vape', 5],
    ]);
    expect(s.fineTotal).toBe(10);
    expect(s.owed).toBe(10);
  });

  it('counts as soon as the slip is logged, on a day off too, but never on a break', () => {
    const d = data({ '2026-09-22': { dayOff: true, avoid: { vape: 'slip' } } }, nicotine);
    const s = summarize(d, '2026-09-23');
    expect(s.slipFines.map((f) => f.date)).toEqual(['2026-09-22']);
    expect(s.fineTotal).toBe(5);
    const away = summarize(data(d.days, { ...nicotine, breaks: [{ from: '2026-09-22', to: '2026-09-22' }] }), '2026-09-23');
    expect(away.fineTotal).toBe(0);
  });

  it('no fine set means slips are free; payments cover slip fines like any other', () => {
    expect(summarize(data({ '2026-09-22': onTime('2026-09-22', { avoid: { vape: 'slip' } }) }), '2026-09-22').slipFines).toEqual([]);
    const d = data({ '2026-09-22': onTime('2026-09-22', { avoid: { vape: 'slip' } }) }, nicotine);
    d.payments = { a: { id: 'a', amount: 5, paidAt: 0 } };
    expect(summarize(d, '2026-09-22').owed).toBe(0);
  });

  it('slips inside a weekly allowance are free; the ones past it are fined', () => {
    const takeaway = { id: 'c_takeaway', label: 'No takeaway', emoji: '🍔', section: 'clean' as const, kind: 'avoid' as const, points: 10, weeklyLimit: 1 };
    const d = data(
      {
        '2026-09-22': onTime('2026-09-22', { avoid: { c_takeaway: 'slip' } }),
        '2026-09-24': onTime('2026-09-24', { avoid: { c_takeaway: 'slip' } }),
      },
      { customHabits: [takeaway], slipFines: { c_takeaway: { amount: 3, from: START } } },
    );
    const s = summarize(d, '2026-09-24');
    expect(s.slipFines.map((f) => [f.date, f.amount])).toEqual([['2026-09-24', 3]]);
    expect(slipCost(d, takeaway, '2026-09-22')).toBe(0);
    expect(slipCost(d, takeaway, '2026-09-24')).toBe(3);
  });

  it('a hidden habit or a fine of £0 costs nothing', () => {
    const slip = { '2026-09-22': onTime('2026-09-22', { avoid: { vape: 'slip' as const } }) };
    expect(summarize(data(slip, { ...nicotine, hiddenHabits: ['vape'] }), '2026-09-22').slipFines).toEqual([]);
    expect(summarize(data(slip, { slipFines: { vape: { amount: 0, from: START } } }), '2026-09-22').slipFines).toEqual([]);
    expect(slipFineAmount(nicotine, 'vape', '2026-09-21')).toBe(0);
    expect(slipFineAmount(nicotine, 'vape', '2026-09-22')).toBe(5);
  });
});

describe('streaks', () => {
  it('counts current and best runs, skipping neutral days', () => {
    expect(runStreak(['success', 'success', 'success', 'fail', 'success', 'neutral', 'success'])).toEqual({ current: 2, best: 3 });
    expect(runStreak(['success', 'fail'])).toEqual({ current: 0, best: 1 });
  });

  it('a day off freezes streaks and today never breaks one', () => {
    const clean = { avoid: { vape: 'clean' as const } };
    const d = data({
      '2026-09-21': { ...clean, done: { pills: true }, closedAt: at('2026-09-21', 22) },
      '2026-09-22': { dayOff: true, closedAt: at('2026-09-22', 22) },
      '2026-09-23': { ...clean, done: { pills: true }, closedAt: at('2026-09-23', 22) },
    });
    const s = summarize(d, '2026-09-24');
    expect(s.habitStreaks.pills.current).toBe(2);
    expect(s.habitStreaks.vape.current).toBe(2);
    expect(s.logStreak.current).toBe(3);
  });

  it('a slip breaks the streak even on a day off', () => {
    const d = data({
      '2026-09-21': { avoid: { vape: 'clean' } },
      '2026-09-22': { avoid: { vape: 'slip' }, dayOff: true },
      '2026-09-23': { avoid: { vape: 'clean' } },
    });
    const s = summarize(d, '2026-09-23');
    expect(s.habitStreaks.vape).toMatchObject({ current: 1, best: 1 });
  });

  it('unticking something today does not break its streak', () => {
    const d = data({
      '2026-09-21': { done: { pills: true } },
      '2026-09-22': { done: { pills: true } },
      '2026-09-23': { done: { pills: false } }, // ticked then unticked
    });
    const s = summarize(d, '2026-09-23');
    expect(s.evalByDate['2026-09-23'].items.find((i) => i.habit.id === 'pills')?.missed).toBe(false);
    expect(s.habitStreaks.pills.current).toBe(2);
  });

  it('weigh-in is a tick, and days logged with an old weight number still count', () => {
    const d = data({
      '2026-09-21': { weight: 80.2 },
      '2026-09-22': { done: { weigh: true } },
      '2026-09-23': { weight: 80.1, done: { weigh: false } }, // unticked on purpose
    });
    const s = summarize(d, '2026-09-24');
    const weighed = (date: string) => s.evalByDate[date].items.find((i) => i.habit.id === 'weigh')?.done;
    expect(HABIT_BY_ID.weigh.kind).toBe('check');
    expect([weighed('2026-09-21'), weighed('2026-09-22'), weighed('2026-09-23')]).toEqual([true, true, false]);
  });

  it('creatine is a daily tick from the day it was added', () => {
    const d = data({ '2026-09-27': { done: { creatine: true } } });
    const s = summarize(d, '2026-09-28');
    const creatine = (date: string) => s.evalByDate[date].items.find((i) => i.habit.id === 'creatine');
    expect(HABIT_BY_ID.creatine).toMatchObject({ kind: 'check', section: 'day' });
    expect(creatine('2026-09-26')).toMatchObject({ visible: false, required: false }); // before it was added
    expect(creatine('2026-09-27')).toMatchObject({ visible: true, required: true, done: true });
    expect(creatine('2026-09-28')).toMatchObject({ visible: true, required: true, done: false });
    expect(s.habitStreaks.creatine.current).toBe(1);
  });

  it('only one day off per week', () => {
    const d = data({ '2026-09-22': { dayOff: true } });
    expect(dayOffUsedInWeek(d.days, '2026-09-24')).toBe('2026-09-22');
    expect(dayOffUsedInWeek(d.days, '2026-09-22')).toBeNull();
    expect(dayOffUsedInWeek(d.days, '2026-09-28')).toBeNull();
  });
});

describe('training weeks', () => {
  it('only gym counts towards the weekly target, and never judges the current week early', () => {
    const days: Record<string, DayLog> = {
      '2026-09-14': { workouts: ['gym'] },
      '2026-09-15': { workouts: ['gym'] },
      '2026-09-21': { workouts: ['football'] },
      '2026-09-22': { workouts: ['gym'] },
      '2026-09-23': { workouts: ['gym'] },
      '2026-09-24': { workouts: ['gym'] },
      '2026-09-25': { workouts: ['home'] },
      '2026-09-29': { workouts: ['gym'] },
    };
    const s = summarize(data(days, { startDate: '2026-09-14' }), '2026-09-30');
    expect(s.weeks.map((w) => [w.start, w.sessions, w.outcome])).toEqual([
      ['2026-09-14', 2, 'fail'],
      ['2026-09-21', 3, 'success'],
      ['2026-09-28', 1, 'neutral'],
    ]);
    expect(s.trainingStreak.current).toBe(1);
  });

  it('football and home workouts alone miss the target', () => {
    const days: Record<string, DayLog> = {
      '2026-09-21': { workouts: ['football'] },
      '2026-09-23': { workouts: ['home'] },
      '2026-09-25': { workouts: ['gym'] },
      '2026-09-26': { workouts: ['gym'] },
    };
    const s = summarize(data(days), '2026-09-30');
    expect(s.weeks[0]).toMatchObject({ sessions: 2, outcome: 'fail' });
  });
});

describe('15 min workout', () => {
  it('sits in Training with gym and football: earns XP, never required, not a gym session', () => {
    expect(HABIT_BY_ID.homeWorkout).toBeUndefined();
    expect(WORKOUTS.map((w) => w.id)).toEqual(['gym', 'home', 'football']);
    const days: Record<string, DayLog> = { '2026-10-01': { workouts: ['home'] } };
    const s = summarize(data(days, { startDate: '2026-09-28' }), '2026-10-02');
    const without = summarize(data({}, { startDate: '2026-09-28' }), '2026-10-02');
    // 20 for the workout, and 10 for logging the day at all.
    expect(s.evalByDate['2026-10-01'].points - without.evalByDate['2026-10-01'].points).toBe(20 + BONUS.logged);
    expect(s.evalByDate['2026-10-01'].required).toBe(without.evalByDate['2026-10-01'].required);
    expect(s.weeks[0].sessions).toBe(0);
  });
});

describe('scoring', () => {
  it('day off has no score but still counts as logged', () => {
    const s = summarize(data({ '2026-09-21': { dayOff: true, closedAt: at('2026-09-21') } }), '2026-09-21');
    expect(s.evals[0].pct).toBeNull();
    expect(s.evals[0].logged).toBe(true);
  });

  it('gym is worth more than a home workout', () => {
    const s = summarize(data({ [START]: { workouts: ['gym'] }, [addDays(START, 1)]: { workouts: ['home'] } }), addDays(START, 1));
    expect(s.evals[0].points).toBeGreaterThan(s.evals[1].points);
  });

  it('levels up as XP grows', () => {
    expect(levelFor(0).level).toBe(1);
    expect(levelFor(999).level).toBe(1);
    expect(levelFor(1000).level).toBe(2);
    expect(levelFor(3299).level).toBe(2);
    expect(levelFor(3300).level).toBe(3);
  });

  it('takes over a year of solid days to reach GOAT', () => {
    expect(levelFor(250 * 365).level).toBeLessThan(13);
    expect(levelFor(97_800)).toMatchObject({ level: 13, title: 'GOAT' });
  });
});

describe('never miss twice', () => {
  it('one miss keeps the streak going (without adding to it); two in a row end it', () => {
    expect(runStreak(['success', 'success', 'fail', 'success'], true)).toEqual({ current: 3, best: 3, missedLast: false });
    expect(runStreak(['success', 'success', 'fail'], true)).toEqual({ current: 2, best: 2, missedLast: true });
    expect(runStreak(['success', 'success', 'fail', 'fail', 'success'], true)).toEqual({ current: 1, best: 2, missedLast: false });
    expect(runStreak(['fail', 'success'], true)).toMatchObject({ current: 1 });
  });

  it('a habit missed one day keeps its streak, and says so', () => {
    const d = data({
      '2026-09-21': { done: { pills: true } },
      '2026-09-22': { done: { pills: true } },
      '2026-09-23': { done: { creatine: true } }, // pills forgotten
      '2026-09-24': { done: { pills: true } },
    });
    expect(summarize(d, '2026-09-25').habitStreaks.pills).toMatchObject({ current: 3, best: 3 });
    expect(summarize(d, '2026-09-25').logStreak.current).toBe(4);
  });

  it('a nicotine slip still starts the count again: "days nicotine-free" means just that', () => {
    const d = data({
      '2026-09-21': { avoid: { vape: 'clean' } },
      '2026-09-22': { avoid: { vape: 'clean' } },
      '2026-09-23': { avoid: { vape: 'slip' } },
      '2026-09-24': { avoid: { vape: 'clean' } },
    });
    expect(summarize(d, '2026-09-25').habitStreaks.vape).toMatchObject({ current: 1, best: 2 });
  });
});

describe('taking a break', () => {
  const pills = (from: string, to: string): Record<string, DayLog> => {
    const out: Record<string, DayLog> = {};
    for (let d = from; d <= to; d = addDays(d, 1)) out[d] = { done: { pills: true } };
    return out;
  };

  it('days on a break are paused: no score, no misses, and streaks carry on after', () => {
    const days = { ...pills('2026-09-21', '2026-09-25'), ...pills('2026-10-10', '2026-10-11') };
    const s = summarize(data(days, { breaks: [{ from: '2026-09-26', to: '2026-10-09' }] }), '2026-10-12');
    expect(s.evalByDate['2026-10-01']).toMatchObject({ paused: true, dayOff: true, pct: null });
    expect(s.evalByDate['2026-10-01'].items.some((i) => i.missed)).toBe(false);
    expect(s.habitStreaks.pills.current).toBe(7);
    expect(s.logStreak.current).toBe(7);
  });

  it('without the break, the same gap ends the streaks', () => {
    const days = { ...pills('2026-09-21', '2026-09-25'), ...pills('2026-10-10', '2026-10-11') };
    const s = summarize(data(days), '2026-10-12');
    expect(s.habitStreaks.pills.current).toBe(2);
  });

  it('jobs due during a break start again when you come back, instead of being weeks overdue', () => {
    const d = data({ '2026-09-22': { done: { bin: true } } }, { easyDays: [], breaks: [{ from: '2026-09-23', to: '2026-10-20' }] });
    const t = trackChore(HABIT_BY_ID.bin, d, '2026-10-22');
    expect(t.byDate['2026-10-01'].due).toBe(false);
    expect(t.byDate['2026-10-21']).toMatchObject({ due: true, overdueDays: 0 });
  });

  it('an open-ended break runs until you end it', () => {
    const s = summarize(data({}, { breaks: [{ from: '2026-09-23', to: null }] }), '2026-09-30');
    expect(s.evalByDate['2026-09-22'].paused).toBe(false);
    expect(s.evalByDate['2026-09-30'].paused).toBe(true);
    expect(s.openUnlogged).toEqual([]);
  });
});

describe('sleep is scored on a scale', () => {
  const night = (sleep: string, wake: string): DayLog => ({ times: { sleep, wake } });
  const credit = (log: DayLog, id: 'sleep' | 'wake') => summarize(data({ '2026-09-22': log }), '2026-09-23').evalByDate['2026-09-22'].items.find((i) => i.habit.id === id);

  it('on target is full marks, close still counts for part of it, two hours late is nothing', () => {
    expect(credit(night('00:30', '08:30'), 'sleep')).toMatchObject({ done: true, credit: 1 });
    expect(credit(night('01:30', '08:30'), 'sleep')).toMatchObject({ done: true, credit: 0.75 });
    expect(credit(night('02:00', '08:30'), 'sleep')).toMatchObject({ done: true, credit: 0.5 });
    expect(credit(night('02:30', '08:30'), 'sleep')).toMatchObject({ done: false, credit: 0.25 });
    expect(credit(night('03:30', '08:30'), 'sleep')).toMatchObject({ done: false, credit: 0 });
    expect(credit(night('00:30', '10:00'), 'wake')).toMatchObject({ done: true, credit: 0.5 });
  });

  it("the day's score counts the part marks, so a late night isn't a zero", () => {
    const s = summarize(data({ '2026-09-22': night('01:30', '09:30') }), '2026-09-23');
    const e = s.evalByDate['2026-09-22'];
    const full = summarize(data({ '2026-09-22': night('00:30', '08:30') }), '2026-09-23').evalByDate['2026-09-22'];
    expect(e.completed).toBe(full.completed);
    expect(e.pct).toBeLessThan(full.pct!);
    expect(e.pct).toBeGreaterThan(0);
  });
});

describe('weighing in', () => {
  const weigh = (s: ReturnType<typeof summarize>, d: string) => s.evalByDate[d].items.find((i) => i.habit.id === 'weigh')!;

  it("isn't a daily job: it shows up once it's been a week, says how long, and never counts against you", () => {
    const s = summarize(data({ '2026-09-21': { weight: 80.4, done: { weigh: true } } }), '2026-09-30');
    expect(weigh(s, '2026-09-21')).toMatchObject({ visible: true, done: true, required: false });
    expect(weigh(s, '2026-09-24')).toMatchObject({ visible: false, required: false, sinceLast: 3 });
    expect(weigh(s, '2026-09-28')).toMatchObject({ visible: true, required: false, missed: false, sinceLast: 7 });
    expect(weigh(s, '2026-09-30').sinceLast).toBe(9);
    expect(s.evalByDate['2026-09-29'].items.some((i) => i.habit.id === 'weigh' && i.required)).toBe(false);
  });

  it('you can choose how long before it reminds you', () => {
    const s = summarize(data({ '2026-09-21': { done: { weigh: true } } }, { frequency: { weigh: [{ from: START, every: 3 }] } }), '2026-09-30');
    expect(weigh(s, '2026-09-23').visible).toBe(false);
    expect(weigh(s, '2026-09-24').visible).toBe(true);
  });

  it('never weighed in: it just asks, gently', () => {
    expect(weigh(summarize(data({}), '2026-09-22'), '2026-09-22')).toMatchObject({ visible: true, required: false, sinceLast: null });
  });
});
