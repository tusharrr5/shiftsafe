import { addMinutesLocal, toIstLocal } from '../../../core/time';

export type SetupMode = 'fixed' | 'flexible' | 'working';

/** Start times for "Already working": the current hour back to the start of a shift this long. */
export function startedAtOptions(now: Date, durationHours: number): string[] {
  const hour = `${toIstLocal(now).slice(0, 13)}:00`;
  return Array.from({ length: Math.max(1, durationHours) }, (_, k) => addMinutesLocal(hour, -k * 60));
}
