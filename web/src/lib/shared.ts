import { addMinutesLocal, istDate } from '../../../core/time';
import type { SavedPlan } from '../../../core/types';
import type { MsgKey } from '../i18n';

export type T = (key: MsgKey, params?: Record<string, string | number>) => string;

export function dates(now: Date) {
  const today = istDate(now);
  return { today, tomorrow: addMinutesLocal(`${today}T00:00`, 24 * 60).slice(0, 10) };
}

export type PlanState =
  | { status: 'loading' } | { status: 'none' } | { status: 'error'; copy: SavedPlan | null }
  | { status: 'loaded'; plan: SavedPlan };
