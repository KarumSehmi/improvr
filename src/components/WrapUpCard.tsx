import { Button, Card, Collapse, Group, List, Stack, Text, Textarea, UnstyledButton } from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { IconBeach, IconCheck, IconPlayerPlayFilled } from '@tabler/icons-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { MOODS, featureOn } from '../lib/config';
import { fmt, relativeDay, type DateKey } from '../lib/dates';
import { dayOffUsedInWeek, isOpen, type DayEval } from '../lib/engine';
import { useToday, useUi } from '../lib/hooks';
import { wrapUpDay } from '../lib/lock';
import { chestReady, chestTier, reflectionPrompt } from '../lib/moments';
import { updateDay, useApp } from '../lib/store';
import { PanelHead, Tap } from './ui';
import { accent } from '../lib/style';

/** 😫 → 🤩, one tap (tap again to clear). */
export function MoodPicker({ date, mood, size = 46 }: { date: DateKey; mood: number | undefined; size?: number }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap={4}>
      {MOODS.map((m) => {
        const active = mood === m.value;
        return (
          <Tap key={m.value} aria-label={m.label} aria-pressed={active} onClick={() => updateDay(date, (l) => void (l.mood = active ? undefined : m.value))} style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
            <motion.div
              animate={{ scale: active ? 1.16 : 1, opacity: mood && !active ? 0.35 : 1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 18 }}
              style={{
                width: size,
                height: size,
                borderRadius: size * 0.34,
                display: 'grid',
                placeItems: 'center',
                fontSize: size * 0.56,
                background: active ? 'var(--brand-soft)' : 'transparent',
              }}
            >
              {m.emoji}
            </motion.div>
          </Tap>
        );
      })}
    </Group>
  );
}

/** "How can I be better tomorrow?" — saved as you type, and shown back to you tomorrow morning. */
export function NoteField({ date, note, autoFocus }: { date: DateKey; note: string; autoFocus?: boolean }) {
  const [value, setValue] = useState(note);
  const [editingDate, setEditingDate] = useState(date);
  if (editingDate !== date) {
    setEditingDate(date);
    setValue(note);
  }
  const save = useDebouncedCallback((v: string) => updateDay(date, (l) => void (l.note = v)), { delay: 600, flushOnUnmount: true });
  return (
    <Textarea
      autosize
      minRows={2}
      maxRows={6}
      label="How can I be better tomorrow?"
      placeholder={reflectionPrompt(date)}
      value={value}
      autoFocus={autoFocus}
      onChange={(ev) => {
        setValue(ev.currentTarget.value);
        save(ev.currentTarget.value);
      }}
      onBlur={() => save.flush()}
    />
  );
}

function takeDayOff(date: DateKey, label: string) {
  modals.openConfirmModal({
    title: `Take ${label} off?`,
    children: (
      <Stack gap={6}>
        <Text size="sm">One a week (Mon–Sun). On a day off:</Text>
        <List size="sm" spacing={2}>
          <List.Item>Streaks are frozen — nothing breaks, nothing counts against you</List.Item>
          <List.Item>Chores just carry over to tomorrow</List.Item>
          <List.Item>Anything you do tick still earns XP</List.Item>
        </List>
        <Text size="xs" c="dimmed">
          Need longer? Settings → Take a break pauses everything for as long as you need.
        </Text>
      </Stack>
    ),
    labels: { confirm: 'Take the day off', cancel: 'Cancel' },
    onConfirm: () =>
      updateDay(date, (l) => {
        l.dayOff = true;
      }),
  });
}

/**
 * The end of the day, all optional: how it went (one tap), a note to tomorrow-you, and "done for today".
 * Nothing needs locking in: everything you tick saves itself.
 */
export default function WrapUpCard({ date, evaluation: e }: { date: DateKey; evaluation: DayEval }) {
  const today = useToday();
  const settings = useApp((s) => s.settings);
  const days = useApp((s) => s.days);
  const [unfolded, setUnfolded] = useState(false);
  const open = isOpen(date, today);
  const usedOn = dayOffUsedInWeek(days, date);
  const label = relativeDay(date, today).toLowerCase();
  const note = e.log?.note ?? '';
  const mood = e.log?.mood;
  const left = e.items.filter((i) => i.required && !i.done && !i.missed && !i.skipped).length;
  const chestOn = featureOn(settings, 'chest');

  if (e.paused) return null;

  if (e.dayOff) {
    return (
      <Card id="lock-card" p="sm" px="md" style={{ ...accent('blue'), borderColor: 'color-mix(in srgb, var(--mantine-color-blue-5) 40%, transparent)' }}>
        <PanelHead
          emoji="🏖️"
          color="blue"
          title="Day off"
          sub="Streaks frozen, nothing counts against you. Back at it tomorrow."
          right={
            open && (
              <Button variant="default" size="compact-sm" onClick={() => updateDay(date, (l) => void (l.dayOff = false))}>
                Undo
              </Button>
            )
          }
        />
      </Card>
    );
  }

  const chest = e.log?.chest;
  const expanded = unfolded || !!mood || !!note;
  return (
    <Card id="lock-card" p="sm" px="md" style={accent('indigo')}>
      <PanelHead
        emoji={e.closed ? '✅' : '🌙'}
        color={e.closed ? 'teal' : 'indigo'}
        title={e.closed ? `Done for ${label}` : `How was ${label}?`}
        sub={e.closed ? 'Rest well. Anything else you remember still saves.' : 'Optional · one tap'}
        right={
          !e.closed &&
          e.logged && (
            <Tap onClick={() => wrapUpDay(date, e)} className="chip" style={{ color: 'var(--accent-text)', background: 'var(--accent-soft)', fontWeight: 800 }}>
              <IconCheck size={14} stroke={3} /> Done
            </Tap>
          )
        }
      />
      <div style={{ marginTop: 10 }}>
        <MoodPicker date={date} mood={mood} />
      </div>
      <Collapse expanded={expanded}>
        <div style={{ marginTop: 10 }}>
          <NoteField date={date} note={note} />
        </div>
      </Collapse>
      {chestOn && chestReady(e, today) && (
        <Button mt="sm" fullWidth variant="gradient" gradient={e.perfect ? { from: 'yellow', to: 'orange' } : undefined} onClick={() => useUi.setState({ chestDate: date })}>
          🎁 Open your {e.perfect ? 'golden ' : ''}reward chest
        </Button>
      )}
      {chest != null && (
        <Text size="sm" fw={750} mt="xs" c="var(--xp)">
          🎁 Chest: +{chest} XP ({chestTier(chest).label})
        </Text>
      )}
      <Group justify="space-between" mt={10} gap={8}>
        {!expanded ? (
          <UnstyledButton onClick={() => setUnfolded(true)}>
            <Text size="xs" fw={750} c="dimmed">
              ✍️ Note to tomorrow-you
            </Text>
          </UnstyledButton>
        ) : left > 0 && open ? (
          <UnstyledButton onClick={() => useUi.setState({ wrapDate: date })} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <IconPlayerPlayFilled size={11} color="var(--text-3)" />
            <Text size="xs" fw={750} c="dimmed">
              Go through the {left} left
            </Text>
          </UnstyledButton>
        ) : (
          <span />
        )}
        {open && (
          <UnstyledButton onClick={() => !usedOn && takeDayOff(date, label)} disabled={!!usedOn} style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: usedOn ? 0.5 : 1 }}>
            <IconBeach size={15} color="var(--mantine-color-blue-4)" />
            <Text size="xs" fw={750} c="var(--info)">
              {usedOn ? `Day off used (${fmt(usedOn, 'ddd')})` : 'Day off'}
            </Text>
          </UnstyledButton>
        )}
      </Group>
    </Card>
  );
}
