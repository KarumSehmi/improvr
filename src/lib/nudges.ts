/**
 * Smart notifications: the server checks every few minutes and asks this file what (if anything)
 * is worth a buzz right now. Each nudge only fires when there's actually something to do,
 * and at most once per day. Nothing nags about fines or deadlines, and a break means silence.
 */
// .js endings because this file also runs on the server (server/notify.ts).
import { caffeineCutoff, clockLabel, featureOn, habitLabel, nightMinutes, reminderTimes, sleepTargets, weekdayTargets } from './config.js';
import { addDays, weekday, weekStart, type DateKey } from './dates.js';
import { budgetStatus, money } from './budget.js';
import { currentBreak, missedYesterday, weekStats, type Summary } from './engine.js';
import { dueNow } from './moments.js';
import { carriedDays, openTodos } from './todos.js';
import type { SpendEntry, Todo } from './types.js';

export type NudgeId = 'morning' | 'todos' | 'caffeine' | 'afternoon' | 'evening' | 'lockin' | 'bedtime' | 'fines' | 'review' | 'spending';

export const NUDGES: { id: NudgeId; label: string; when: string }[] = [
  { id: 'morning', label: 'Morning routine not done', when: 'morning' },
  { id: 'todos', label: 'To-dos still open', when: '12:00' },
  { id: 'caffeine', label: 'Caffeine cutoff coming up', when: 'caffeine' },
  { id: 'afternoon', label: 'Afternoon check-in (+5 XP)', when: '15:00' },
  { id: 'evening', label: 'Evening check-in (+5 XP)', when: '19:00' },
  { id: 'lockin', label: 'Nothing logged today, or a streak about to go', when: 'lockIn' },
  { id: 'bedtime', label: 'Bedtime countdown (later at weekends)', when: 'bedtime' },
  { id: 'fines', label: 'Fines you still owe (only if you put a fine on a habit)', when: 'Sun 12:00' },
  { id: 'review', label: 'Weekly review is ready', when: 'Mon 09:00' },
  { id: 'spending', label: 'Update your card spending (weekly)', when: 'Sun 18:00' },
];

export interface Nudge {
  id: NudgeId;
  title: string;
  body: string;
  /** The day to mark it sent against, when that isn't today (bedtime before midnight is about tomorrow's log). */
  day?: DateKey;
}

/** When several are due at once and there isn't room for all, these win (in this order). */
const IMPORTANCE: NudgeId[] = ['lockin', 'bedtime', 'morning', 'fines', 'spending', 'todos', 'afternoon', 'evening', 'caffeine', 'review'];

/** Default most reminders in a day. */
export const DEFAULT_NOTIFY_MAX = 3;

/** How long after its time a nudge can still go out (covers a late server run). */
const WINDOW_MIN = 90;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const names = (xs: string[], max = 3) => (xs.length <= max ? xs.join(', ') : `${xs.slice(0, max).join(', ')} +${xs.length - max} more`);

export function dueNudges(args: {
  summary: Summary;
  /** Local date and minutes past midnight in your time zone. */
  date: DateKey;
  minutes: number;
  /** Nudge id → local date it last went out. */
  sent: Record<string, string>;
  todos?: Record<string, Todo>;
  spending?: Record<string, SpendEntry>;
}): Nudge[] {
  const { summary, date, minutes, sent } = args;
  const s = summary.settings;
  // On a break: no buzzing at all.
  if (currentBreak(s, date)) return [];
  const r = reminderTimes(s);
  const today = summary.evalByDate[date];
  const open = today ? today.items.filter((i) => i.required && !i.done && !i.missed && !i.skipped) : [];
  const out: Nudge[] = [];

  const due = (id: NudgeId, at: string | number, day?: number) => {
    const t = typeof at === 'number' ? at : toMin(at);
    return s.notify?.[id] !== false && sent[id] !== date && (day == null || weekday(date) === day) && minutes >= t && minutes < t + WINDOW_MIN;
  };
  // Weekend lie-ins and later nights move the morning and bedtime reminders too.
  const targets = sleepTargets(s, date);
  const weekdays = weekdayTargets(s);
  const lieIn = toMin(targets.wake) - toMin(weekdays.wake);

  if (today && !today.dayOff) {
    const morning = open.filter((i) => i.habit.section === 'morning');
    // Not weighed in for a while: a mention, never a job.
    const weigh = today.items.find((i) => i.habit.remindAfter && i.visible && !i.done && i.habit.section === 'morning');
    const weighText = weigh ? (weigh.sinceLast == null ? `${weigh.habit.emoji} Weigh in when you get a chance.` : `${weigh.habit.emoji} ${weigh.sinceLast} days since you last weighed in.`) : '';
    if ((morning.length || weigh) && due('morning', toMin(r.morning) + lieIn)) {
      const checkin = today.log?.checkins?.am || !featureOn(s, 'checkins') ? 'A few taps.' : 'Check in for +5 XP.';
      const todo = morning.length ? `Still to do: ${names(morning.map((i) => habitLabel(i.habit, s, date)))}. ` : '';
      out.push({ id: 'morning', title: '🌅 Morning routine', body: `${todo}${weighText ? `${weighText} ` : ''}${morning.length ? checkin : ''}`.trim() });
    }

    const caffeine = open.find((i) => i.habit.id === 'caffeine');
    if (caffeine && due('caffeine', r.caffeine)) {
      const cutoff = clockLabel(caffeineCutoff(s));
      out.push({ id: 'caffeine', title: `☕ Caffeine cutoff at ${cutoff}`, body: `Last coffee now if you want one — nothing after ${cutoff}.` });
    }

    // One gentle evening nudge, only if it's worth it: nothing logged yet, or a streak that missed yesterday too.
    if (due('lockin', r.lockIn)) {
      const twice = open.filter((i) => missedYesterday(summary, i.habit.id, date) && (summary.habitStreaks[i.habit.id]?.current ?? 0) >= 3);
      if (!today.logged) {
        out.push({ id: 'lockin', title: '📝 Got a minute?', body: `Nothing logged today yet. ${open.length} quick tap${open.length === 1 ? '' : 's'} and you're done.` });
      } else if (twice.length) {
        out.push({ id: 'lockin', title: "🔥 Don't miss twice", body: `${names(twice.map((i) => `${i.habit.label} (${summary.habitStreaks[i.habit.id].current})`), 2)}: missed yesterday, so today keeps the streak.` });
      }
    }
  }

  // Check-ins: one tap for XP, with whatever's left right now
  if (today && featureOn(s, 'checkins')) {
    const left = [...dueNow(today, minutes / 60, s).map((i) => i.habit.label), ...openTodos(args.todos ?? {}, date).map((t) => t.title)];
    const checkins = [
      ['afternoon', 'pm', '15:00', '☀️ Afternoon check-in'],
      ['evening', 'eve', '19:00', '🌆 Evening check-in'],
    ] as const;
    for (const [id, key, time, title] of checkins) {
      if (today.log?.checkins?.[key] || !due(id, time)) continue;
      out.push({ id, title: `${title} · +5 XP`, body: left.length ? `Left right now: ${names(left)}.` : "How's your energy? One tap." });
    }
  }

  // To-dos don't take days off.
  const todos = openTodos(args.todos ?? {}, date);
  if (todos.length && due('todos', '12:00')) {
    const late = todos.filter((t) => carriedDays(t, date) > 0).length;
    out.push({
      id: 'todos',
      title: `📝 ${todos.length} to-do${todos.length === 1 ? '' : 's'} still open`,
      body: `${names(todos.map((t) => t.title))}${late ? ` (${late} carried over)` : ''}.`,
    });
  }

  // Bedtime works on a noon-to-noon night, so 23:00 and 00:15 reminders (and 23:30 or 1am targets) behave the same.
  // A night is logged on the day it ends, which is also how it's marked as sent — so it never goes out twice.
  const nightOf = minutes < 12 * 60 ? date : addDays(date, 1);
  const tonight = sleepTargets(s, nightOf);
  const bedAt = nightMinutes(r.bedtime) + nightMinutes(tonight.sleep) - nightMinutes(weekdays.sleep);
  const nowAt = nightMinutes(minutes);
  if (s.notify?.bedtime !== false && sent.bedtime !== nightOf && nowAt >= bedAt && nowAt < bedAt + WINDOW_MIN) {
    out.push({ id: 'bedtime', day: nightOf, title: `🌙 Bed by ${clockLabel(tonight.sleep)}`, body: 'Phone down, face routine, lights off.' });
  }

  if (summary.owed > 0 && due('fines', '12:00', 0)) {
    out.push({ id: 'fines', title: `💷 You owe £${summary.owed}`, body: `Donate to ${s.charity}, then tap "I've paid" in the app.` });
  }

  // Credit card: a weekly check-in, only if you haven't updated it this week
  const card = budgetStatus(args.spending ?? {}, s, date);
  if (featureOn(s, 'budget') && card.needsUpdate && due('spending', '18:00', 0)) {
    const last =
      card.state === 'over-limit'
        ? ` Last time you were ${money(card.spent - card.limit)} over ${money(card.limit)}.`
        : card.state === 'over-pace'
          ? ` Last time you were ${money(card.vsPace)} ahead of pace.`
          : '';
    out.push({ id: 'spending', title: '💳 Card check', body: `What have you spent this month so far? 10 seconds, +10 XP.${last}` });
  }

  const ws = weekStart(date);
  if (s.reviewedWeek !== ws && weekStats(summary, addDays(ws, -7)).logged >= 3 && due('review', '09:00', 1)) {
    out.push({ id: 'review', title: '📊 Your week in review', body: 'See how last week went and pick one thing to focus on.' });
  }

  // Don't overdo it: at most a few reminders a day, most important first.
  const max = s.notifyMax ?? DEFAULT_NOTIFY_MAX;
  if (!max) return out;
  let room = Math.max(0, max - Object.entries(sent).filter(([id, d]) => d === date && (NUDGES as { id: string }[]).some((n) => n.id === id)).length);
  return out.sort((a, b) => IMPORTANCE.indexOf(a.id) - IMPORTANCE.indexOf(b.id)).filter(() => room-- > 0);
}
