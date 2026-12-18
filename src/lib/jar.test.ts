import { describe, expect, it } from 'vitest';
import { daysToGo, jarDayValue, jarState, newJar, pounds } from './jar';
import type { DayLog } from './types';

const clean = { avoid: { vape: 'clean' as const } };
const slip = { avoid: { vape: 'slip' as const } };

describe('reward jar', () => {
  it('a clean day adds what nicotine cost a day, rising to double after a week in a row', () => {
    expect(jarDayValue(3, 1)).toBe(3);
    expect(jarDayValue(3, 2)).toBeCloseTo(3.43, 2);
    expect(jarDayValue(3, 8)).toBe(6);
    expect(jarDayValue(3, 30)).toBe(6);
  });

  it('fills up with clean days; a slip takes nothing out, it just starts the bonus again', () => {
    const jar = newJar('vape', 'AirPods', 80, 4, '2026-12-01');
    const days: Record<string, DayLog> = {
      '2026-11-30': clean, // before the jar started
      '2026-12-01': clean,
      '2026-12-02': clean,
      '2026-12-03': slip,
      '2026-12-04': {}, // not answered: no money, but no reset either
      '2026-12-05': clean,
    };
    const s = jarState(jar, days, '2026-12-05');
    expect(s.days).toBe(3);
    // 4 + 4.57 (2nd in a row), then the slip, then 4 again.
    expect(s.earned).toBeCloseTo(12.57, 2);
    expect(s.total).toBe(s.earned);
    expect(s.run).toBe(1);
    expect(s.today).toBe(4);
    expect(s.next).toBeCloseTo(4.57, 2);
    expect(s.ready).toBe(false);
  });

  it('unanswered today: next is what today would add; a gap day keeps the run going', () => {
    const jar = newJar('vape', 'Trainers', 50, 2, '2026-12-01');
    const s = jarState(jar, { '2026-12-01': clean, '2026-12-03': clean }, '2026-12-04');
    expect(s.run).toBe(2);
    expect(s.today).toBeNull();
    expect(s.next).toBe(jarDayValue(2, 3));
  });

  it('is ready once it covers the treat, and claiming takes the treat out', () => {
    const days: Record<string, DayLog> = {};
    for (let d = 1; d <= 9; d++) days[`2026-12-0${d}`] = clean;
    const jar = newJar('vape', 'Dinner out', 30, 3, '2026-12-01');
    const s = jarState(jar, days, '2026-12-09');
    expect(s.ready).toBe(true);
    expect(daysToGo(jar, s)).toBeNull();
    const after = jarState({ ...jar, claims: [{ goal: 'Dinner out', amount: 30, at: 0 }] }, days, '2026-12-09');
    expect(after.total).toBeCloseTo(s.earned - 30, 2);
    expect(after.ready).toBe(false);
  });

  it('says how many more clean days it will take', () => {
    const jar = newJar('vape', 'Game', 21, 3, '2026-12-01');
    const s = jarState(jar, {}, '2026-12-01');
    // 3 + 3.43 + 3.86 + 4.29 + 4.71 = 19.29, then 5.14 → 6 days.
    expect(daysToGo(jar, s)).toBe(6);
    expect(pounds(4)).toBe('£4');
    expect(pounds(4.5)).toBe('£4.50');
  });
});
