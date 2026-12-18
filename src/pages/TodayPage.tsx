import { Alert, Button, Card, Group, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlayerPlayFilled } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import CheckinStrip from '../components/Checkins';
import { DayHeader, WeekStrip } from '../components/DayHeader';
import HabitRow from '../components/HabitRow';
import JarCard from '../components/JarCard';
import Notice from '../components/Notice';
import QuestCard from '../components/QuestCard';
import TodoCard from '../components/Todos';
import TrainingCard from '../components/TrainingCard';
import UpNextCard from '../components/UpNextCard';
import WrapUpCard from '../components/WrapUpCard';
import { ScoreRing, Tap } from '../components/ui';
import { accent } from '../lib/style';
import { endBreak } from '../lib/actions';
import { birthdaysOn } from '../lib/calendar';
import { QUOTE, SECTIONS, SECTION_BY_ID, STREAK_MILESTONES, featureOn } from '../lib/config';
import { fireworks } from '../lib/celebrate';
import { addDays, diffDays, fmt, weekStart, type DateKey } from '../lib/dates';
import { currentBreak, isOpen, missedYesterday, weekStats, type DayEval, type Summary } from '../lib/engine';
import { goTo, logDate, openDay, useNow, useSummary, useToday, useUi } from '../lib/hooks';
import { logicalNow } from '../lib/moments';
import { todosOn } from '../lib/todos';
import { useApp } from '../lib/store';

/** Confetti + toasts when something good happens (derived from state changes, so it works from any tap). */
function useCelebrations(date: DateKey, e: DayEval | undefined, summary: Summary) {
  const streaks = summary.habitStreaks;
  const prev = useRef<{ date: DateKey; perfect: boolean; done: Set<string> } | null>(null);
  useEffect(() => {
    if (!e) return;
    const p = prev.current;
    const done = new Set(e.items.filter((i) => i.done).map((i) => i.habit.id));
    prev.current = { date, perfect: e.perfect, done };
    if (!p || p.date !== date) return;

    if (e.perfect && !p.perfect) {
      fireworks();
      notifications.show({ color: 'yellow', title: '🏆 Everything done!', message: '+25 bonus XP. This is who you are now.' });
      return;
    }
    // Only for something you've just ticked (not when the numbers shift for another reason).
    for (const h of summary.habits) {
      const n = streaks[h.id]?.current ?? 0;
      if (done.has(h.id) && !p.done.has(h.id) && STREAK_MILESTONES.includes(n)) {
        notifications.show({ color: 'orange', title: `🔥 ${n} in a row!`, message: `${h.emoji} ${h.label}` });
      }
    }
  }, [date, e, streaks, summary.habits]);
}

/** A few words that fit how the day's going. Never a telling-off. */
function encouragement(e: DayEval, live: boolean, hour: number): string {
  if (e.perfect) return 'Everything done. Proper day.';
  if (!e.logged) return live && hour < 12 ? 'Start with one thing.' : 'Whatever you manage today counts.';
  const left = e.required - e.completed;
  if (left === 1) return 'One left.';
  if ((e.pct ?? 0) >= 50) return 'Over halfway. Nice.';
  return 'Every tick counts. Keep going.';
}

/** The day at a glance: the score, what's done, and the streaks worth seeing. Only good news down here. */
function DaySummary({ e, summary, live, hour }: { e: DayEval; summary: Summary; live: boolean; hour: number }) {
  const pct = e.pct ?? 0;
  const free = summary.habits.some((h) => h.id === 'vape') ? (summary.habitStreaks.vape?.current ?? 0) : 0;
  const logged = summary.logStreak.current;
  const ws = weekStart(summary.today);
  const focusId = summary.settings.focus?.week === ws ? summary.settings.focus.habitId : null;
  const focus = focusId ? weekStats(summary, ws).rates.find((r) => r.habit.id === focusId) : undefined;
  const chips = [
    logged >= 2 && `🔥 ${logged} days logged`,
    free >= 1 && `🚭 ${free} day${free === 1 ? '' : 's'} nicotine-free`,
    focus && `🎯 ${focus.habit.label} ${focus.done}/${focus.required}`,
  ].filter(Boolean) as string[];
  return (
    <Card p="md" className="hero">
      <Group wrap="nowrap" gap="md" align="center">
        <ScoreRing value={e.dayOff ? 100 : pct} size={84} stroke={9} color={e.dayOff ? 'blue' : pct >= 100 ? 'teal' : 'brand'}>
          <Text fz={22} fw={900} lh={1} className="num" lts={-0.6}>
            {e.paused ? '🌿' : e.dayOff ? '🏖️' : `${pct}%`}
          </Text>
        </ScoreRing>
        <Stack gap={3} style={{ flex: 1, minWidth: 0 }}>
          <Text fz={20} fw={850} lh={1.15} lts={-0.3}>
            {e.dayOff ? (
              e.paused ? 'On a break' : 'Day off'
            ) : (
              <>
                <span className="num">{e.completed}</span>
                <Text span c="dimmed" fw={700} fz={16}>
                  {' '}
                  of {e.required} done
                </Text>
              </>
            )}
          </Text>
          <Text size="sm" fw={650} c="dimmed" lh={1.3}>
            {e.paused ? 'Nothing here counts against you.' : e.dayOff ? 'Streaks frozen. Enjoy it.' : encouragement(e, live, hour)}
          </Text>
          {e.points > 0 && (
            <Text size="xs" fw={850} c="var(--xp)">
              +{e.points} XP
            </Text>
          )}
        </Stack>
      </Group>
      {live && !e.dayOff && featureOn(summary.settings, 'checkins') && (
        <div style={{ marginTop: 12 }}>
          <CheckinStrip date={e.date} log={e.log} />
        </div>
      )}
      {chips.length > 0 && (
        <Group gap={6} mt={12}>
          {chips.map((c) => (
            <Tap key={c} className="chip" data-small onClick={() => goTo('progress')}>
              {c}
            </Tap>
          ))}
        </Group>
      )}
    </Card>
  );
}

/** While you're on a break: nothing to do, and a way back when you're ready. */
function BreakCard({ from, today }: { from: DateKey; today: DateKey }) {
  const n = diffDays(today, from) + 1;
  return (
    <Card p="lg" className="hero" style={accent('teal')}>
      <Text fz={40} lh={1}>
        🌿
      </Text>
      <Text fz={22} fw={850} mt="sm" lts={-0.3}>
        You're on a break
      </Text>
      <Text size="sm" c="dimmed" fw={600} mt={6}>
        {n === 1 ? 'Since today.' : `Day ${n}, since ${fmt(from, 'D MMMM')}.`} Nothing is due, nothing counts against you, and your streaks are paused, not lost. Look after yourself. Come
        back whenever you're ready.
      </Text>
      <Button mt="lg" size="md" variant="gradient" fullWidth onClick={() => endBreak(today)}>
        I'm ready to come back
      </Button>
    </Card>
  );
}

export default function TodayPage() {
  const today = useToday();
  const now = useNow();
  const viewDate = useUi((s) => s.viewDate);
  const summary = useSummary();
  const days = useApp((s) => s.days);
  const settings = useApp((s) => s.settings);
  const birthdays = useApp((s) => s.birthdays);
  const todos = useApp((s) => s.todos);

  const date = viewDate ?? logDate(now, summary);
  const e = summary.evalByDate[date];
  const open = isOpen(date, today);
  // Is this day "now"? (Up past midnight still counts as the day before.)
  const moment = logicalNow(new Date(now));
  const live = date === moment.date;
  const away = currentBreak(settings, today);

  useCelebrations(date, e, summary);

  const header = (
    <>
      <DayHeader date={date} summary={summary} />
      <WeekStrip selected={date} summary={summary} />
    </>
  );

  if (!e) {
    return (
      <Stack gap={14}>
        {header}
        <Alert color="gray" title={date > today ? "Can't log the future" : 'Before you started'} radius="lg">
          {date > today ? 'Come back on the day.' : `Tracking started on ${fmt(settings.startDate, 'D MMM YYYY')}. You can change the start date in Settings.`}
        </Alert>
      </Stack>
    );
  }

  if (away && e.paused && !viewDate) {
    return (
      <Stack gap={14} maw={560}>
        {header}
        <BreakCard from={away.from} today={today} />
      </Stack>
    );
  }

  const prevNote = days[addDays(date, -1)]?.note?.trim();
  const outside = date < addDays(today, -6);
  const bdays = date === today ? birthdaysOn(birthdays, today) : [];
  const items = e.items.filter((i) => i.visible);
  const left = items.filter((i) => i.required && !i.done && !i.missed && !i.skipped).length;
  const ws = weekStart(today);
  const focusId = settings.focus?.week === ws ? settings.focus.habitId : null;
  // A short list reads best as one list; a long one gets small headings for the parts of the day.
  const headings = items.length > 7;
  const vape = items.some((i) => i.habit.id === 'vape');
  const hasTodos = date === today && todosOn(todos, today, today).length > 0;

  return (
    <div className="today-grid">
      <div className="today-col">
        {header}

        {outside && <Notice emoji="📅" color="violet" title={`Viewing ${fmt(date, 'dddd D MMM YYYY')}`} action={{ label: 'Today', onClick: () => openDay(null) }} />}
        {e.paused && <Notice emoji="🌿" color="teal" title="This day was part of a break" sub="Nothing here counts against you. Anything you fill in still counts for you." />}
        {summary.owed > 0 && <Notice emoji="💷" color="orange" title={`£${summary.owed} to ${settings.charity}`} sub="From the slip fine you set" action={{ label: 'See', onClick: () => goTo('progress', { progressTab: 'money' }) }} />}
        {bdays.length > 0 && <Notice emoji="🎂" color="pink" title={`It's ${bdays.map((b) => b.name).join(' & ')}'s birthday today`} sub="Send a message!" />}

        <DaySummary e={e} summary={summary} live={live} hour={moment.hour} />

        {prevNote && (
          <div style={{ ...accent('violet'), borderLeft: '3px solid var(--accent)', padding: '2px 0 2px 12px' }}>
            <div className="eyebrow">Note from {date === today ? 'yesterday' : 'the day before'}</div>
            <Text size="sm" fw={650} mt={2}>
              {prevNote}
            </Text>
          </div>
        )}

        {open && featureOn(settings, 'upnext') && <UpNextCard date={date} evaluation={e} summary={summary} />}

        {hasTodos && <TodoCard today={today} />}
      </div>

      <div className="today-col">
        {items.length > 0 && (
          <Card p="sm" px="md" id="your-list">
            <Group justify="space-between" mb={2} wrap="nowrap">
              <div className="eyebrow">{live ? 'Today' : fmt(date, 'dddd')}</div>
              {open && left > 1 && !e.dayOff && (
                <Tap className="chip" data-small onClick={() => useUi.setState({ wrapDate: date })}>
                  <IconPlayerPlayFilled size={11} /> One at a time
                </Tap>
              )}
            </Group>
            {SECTIONS.map((sec) => {
              const rows = items.filter((i) => i.habit.section === sec.id);
              if (!rows.length) return null;
              return (
                <div key={sec.id} id={`section-${sec.id}`}>
                  {headings && (
                    <div className="eyebrow" style={{ ...accent(sec.color), color: 'var(--accent-text)', marginTop: 12, marginBottom: 2 }}>
                      {sec.emoji} {sec.title}
                    </div>
                  )}
                  {rows.map((item) => {
                    const streak = summary.habitStreaks[item.habit.id];
                    return (
                      <HabitRow
                        key={item.habit.id}
                        item={item}
                        date={date}
                        log={e.log}
                        streak={streak}
                        color={SECTION_BY_ID[item.habit.section].color}
                        focus={item.habit.id === focusId}
                        atRisk={streak.current >= 2 && !item.done && item.required && missedYesterday(summary, item.habit.id, date)}
                      />
                    );
                  })}
                </div>
              );
            })}
          </Card>
        )}

        {vape && featureOn(settings, 'jar') && <JarCard />}

        {settings.workoutTarget > 0 && <TrainingCard date={date} streak={summary.trainingStreak} />}

        {featureOn(settings, 'quest') && open && !e.dayOff && <QuestCard date={date} log={e.log} />}

        <WrapUpCard date={date} evaluation={e} />

        <Text size="xs" c="dimmed" ta="center" fs="italic" mt="sm">
          “{QUOTE}”
        </Text>
      </div>
    </div>
  );
}
