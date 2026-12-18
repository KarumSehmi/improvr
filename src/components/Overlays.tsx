/**
 * Full-screen moments: the first-run welcome, the welcome back (a fresh start), level-ups & new badges, and the
 * weekly review. Only one shows at a time, in that order of priority.
 */
import { Badge, Button, Card, Group, Modal, Progress, Select, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { achievements, type Achievement } from '../lib/achievements';
import { burst, fireworks } from '../lib/celebrate';
import { budgetStatus, money } from '../lib/budget';
import { QUOTE, clockLabel } from '../lib/config';
import { addDays, dateKey, fmt, weekStart } from '../lib/dates';
import { grade, weekStats, type Summary, type WeekStats } from '../lib/engine';
import { applyPicks, pickGroups } from '../lib/freshStart';
import { focusOutcome } from '../lib/review';
import { useSummary, useToday, useUi } from '../lib/hooks';
import { weekExtras } from '../lib/personal';
import { formatDuration } from '../lib/sleep';
import { updateSettings, useApp } from '../lib/store';

export default function Overlays() {
  const summary = useSummary();
  const today = useToday();
  const settings = useApp((s) => s.settings);
  const dayCount = useApp((s) => Object.keys(s.days).length);
  const manualReview = useUi((s) => s.reviewOpen);
  const list = useMemo(() => achievements(summary), [summary]);

  // Rewards
  const seen = settings.seenAchievements ?? [];
  const fresh = list.filter((a) => a.unlocked && !seen.includes(a.id));
  const seenLevel = settings.seenLevel ?? 1;
  const levelUp = summary.level.level > seenLevel;
  // If levels get harder you can end up below the last level you saw — catch up so the next level-up still shows.
  useEffect(() => {
    if (summary.level.level < seenLevel) updateSettings({ seenLevel: summary.level.level });
  }, [summary.level.level, seenLevel]);

  // Weekly review: once per week, as soon as there's a finished week worth reviewing
  const ws = weekStart(today);
  const lastWeek = weekStats(summary, addDays(ws, -7));
  const reviewDue = settings.reviewedWeek !== ws && lastWeek.logged >= 3;

  const welcome = !settings.onboarded && dayCount === 0;
  const comeback = !welcome && !settings.freshStart && dayCount > 0;
  const showRewards = !welcome && !comeback && (fresh.length > 0 || levelUp);
  const showReview = !welcome && !comeback && !showRewards && (reviewDue || manualReview);

  return (
    <>
      <WelcomeModal opened={welcome} />
      <FreshStartModal opened={comeback} onDone={() => updateSettings({ seenAchievements: list.filter((a) => a.unlocked).map((a) => a.id), seenLevel: summary.level.level, reviewedWeek: ws })} />
      <RewardsModal
        opened={showRewards}
        level={levelUp ? summary.level : null}
        fresh={fresh}
        onClose={() => updateSettings({ seenAchievements: list.filter((a) => a.unlocked).map((a) => a.id), seenLevel: summary.level.level })}
      />
      <ReviewModal
        opened={showReview}
        summary={summary}
        stats={lastWeek}
        before={weekStats(summary, addDays(ws, -14))}
        onClose={() => {
          useUi.setState({ reviewOpen: false });
          if (settings.reviewedWeek !== ws) updateSettings({ reviewedWeek: ws });
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------

function WelcomeModal({ opened }: { opened: boolean }) {
  const settings = useApp((s) => s.settings);
  const [name, setName] = useState(settings.name);
  const finish = () => {
    updateSettings({ name: name.trim(), onboarded: true, freshStart: dateKey(), seenLevel: 1, seenAchievements: [] });
    burst();
  };

  return (
    <Modal opened={opened} onClose={finish} withCloseButton={false} size="md" closeOnClickOutside={false}>
      <Stack>
        <div>
          <Text fz={44}>🔥</Text>
          <Title order={2}>Welcome to Improvr</Title>
          <Text c="dimmed" size="sm" fs="italic">
            {QUOTE}
          </Text>
        </div>
        <Card p="sm">
          <Stack gap={6}>
            <Text size="sm">✅ Tick off what you did. A few taps a day, whenever suits you.</Text>
            <Text size="sm">🔥 Streaks forgive one missed day. Just try not to miss two in a row.</Text>
            <Text size="sm">🌿 Need time out? Take a break in Settings and everything pauses.</Text>
            <Text size="sm">➕ Tap + to log anything from anywhere, and press and hold any habit to change it.</Text>
          </Stack>
        </Card>
        <TextInput label="What should I call you?" placeholder="Your name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Button size="lg" variant="gradient" onClick={finish}>
          Let's go
        </Button>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

/** Back after time away: what's changed, and a handful of habits to start with (the rest switched off). */
function FreshStartModal({ opened, onDone }: { opened: boolean; onDone: () => void }) {
  const settings = useApp((s) => s.settings);
  const groups = useMemo(() => pickGroups(settings), [settings]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const on = picked ?? new Set(groups.filter((g) => g.suggested).map((g) => g.key));
  const toggle = (key: string) => {
    const next = new Set(on);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };
  const finish = () => {
    updateSettings({ ...applyPicks(settings, groups, on), freshStart: dateKey() });
    onDone();
    burst();
    if (on.has('vape') && !settings.jar) setTimeout(() => useUi.setState({ jarOpen: true }), 400);
  };
  const name = settings.name?.trim();

  return (
    <Modal opened={opened} onClose={finish} withCloseButton={false} size="lg" closeOnClickOutside={false}>
      <Stack gap="md">
        <div>
          <Text fz={44}>🌱</Text>
          <Title order={2}>Welcome back{name ? `, ${name}` : ''}</Title>
          <Text c="dimmed" size="sm" mt={4}>
            Good to see you. Whatever's happened since you were last here, this is a clean slate. Go at your own pace.
          </Text>
        </div>
        <Card p="sm">
          <Stack gap={6}>
            <Text size="sm">💷 No more fines, and anything you owed is wiped.</Text>
            <Text size="sm">🌅 Day 1 starts now: streaks, score and level count from here. Your old history's still saved.</Text>
            <Text size="sm">✅ No locking in. Tick what you did, when you can.</Text>
            <Text size="sm">😴 Sleep is scored on a scale now, so close still counts.</Text>
            <Text size="sm">🫙 Nicotine-free days fill a jar towards a treat you pick.</Text>
            <Text size="sm">🔥 Streaks forgive one missed day. Just try not to miss two in a row.</Text>
          </Stack>
        </Card>
        <div>
          <Text fw={800}>Pick a few things to focus on</Text>
          <Text size="xs" c="dimmed">
            Start small. Everything else is switched off, and you can turn it back on any time in Settings.
          </Text>
        </div>
        <div className="picks">
          {groups.map((g) => (
            <button key={g.key} type="button" className="pick" data-on={on.has(g.key) || undefined} aria-pressed={on.has(g.key)} onClick={() => toggle(g.key)}>
              <span className="pick-emoji">{g.emoji}</span>
              <span style={{ minWidth: 0 }}>
                <span className="pick-label">{g.label}</span>
                {g.detail && <span className="pick-detail">{g.detail}</span>}
              </span>
            </button>
          ))}
        </div>
        <Button size="lg" variant="gradient" onClick={finish} disabled={on.size === 0}>
          {on.size === 0 ? 'Pick at least one' : `Start fresh with ${on.size}`}
        </Button>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function RewardsModal({ opened, level, fresh, onClose }: { opened: boolean; level: Summary['level'] | null; fresh: Achievement[]; onClose: () => void }) {
  useEffect(() => {
    if (opened) fireworks();
  }, [opened]);

  return (
    <Modal opened={opened} onClose={onClose} withCloseButton={false} size="md">
      <Stack align="center" gap="md" py="sm">
        {level && (
          <Stack align="center" gap={4}>
            <div className="eyebrow">Level up</div>
            <motion.div initial={{ scale: 0.3, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
              <Text fz={80} fw={900} lh={1} variant="gradient">
                {level.level}
              </Text>
            </motion.div>
            <Title order={2}>{level.title}</Title>
          </Stack>
        )}
        {fresh.length > 0 && (
          <Stack align="center" gap="sm" w="100%">
            <div className="eyebrow">{fresh.length === 1 ? 'Badge unlocked' : `${fresh.length} badges unlocked`}</div>
            <SimpleGrid cols={fresh.length === 1 ? 1 : 2} spacing="sm" w="100%">
              {fresh.slice(0, 6).map((a, i) => (
                <motion.div key={a.id} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.15 + i * 0.08 }}>
                  <Card p="sm" ta="center" className="hero">
                    <Text fz={40}>{a.emoji}</Text>
                    <Text fw={800}>{a.title}</Text>
                    <Text size="xs" c="dimmed">
                      {a.detail}
                    </Text>
                  </Card>
                </motion.div>
              ))}
            </SimpleGrid>
            {fresh.length > 6 && (
              <Text size="xs" c="dimmed">
                +{fresh.length - 6} more on the Progress page
              </Text>
            )}
          </Stack>
        )}
        <Button size="lg" variant="gradient" fullWidth onClick={onClose}>
          Let's keep going
        </Button>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function Delta({ now, before, suffix = '', invert }: { now: number | null; before: number | null; suffix?: string; invert?: boolean }) {
  if (now == null || before == null || now === before) return null;
  const up = now > before;
  const good = invert ? !up : up;
  return (
    <Text span size="xs" fw={800} c={good ? 'teal.4' : 'red.4'}>
      {' '}
      {up ? '▲' : '▼'} {Math.abs(Math.round((now - before) * 10) / 10)}
      {suffix}
    </Text>
  );
}

function Stat({ label, value, delta }: { label: string; value: string; delta?: ReactNode }) {
  return (
    <Card p="xs" radius="lg">
      <Text fw={900} fz={20}>
        {value}
        {delta}
      </Text>
      <Text size="xs" c="dimmed" fw={600}>
        {label}
      </Text>
    </Card>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The things you care about most: nicotine, sleep and the card. */
function yourWeek(summary: Summary, stats: WeekStats, card: ReturnType<typeof budgetStatus>): string[] {
  const x = weekExtras(summary, stats.start);
  const out: string[] = [];
  if (x.nicotine) {
    const n = x.nicotine;
    out.push(`🚭 ${n.clean}/${stats.days} days nicotine-free${n.urges ? ` · 💪 ${plural(n.urges, 'craving')} beaten` : ''}${n.slips ? ` · ${plural(n.slips, 'slip')}` : ''}`);
  }
  if (x.sleep) {
    out.push(`😴 Asleep around ${clockLabel(x.sleep.asleep)}, up around ${clockLabel(x.sleep.awake)} · ${formatDuration(x.sleep.mins)} a night`);
  }
  if (card.asOf) {
    const state = card.state === 'on-track' ? 'on track' : card.state === 'over-pace' ? `${money(card.vsPace)} ahead of pace` : 'over the limit';
    out.push(`💳 ${money(card.spent)} of ${money(card.limit)} on the card this month — ${state}`);
  }
  return out;
}

function ReviewModal({ opened, summary, stats, before, onClose }: { opened: boolean; summary: Summary; stats: WeekStats; before: WeekStats; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const today = useToday();
  const rated = stats.rates.filter((r) => r.required >= 3);
  const best = [...rated].sort((a, b) => b.rate - a.rate).slice(0, 3);
  const worst = [...rated].sort((a, b) => a.rate - b.rate).filter((r) => r.rate < 1).slice(0, 3);
  const [focus, setFocus] = useState<string | null>(null);
  // How did last week's focus go? (It's still stored as the focus until you pick the next one.)
  const lastFocus = settings.focus?.week === stats.start ? stats.rates.find((r) => r.habit.id === settings.focus?.habitId) : undefined;
  const lastFocusBefore = lastFocus ? before.rates.find((r) => r.habit.id === lastFocus.habit.id) : undefined;
  const focusVerdict = lastFocus ? focusOutcome(lastFocus, lastFocusBefore) : null;
  // Not there yet? Suggest sticking with it; otherwise the weakest habit is the obvious pick.
  const suggested = focusVerdict?.keep ? lastFocus!.habit.id : (worst[0]?.habit.id ?? null);
  const g = grade(stats.avgPct);
  const slips = Object.entries(stats.slips).filter(([, n]) => n > 0);
  const ws = weekStart(today);
  const spending = useApp((s) => s.spending);
  const personal = yourWeek(summary, stats, budgetStatus(spending, settings, today));

  const start = () => {
    const habitId = focus ?? suggested;
    updateSettings({ reviewedWeek: ws, focus: habitId ? { week: ws, habitId } : null });
    burst();
    onClose();
  };

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={800}>Week of {fmt(stats.start, 'D MMM')}</Text>} size="lg">
      <Stack>
        <Group wrap="nowrap" gap="md">
          <Card p="md" className="hero" style={{ flexShrink: 0 }}>
            <Text fz={48} fw={900} lh={1} ta="center" c={`${g.color}.4`}>
              {g.letter}
            </Text>
            <Text size="xs" c="dimmed" ta="center">
              {stats.avgPct ?? '—'}% avg
            </Text>
          </Card>
          <div>
            <Title order={3}>
              {stats.avgPct != null && before.avgPct != null
                ? stats.avgPct > before.avgPct
                  ? 'Better than the week before 📈'
                  : stats.avgPct === before.avgPct
                    ? 'Level with the week before'
                    : 'A step back — reset and go again'
                : 'Your first full week 🎉'}
            </Title>
            <Text size="sm" c="dimmed">
              {QUOTE}
            </Text>
          </div>
        </Group>

        <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="xs">
          <Stat label="Average score" value={`${stats.avgPct ?? '—'}%`} delta={<Delta now={stats.avgPct} before={before.avgPct} suffix="%" />} />
          <Stat label="Days logged" value={`${stats.logged}/${stats.days}`} />
          <Stat label="Gym sessions" value={`${stats.sessions}/${settings.workoutTarget}`} delta={<Delta now={stats.sessions} before={before.sessions} />} />
          <Stat label="XP earned" value={stats.xp.toLocaleString()} delta={<Delta now={stats.xp} before={before.xp} />} />
          <Stat label="Perfect days" value={String(stats.perfect)} />
          {stats.moodAvg != null && <Stat label="Mood" value={`${stats.moodAvg.toFixed(1)}/5`} delta={<Delta now={stats.moodAvg} before={before.moodAvg} />} />}
          <Stat label="Slips" value={String(slips.reduce((s, [, n]) => s + n, 0))} delta={<Delta now={slips.reduce((s, [, n]) => s + n, 0)} before={Object.values(before.slips).reduce((a, b) => a + b, 0)} invert />} />
        </SimpleGrid>

        {personal.length > 0 && (
          <div>
            <div className="eyebrow">Your week</div>
            <Stack gap={4} mt={6}>
              {personal.map((line) => (
                <Text key={line} size="sm">
                  {line}
                </Text>
              ))}
            </Stack>
          </div>
        )}

        {lastFocus && focusVerdict && (
          <Card p="sm" style={{ borderColor: `var(--mantine-color-${focusVerdict.color}-outline)` }}>
            <div className="eyebrow">🎯 Last week's focus</div>
            <Group justify="space-between" wrap="nowrap" mt={4}>
              <Text fw={800} truncate>
                {lastFocus.habit.emoji} {lastFocus.habit.label}
              </Text>
              <Text fw={900} style={{ flexShrink: 0 }}>
                {lastFocus.done}/{lastFocus.required}
                {lastFocusBefore && lastFocusBefore.required > 0 && <Delta now={Math.round(lastFocus.rate * 100)} before={Math.round(lastFocusBefore.rate * 100)} suffix="%" />}
              </Text>
            </Group>
            <Text size="sm" c="dimmed" mt={2}>
              {focusVerdict.text}
            </Text>
          </Card>
        )}

        {best.length > 0 && (
          <div>
            <div className="eyebrow">Smashed it</div>
            <Group gap={6} mt={6}>
              {best.map((r) => (
                <Badge key={r.habit.id} size="lg" variant="light" color="teal" leftSection={r.habit.emoji} style={{ textTransform: 'none' }}>
                  {r.habit.label} {r.done}/{r.required}
                </Badge>
              ))}
            </Group>
          </div>
        )}

        {worst.length > 0 && (
          <div>
            <div className="eyebrow">Needs work</div>
            <Stack gap={6} mt={6}>
              {worst.map((r) => (
                <Group key={r.habit.id} gap="xs" wrap="nowrap">
                  <Text w={24}>{r.habit.emoji}</Text>
                  <Text size="sm" style={{ flex: 1 }} truncate>
                    {r.habit.label}
                  </Text>
                  <Progress value={r.rate * 100} w={80} size="sm" color="orange" />
                  <Text size="xs" w={34} ta="right">
                    {r.done}/{r.required}
                  </Text>
                </Group>
              ))}
            </Stack>
          </div>
        )}

        {slips.length > 0 && (
          <Text size="sm" c="dimmed">
            Slips:{' '}
            {slips.map(([id, n]) => `${summary.habits.find((h) => h.id === id)?.label ?? id} ×${n}`).join(' · ')}
          </Text>
        )}

        <Select
          label="🎯 Pick one focus for this week"
          description="It gets pinned on your Today page"
          data={summary.habits.filter((h) => !h.optional).map((h) => ({ value: h.id, label: `${h.emoji} ${h.label}` }))}
          value={focus ?? suggested}
          onChange={setFocus}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
        <Button size="lg" variant="gradient" onClick={start}>
          Start the week
        </Button>
      </Stack>
    </Modal>
  );
}
