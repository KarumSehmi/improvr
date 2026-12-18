/**
 * The reward jar on Today, and its sheet: pick a treat, say what nicotine used to cost you, and every
 * nicotine-free day pays into the jar (more for days in a row). A slip never takes anything out.
 */
import { Button, Card, Group, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { fireworks } from '../lib/celebrate';
import { dateKey, fmt } from '../lib/dates';
import { useToday, useUi } from '../lib/hooks';
import { JAR_DOUBLE_AFTER, daysToGo, jarDayValue, jarState, newJar, pounds } from '../lib/jar';
import { updateSettings, useApp } from '../lib/store';
import { accent } from '../lib/style';
import type { RewardJar } from '../lib/types';
import { Bar, PanelHead, Sheet, Tap } from './ui';

const HABIT = 'vape';

const openJar = () => useUi.setState({ jarOpen: true });

/** On Today, under your list. */
export default function JarCard() {
  const today = useToday();
  const jar = useApp((s) => s.settings.jar);
  const days = useApp((s) => s.days);

  if (!jar) {
    return (
      <Card p="sm" px="md" style={accent('yellow')}>
        <PanelHead
          emoji="🫙"
          color="yellow"
          title="Get paid to stay off nicotine"
          sub="Every nicotine-free day puts money in a jar towards a treat you pick."
          onClick={openJar}
          right={
            <Tap onClick={openJar} className="chip" style={{ color: 'var(--accent-text)', background: 'var(--accent-soft)', fontWeight: 800 }}>
              Set up
            </Tap>
          }
        />
      </Card>
    );
  }

  const s = jarState(jar, days, today);
  const left = daysToGo(jar, s);
  return (
    <Card p="sm" px="md" style={accent('yellow')}>
      <PanelHead
        emoji="🫙"
        color="yellow"
        onClick={openJar}
        title={
          <>
            <span className="num">{pounds(s.total)}</span> <span style={{ color: 'var(--text-3)', fontWeight: 700 }}>of {pounds(jar.price)}</span>
          </>
        }
        sub={s.ready ? `🎉 You've earned ${jar.goal || 'your treat'}` : `towards ${jar.goal || 'your treat'}${left ? ` · about ${left} clean day${left === 1 ? '' : 's'} to go` : ''}`}
        right={
          s.ready ? (
            <Tap onClick={openJar} className="chip" style={{ color: 'var(--accent-text)', background: 'var(--accent-soft)', fontWeight: 800 }}>
              Claim
            </Tap>
          ) : (
            <Text size="sm" fw={850} c={s.today != null ? 'var(--good)' : 'var(--text-2)'} className="num" style={{ flexShrink: 0 }}>
              {s.today != null ? `+${pounds(s.today)} ✓` : `+${pounds(s.next)}`}
            </Text>
          )
        }
      />
      <div style={{ marginTop: 10 }}>
        <Bar value={s.progress * 100} color="yellow" h={8} />
      </div>
      <Text size="xs" c="dimmed" fw={600} mt={6}>
        {s.today != null
          ? s.run >= 2
            ? `🔥 ${s.run} days in a row. Tomorrow adds ${pounds(s.next)}.`
            : `Tomorrow adds ${pounds(s.next)}, and more every day in a row.`
          : `A clean day today adds ${pounds(s.next)}${s.run ? ` (${s.run + 1} in a row)` : ''}.`}
      </Text>
    </Card>
  );
}

/** Set up or change the jar, see how it works, and claim the treat. */
export function JarSheet() {
  const opened = useUi((s) => s.jarOpen);
  const close = () => useUi.setState({ jarOpen: false });
  return (
    <Sheet opened={opened} onClose={close} title="🫙 Reward jar">
      {opened && <JarForm close={close} />}
    </Sheet>
  );
}

function JarForm({ close }: { close: () => void }) {
  const today = useToday();
  const settings = useApp((s) => s.settings);
  const days = useApp((s) => s.days);
  const jar = settings.jar;
  const weeklyCost = settings.costPerWeek?.[HABIT];
  const [goal, setGoal] = useState(jar?.goal ?? '');
  const [price, setPrice] = useState<number | string>(jar?.price ?? '');
  const [weekly, setWeekly] = useState<number | string>(jar ? Math.round(jar.perDay * 7 * 100) / 100 : (weeklyCost ?? ''));
  const perDay = Number(weekly) / 7;
  const valid = goal.trim() !== '' && Number(price) > 0 && perDay > 0;

  const save = () => {
    if (!valid) return;
    const next: RewardJar = jar ? { ...jar, goal: goal.trim(), price: Number(price), perDay: Math.round(perDay * 100) / 100 } : newJar(HABIT, goal, Number(price), perDay, dateKey());
    updateSettings({ jar: next, costPerWeek: { ...settings.costPerWeek, [HABIT]: Number(weekly) } });
    notifications.show({ color: 'yellow', title: jar ? 'Jar updated 🫙' : 'Jar started 🫙', message: `Every nicotine-free day now pays towards ${next.goal}.` });
    close();
  };

  const state = jar ? jarState(jar, days, today) : null;
  const claim = () => {
    if (!jar || !state?.ready) return;
    updateSettings({ jar: { ...jar, claims: [...(jar.claims ?? []), { goal: jar.goal, amount: jar.price, at: Date.now() }] } });
    fireworks();
    notifications.show({ color: 'yellow', autoClose: 8000, title: `🎉 Go and get ${jar.goal}`, message: `You earned it: ${state.days} nicotine-free days. Pick your next treat whenever you like.` });
    setGoal('');
    setPrice('');
  };

  return (
    <Stack gap="md">
      {state && jar && (
        <Card p="md" style={accent('yellow')}>
          <Group justify="space-between" align="flex-end">
            <div>
              <div className="eyebrow">In the jar</div>
              <Text fz={34} fw={900} lh={1.1} className="num">
                {pounds(state.total)}
              </Text>
            </div>
            <Text size="sm" c="dimmed" fw={700} ta="right">
              {state.days} clean day{state.days === 1 ? '' : 's'}
              <br />
              since {fmt(jar.from, 'D MMM')}
            </Text>
          </Group>
          <div style={{ marginTop: 10 }}>
            <Bar value={state.progress * 100} color="yellow" h={8} />
          </div>
          {state.ready ? (
            <Button mt="md" fullWidth size="md" variant="gradient" gradient={{ from: 'yellow', to: 'orange' }} onClick={claim}>
              🎉 I've treated myself to {jar.goal} ({pounds(jar.price)})
            </Button>
          ) : (
            <Text size="xs" c="dimmed" fw={600} mt={8}>
              {pounds(Math.max(0, jar.price - state.total))} to go for {jar.goal}.
            </Text>
          )}
        </Card>
      )}

      <Text size="sm" c="dimmed">
        Every nicotine-free day pays you what nicotine used to cost you, and more for days in a row: double after a week. A slip never takes
        anything out, it just starts the bonus again. It's your money, so move it into a savings pot as it builds up and spend it on the treat.
      </Text>

      <TextInput label="What are you saving for?" placeholder="New trainers, a gig, AirPods…" value={goal} onChange={(e) => setGoal(e.currentTarget.value)} size="md" />
      <NumberInput label="What does it cost?" prefix="£" min={1} value={price} onChange={setPrice} size="md" inputMode="decimal" thousandSeparator="," />
      <NumberInput
        label="What did nicotine cost you a week?"
        description={perDay > 0 ? `So a clean day adds ${pounds(perDay)}, rising to ${pounds(jarDayValue(perDay, JAR_DOUBLE_AFTER + 1))} after a week in a row.` : 'Vapes, pouches, whatever it was.'}
        prefix="£"
        min={1}
        value={weekly}
        onChange={setWeekly}
        size="md"
        inputMode="decimal"
      />
      <Button size="lg" variant="gradient" disabled={!valid} onClick={save}>
        {jar ? 'Save' : 'Start the jar'}
      </Button>

      {jar?.claims?.length ? (
        <Stack gap={2}>
          <div className="eyebrow">Treats you've earned</div>
          {[...jar.claims].reverse().map((c) => (
            <Text key={c.at} size="sm" fw={600}>
              🎁 {c.goal} · {pounds(c.amount)} · {fmt(dateKey(new Date(c.at)), 'D MMM YYYY')}
            </Text>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}
