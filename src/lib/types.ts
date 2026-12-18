import type { CheckinId, ChoreSchedule, FeatureId, Habit, HabitEdit, SectionId } from './config.js';
import type { DateKey } from './dates.js';

export type AvoidAnswer = 'clean' | 'slip';
export type WorkoutType = 'gym' | 'home' | 'football';

/** Everything logged for one day. Every field is optional so partial days are valid. */
export interface DayLog {
  /** Ticks for check habits and chores. `false` = explicitly "no" (used by sleep/wake). */
  done?: Record<string, boolean>;
  /** Skippable chores skipped on this day (e.g. Paula's Choice). */
  skipped?: Record<string, boolean>;
  /** Things you marked "didn't do it", so their section can close (ticking one later still counts). */
  missed?: Record<string, boolean>;
  avoid?: Record<string, AvoidAnswer>;
  /** When you fell asleep / got up (HH:mm). `done` says whether it hit that day's target. */
  times?: Record<string, string>;
  water?: number;
  /** Count habits: how many so far (pages read, minutes…). */
  counts?: Record<string, number>;
  /** Older versions logged a number here; it still counts as "weighed in". */
  weight?: number | null;
  finMl?: number | null;
  workouts?: WorkoutType[];
  note?: string;
  /** 1 (awful) – 5 (great). Optional, used for insights. */
  mood?: number;
  /** Cravings you felt and beat, per stay-clean habit. */
  urges?: Record<string, number>;
  /** When each craving was beaten (to spot when they tend to hit). */
  urgeAt?: Record<string, number[]>;
  /** Sleep times sent from your Apple Watch via the iPhone Shortcut. */
  sleepAuto?: { asleep: string; awake: string; at: number };
  /** When each habit was ticked off — used to race yesterday's pace. */
  doneAt?: Record<string, number>;
  /** Morning / afternoon / evening check-ins, with how your energy was. */
  checkins?: Partial<Record<CheckinId, { at: number; energy: number }>>;
  /** Today's bonus quest: how many times you swapped it, and whether it's done. */
  quest?: { swap?: number; done?: boolean };
  /** XP won from the reward chest after locking the day in on time. */
  chest?: number;
  /** When you said you were done for the day (Wrap up). Optional: a day counts as logged as soon as you answer anything. */
  closedAt?: number | null;
  dayOff?: boolean;
  updatedAt?: number;
}

export interface CalEvent {
  id: string;
  title: string;
  date: DateKey;
  time?: string;
  notes?: string;
  color?: string;
  createdAt: number;
}

/** A one-off job on the calendar. If it isn't done by its day it carries over to today until it is. */
export interface Todo {
  id: string;
  title: string;
  /** The day it's planned for (null = someday: no date, never carries over or nags). */
  date: DateKey | null;
  /** A time on that day, e.g. '15:00'. */
  time?: string | null;
  /** Which of your lists it's in (Settings → To-do lists). */
  list?: string | null;
  /** Starred: shows first and gets louder in Up next. */
  important?: boolean;
  /** The day you ticked it off (missing = still to do). */
  doneOn?: DateKey | null;
  notes?: string;
  /** Repeats every N days after you do it (e.g. a haircut every 14). */
  repeat?: number | null;
  /** The next one, created when this was ticked off (removed again if you untick it). */
  next?: string | null;
  createdAt: number;
}

/** A list to sort to-dos into (Work & uni, Admin, Home…). */
export interface TodoList {
  id: string;
  name: string;
  emoji: string;
}

/** A weekly check of the credit card: what you'd spent so far this month (id = the date). */
export interface SpendEntry {
  id: DateKey;
  date: DateKey;
  spent: number;
  at: number;
}

export interface Birthday {
  id: string;
  name: string;
  month: number; // 1-12
  day: number;
  year?: number | null;
}

export interface Payment {
  id: string;
  amount: number;
  paidAt: number;
  note?: string;
}

export interface Settings {
  name: string;
  startDate: DateKey;
  /** Old versions fined £X for every day not locked in. That's gone; kept so old data still loads. */
  fineAmount?: number;
  charity: string;
  workoutTarget: number;
  finTargetMl: number;
  /** Finasteride strength in % w/v (0.025% = 0.25 mg per ml). */
  finConcentration: number;
  /** Anchor dates for every-N-weeks chores, keyed by chore id. */
  anchors?: Record<string, DateKey>;

  /** Habits you added in the app. */
  customHabits?: Habit[];
  /** Your changes to built-in habits (name, emoji, section, XP, targets…). */
  habitEdits?: Record<string, HabitEdit>;
  /** Your order for habits inside their sections (ids, first to last). */
  habitOrder?: string[];
  /** Built-in or custom habits you switched off. */
  hiddenHabits?: string[];
  /** Changed schedules for built-in chores (e.g. hoover on Sundays instead). */
  scheduleOverrides?: Record<string, ChoreSchedule>;
  /**
   * How often a daily habit is due, e.g. finasteride every 3 days. Each change applies from its date,
   * so earlier days keep the old rule. Missing = every day.
   */
  frequency?: Record<string, { from: DateKey; every: number }[]>;
  /** Credit card: monthly limit (£), the hard ceiling to stay well under, and the day the card's month starts. */
  budget?: { limit?: number; ceiling?: number; startDay?: number };
  /** Why you're quitting each stay-clean habit, shown when a craving hits. */
  reasons?: Record<string, string>;
  /** Weekend targets (Sat & Sun): asleep before / up before, e.g. '02:00' and '10:30'. */
  weekend?: { sleep?: string; wake?: string };
  /** Weekday targets (Mon–Fri mornings and the nights before): asleep before / up before ('01:00', '09:00'). */
  weekday?: { sleep?: string; wake?: string };
  /** No caffeine after this ('14:00'). */
  caffeineCutoff?: string;
  /** Days kept light: Room jobs that repeat every few days wait for the next normal day (missing = Monday and Friday). */
  easyDays?: number[];
  /** The hour each part of Today comes due (before that it's folded away as "later"). */
  sectionHours?: Partial<Record<SectionId, number>>;
  /** Parts of the app you've switched off (missing = on). */
  features?: Partial<Record<FeatureId, boolean>>;
  /** Your to-do lists (missing = the starter set). */
  todoLists?: TodoList[];
  /** Most notifications to send in a day (0 = no limit). */
  notifyMax?: number;
  /** One-off data updates already applied. */
  migrations?: string[];

  /** Link to your charity's donation page. */
  donateUrl?: string;
  /** This week's focus habit, picked in the weekly review. */
  focus?: { week: DateKey; habitId: string } | null;
  /** Monday of the last week you reviewed. */
  reviewedWeek?: DateKey;
  /** Rewards already celebrated (so each one pops once). */
  seenLevel?: number;
  seenAchievements?: string[];
  onboarded?: boolean;
  /** Only the reminder times you've changed (the rest follow the defaults and your targets). */
  reminders?: Partial<ReminderSettings>;

  /** IANA time zone of your phone, so the notification server knows your local time. */
  timeZone?: string;
  /** Web address the app was last opened on, for links in notifications. */
  appUrl?: string;
  /** Little sounds when you tick things off (missing = on; the iPhone's silent switch mutes them). */
  sounds?: boolean;
  /** Smart notifications you've switched off (missing = on). */
  notify?: Record<string, boolean>;
  /** What each stay-clean habit used to cost you per week, in £. */
  costPerWeek?: Record<string, number>;
  /** Weekly allowance for stay-clean habits (e.g. 1 a week is fine). */
  weeklyLimits?: Record<string, number>;
  /**
   * Stay-clean habits that cost a charity fine every time you slip (off unless you switch it on in the habit's sheet).
   * Only slips on or after `from` are fined, so turning it on never charges for the past.
   */
  slipFines?: Record<string, SlipFineRule>;
  /**
   * Breaks you've taken (Settings → Take a break): nothing is due, streaks pause and nothing counts against you.
   * `to: null` = on a break right now.
   */
  breaks?: Break[];
  /** The day you made a fresh start (the welcome-back screen). Missing = not shown yet. */
  freshStart?: DateKey;
  /** The reward jar: every clean day on a stay-clean habit pays you towards a treat. */
  jar?: RewardJar;
}

export interface Break {
  from: DateKey;
  to: DateKey | null;
}

export interface RewardJar {
  /** The stay-clean habit that fills it (nicotine). */
  habitId: string;
  /** What you're saving for, and what it costs. */
  goal: string;
  price: number;
  /** £ a clean day adds to start with (what it used to cost you a day). Days in a row add more, up to double. */
  perDay: number;
  /** Clean days from this day on count. */
  from: DateKey;
  /** Treats already claimed (taken out of the jar). */
  claims?: JarClaim[];
}

export interface JarClaim {
  goal: string;
  amount: number;
  at: number;
}

export interface SlipFineRule {
  amount: number;
  from: DateKey;
}

export interface ReminderSettings {
  morning: string;
  caffeine: string;
  lockIn: string;
  bedtime: string;
  weeklyJobs: boolean;
  birthdays: boolean;
}

export interface AppData {
  days: Record<DateKey, DayLog>;
  events: Record<string, CalEvent>;
  birthdays: Record<string, Birthday>;
  payments: Record<string, Payment>;
  todos: Record<string, Todo>;
  spending: Record<string, SpendEntry>;
  settings: Settings;
}
