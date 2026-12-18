import { notifications } from '@mantine/notifications';
import { burst } from './celebrate';
import { featureOn } from './config';
import type { DateKey } from './dates';
import type { DayEval } from './engine';
import { useUi } from './hooks';
import { updateDay, useApp } from './store';

/**
 * "That's me for today": optional. Everything you tick already saves itself, and there's no deadline —
 * this just folds the day away (and opens the reward chest, if that's on).
 */
export function wrapUpDay(date: DateKey, e: DayEval) {
  if (e.closed) return;
  updateDay(date, (l) => {
    l.closedAt ??= Date.now();
  });
  burst();
  notifications.show({ color: 'teal', title: 'Done for the day ✅', message: 'Rest well. Anything else you remember still saves.' });
  if (!e.dayOff && featureOn(useApp.getState().settings, 'chest')) setTimeout(() => useUi.setState({ chestDate: date }), 900);
}
