/** One-off updates to your data when the app changes, each applied once (and safe on two devices). */
import { setFrequency } from './actions';
import { addDays, dateKey } from './dates';
import { freshStartDate, regradeSleep } from './freshStart';
import { updateDay, updateSettings, upsert, useApp } from './store';

const STEPS: { id: string; run: () => void }[] = [
  {
    // The haircut moved from "Room & jobs" to a to-do that repeats every 2 weeks.
    id: 'haircut-todo',
    run: () => {
      const { days, todos } = useApp.getState();
      if (todos.haircut) return;
      const last = Object.keys(days)
        .filter((d) => days[d].done?.haircut)
        .sort()
        .at(-1);
      upsert('todos', { id: 'haircut', title: 'Haircut 💈', date: last ? addDays(last, 14) : dateKey(), repeat: 14, doneOn: null, createdAt: Date.now() });
    },
  },
  {
    // Finasteride every 3 days (change it in More → Settings).
    id: 'fin-every-3',
    run: () => setFrequency('fin', 3),
  },
  {
    // A to-do for today: book the dentist.
    id: 'dentist-todo',
    run: () => {
      if (useApp.getState().todos.dentist) return;
      upsert('todos', { id: 'dentist', title: 'Book the dentist 🦷', date: dateKey(), doneOn: null, createdAt: Date.now() });
    },
  },
  {
    // The 15 min workout moved from "Through the day" into Training, next to gym and football. Days it was ticked keep their XP.
    id: 'home-workout-to-training',
    run: () => {
      const { days } = useApp.getState();
      for (const [date, log] of Object.entries(days)) {
        if (!(log.done && 'homeWorkout' in log.done) && !(log.missed && 'homeWorkout' in log.missed)) continue;
        updateDay(date, (l) => {
          if (l.done?.homeWorkout && !l.workouts?.includes('home')) l.workouts = [...(l.workouts ?? []), 'home'];
          delete l.done?.homeWorkout;
          delete l.doneAt?.homeWorkout;
          delete l.missed?.homeWorkout;
        });
      }
    },
  },
  {
    // Sophia & me: our anniversary (8 July) on the calendar for the next few years, and a reminder for 6 months since we met (2 June).
    id: 'sophia-dates',
    run: () => {
      const { events, todos } = useApp.getState();
      for (let year = 2027; year <= 2031; year++) {
        const id = `sophia-anniversary-${year}`;
        if (!events[id]) upsert('events', { id, title: 'Sophia & me anniversary 💕', date: `${year}-07-08`, color: 'pink', createdAt: Date.now() });
      }
      if (!todos['sophia-6-months']) {
        upsert('todos', { id: 'sophia-6-months', title: '6 months since meeting Sophia 💕', date: '2026-12-02', important: true, doneOn: null, notes: 'We first met on 2 June.', createdAt: Date.now() });
      }
    },
  },
  {
    // Every nicotine slip is now £5 to charity, from today (slips before this stay free).
    id: 'nicotine-slip-fine',
    run: () => {
      const { slipFines } = useApp.getState().settings;
      if (slipFines?.vape) return;
      updateSettings({ slipFines: { ...slipFines, vape: { amount: 5, from: dateKey() } } });
    },
  },
  {
    // Giving blood: Friday 6 November 2026 at 3:50pm, Harvest Fields Centre in Sutton Coldfield.
    id: 'blood-donation-2026-11-06',
    run: () => {
      if (useApp.getState().events['blood-donation-2026-11-06']) return;
      upsert('events', {
        id: 'blood-donation-2026-11-06',
        title: 'Giving blood 🩸',
        date: '2026-11-06',
        time: '15:50',
        color: 'red',
        notes: 'Sutton Coldfield, Harvest Fields Centre, Harvest Fields Way, Sutton Coldfield B75 5TJ',
        createdAt: Date.now(),
      });
    },
  },
  {
    // A fresh start from 18 Dec 2026: tracking starts again that day, so streaks, score, level and stats all count
    // from Day 1 (nothing's deleted, and the start date can be moved back in Settings). No more fines for not
    // locking in, and nicotine slips aren't fined any more either (owed fines are wiped). Sleep and wake are graded
    // now, so past nights are re-marked the same way (up to an hour late still counts). The welcome-back screen
    // then asks which habits to keep (see freshStart.ts).
    id: 'fresh-start-2026-12',
    run: () => {
      const { days, settings } = useApp.getState();
      const start = freshStartDate(days, dateKey());
      updateSettings({
        startDate: start > settings.startDate ? start : settings.startDate,
        slipFines: undefined,
        fineAmount: undefined,
        // The extras on Today go back to their defaults (mostly off). Card spending stays as you had it.
        features: settings.features?.budget != null ? { budget: settings.features.budget } : undefined,
      });
      for (const [date, ticks] of Object.entries(regradeSleep(days, settings))) {
        updateDay(date, (l) => {
          l.done = { ...l.done, ...ticks };
        });
      }
    },
  },
  {
    // Bedtime's gone (only when you got up matters), and pills moved to the night. Turn bedtime back on in
    // Settings → Habits if you ever want it.
    id: 'no-bedtime-pills-at-night',
    run: () => {
      const { hiddenHabits = [], habitEdits = {} } = useApp.getState().settings;
      const { section: _, ...pills } = habitEdits.pills ?? {};
      updateSettings({
        hiddenHabits: hiddenHabits.includes('sleep') ? hiddenHabits : [...hiddenHabits, 'sleep'],
        ...(habitEdits.pills?.section ? { habitEdits: { ...habitEdits, pills } } : {}),
      });
    },
  },
];

export function runMigrations() {
  const done = new Set(useApp.getState().settings.migrations ?? []);
  const todo = STEPS.filter((s) => !done.has(s.id));
  if (!todo.length) return;
  for (const s of todo) s.run();
  updateSettings({ migrations: [...done, ...todo.map((s) => s.id)] });
}
