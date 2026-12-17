/**
 * H. Every calculation uses Asia/Kolkata, whatever the device timezone. These run the same inputs
 * under timezones far from India (Node applies process.env.TZ changes at runtime).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { analyzeShift, shiftSlots } from '../core/analysis';
import { optimizeShift } from '../core/optimizer';
import { replanShift } from '../core/replan';
import { fromIstLocal, istDate, toIstLocal } from '../core/time';
import type { ShiftSpec } from '../core/types';
import { fmtTime } from '../web/src/format';
import { startedAtOptions } from '../web/src/components/QuickSetup';
import { point, times } from './helpers';

const original = process.env.TZ;
afterAll(() => { process.env.TZ = original; });

const shift: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 };
const points = times('2026-12-17T12:00', 48).map((t) =>
  point(t, ['2026-12-18T06:00', '2026-12-18T07:00'].includes(t) ? { visibilityM: 90 } : {}));

function snapshot() {
  const now = new Date('2026-12-17T18:45:00Z'); // 00:15 IST on 18 Dec
  const opt = optimizeShift(points, shift, { now, breakMinutes: 30, flexHours: 2 });
  const a = analyzeShift(points, shift, { now, breakMinutes: 30 });
  const r = replanShift({ shift, originalShift: shift, flexHours: 2, breakStart: '2026-12-18T10:00', breakMinutes: 30,
    points, now: fromIstLocal('2026-12-18T08:10'), forecast: { source: 'live', fetchedAt: '2026-12-18T02:30:00Z' } });
  return {
    local: toIstLocal(now), date: istDate(now), slots: shiftSlots(shift),
    rec: opt.recommended.start, high: opt.original.highConcernHours, brk: a.suggestion.start,
    replan: [r.elapsedMinutes, r.currentHour, r.recommendedPauseHours],
    label: fmtTime('2026-12-18T06:00', 'en'), started: startedAtOptions(now, 3),
  };
}

describe('H. timezone independence', () => {
  it('gives identical results in Kolkata, Los Angeles, Kiritimati and UTC', () => {
    process.env.TZ = 'Asia/Kolkata';
    const base = snapshot();
    expect(base.local).toBe('2026-12-18T00:15');
    expect(base.date).toBe('2026-12-18');
    expect(base.label).toMatch(/6:00\s?am/i);
    expect(base.started).toEqual(['2026-12-18T00:00', '2026-12-17T23:00', '2026-12-17T22:00']);
    for (const tz of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
      process.env.TZ = tz;
      // Confirm the zone really changed, so the test is meaningful.
      expect(new Date('2026-12-17T18:45:00Z').getTimezoneOffset(), tz).not.toBe(-330);
      expect(snapshot(), tz).toEqual(base);
    }
  });
});
