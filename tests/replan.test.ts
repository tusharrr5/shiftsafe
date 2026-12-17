import { describe, expect, it } from 'vitest';
import { validateReplan } from '../core/api';
import { replanShift, type ReplanInput } from '../core/replan';
import { simulateScenario } from '../core/simulate';
import { fromIstLocal } from '../core/time';
import type { HourPoint, ShiftSpec } from '../core/types';
import { point, times } from './helpers';

const shift: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 }; // 06:00–14:00
const at = (l: string) => fromIstLocal(l);
const iso = (l: string) => at(l).toISOString();

function pts(over: Record<number, Partial<HourPoint>> = {}, start = '2026-12-17T20:00', n = 30): HourPoint[] {
  return times(start, n).map((t) => {
    const h = Number(t.slice(11, 13));
    return point(t, t.startsWith('2026-12-18') ? over[h] : undefined);
  });
}
const fog = (hours: number[], vis = 80) => Object.fromEntries(hours.map((h) => [h, { visibilityM: vis }]));

function input(o: Partial<ReplanInput> = {}): ReplanInput {
  return {
    shift, originalShift: shift, flexHours: 2, breakStart: '2026-12-18T11:00', breakMinutes: 30,
    points: pts(), now: at('2026-12-18T08:20'),
    forecast: { source: 'live', fetchedAt: iso('2026-12-18T08:00') }, ...o,
  };
}

describe('Replan: shift state', () => {
  it('is not offered before the shift starts or after it ends', () => {
    expect(replanShift(input({ now: at('2026-12-18T05:59') })).status).toBe('not_started');
    expect(replanShift(input({ now: at('2026-12-18T14:00') })).status).toBe('finished');
  });

  it('splits completed, current and future hours and counts elapsed/remaining time', () => {
    const r = replanShift(input());
    expect(r.status).toBe('active');
    expect(r.elapsedMinutes).toBe(140);
    expect(r.remainingMinutes).toBe(340);
    expect(r.completedHours).toEqual(['2026-12-18T06:00', '2026-12-18T07:00']);
    expect(r.currentHour).toBe('2026-12-18T08:00');
    expect(r.futureHours[0]).toBe('2026-12-18T09:00');
    expect(r.futureHours).toHaveLength(5);
  });

  it('judges only the remaining hours: fog already worked through does not count', () => {
    const r = replanShift(input({ points: pts(fog([6, 7])) }));
    expect(r.remaining!.highConcernHours).toBe(0);
    const ahead = replanShift(input({ points: pts(fog([10, 11])) }));
    expect(ahead.remaining!.highConcernHours).toBe(2);
    expect(ahead.remaining!.nextHighConcern).toBe('2026-12-18T10:00');
  });

  it('uses the whole-hour forecast for the hour in progress (no minute-level precision)', () => {
    const r = replanShift(input({ points: pts(fog([8])), now: at('2026-12-18T08:50') }));
    expect(r.currentHour).toBe('2026-12-18T08:00');
    expect(r.remaining!.highConcernHours).toBe(1);
  });

  it('handles an overnight shift across midnight', () => {
    const night: ShiftSpec = { date: '2026-12-17', startHour: 22, durationHours: 8 }; // 22:00–06:00
    const r = replanShift(input({ shift: night, originalShift: night, breakStart: '2026-12-18T02:00', now: at('2026-12-18T01:30') }));
    expect(r.status).toBe('active');
    expect(r.elapsedMinutes).toBe(210);
    expect(r.currentHour).toBe('2026-12-18T01:00');
    expect(r.completedHours).toEqual(['2026-12-17T22:00', '2026-12-17T23:00', '2026-12-18T00:00']);
    expect(r.shiftEnd).toBe('2026-12-18T06:00');
    expect(r.breakState).toBe('upcoming');
  });

  it('a shift ending within the hour gets no reschedule option', () => {
    const r = replanShift(input({ now: at('2026-12-18T13:20'), points: pts(fog([13])) }));
    expect(r.endingSoon).toBe(true);
    expect(r.reschedule).toEqual([]);
  });
});

describe('Replan: breaks', () => {
  it('a planned break whose time is over is assumed taken: no extra break is offered', () => {
    const r = replanShift(input({ breakStart: '2026-12-18T07:00', points: pts(fog([10])) }));
    expect(r.breakState).toBe('taken');
    expect(r.breakAssumed).toBe(true);
    expect(r.adjustBreak.available).toBe(false);
    expect(r.adjustBreak.reason).toBe('break_over');
  });

  it('the rider saying the break was taken early also stops any new break', () => {
    const r = replanShift(input({ breakTaken: true }));
    expect(r.breakState).toBe('taken');
    expect(r.adjustBreak.available).toBe(false);
  });

  it('a missed break (rider says so) can be placed again, but only in the future', () => {
    const now = at('2026-12-18T09:40');
    const r = replanShift(input({ breakStart: '2026-12-18T07:00', breakTaken: false, now }));
    expect(r.breakState).toBe('missed');
    expect(r.adjustBreak.available).toBe(true);
    expect(at(r.adjustBreak.start!).getTime()).toBeGreaterThanOrEqual(now.getTime());
  });

  it('an upcoming break moves to the hardest remaining hour (off the road in the worst fog), never into the past', () => {
    const now = at('2026-12-18T08:20');
    const r = replanShift(input({ points: pts(fog([9])), now }));
    expect(r.adjustBreak.available).toBe(true);
    expect(r.adjustBreak.start).toBe('2026-12-18T09:00');
    expect(at(r.adjustBreak.start!).getTime()).toBeGreaterThanOrEqual(now.getTime());
  });

  it('an upcoming break already at the best remaining time is left alone', () => {
    const r = replanShift(input({ points: pts(fog([11])) }));
    expect(r.adjustBreak.available).toBe(false);
    expect(r.adjustBreak.reason).toBe('already_best');
  });

  it('a break that is happening now is not moved', () => {
    const r = replanShift(input({ now: at('2026-12-18T11:10') }));
    expect(r.breakState).toBe('in_progress');
    expect(r.adjustBreak.reason).toBe('break_in_progress');
  });
});

describe('Replan: rescheduling the remaining hours', () => {
  it('pauses from the next full hour and finishes later, within flexibility', () => {
    const r = replanShift(input({ points: pts(fog([9, 10])) }));
    expect(r.recommendedPauseHours).toBe(2);
    const o = r.reschedule.find((x) => x.pauseHours === 2)!;
    expect(o.pauseStart).toBe('2026-12-18T09:00');
    expect(o.resumeAt).toBe('2026-12-18T11:00');
    expect(o.newEnd).toBe('2026-12-18T16:00');
    expect(o.highConcernHours).toBe(0);
    expect(r.rescheduleBaseline!.highConcernHours).toBe(2);
    // Completed work is never moved: the pause starts after "now".
    expect(at(o.pauseStart).getTime()).toBeGreaterThan(at('2026-12-18T08:20').getTime());
  });

  it('a fixed shift is never rescheduled (no assumption that the rider can work later)', () => {
    const r = replanShift(input({ flexHours: 0, points: pts(fog([9, 10])) }));
    expect(r.fixedShift).toBe(true);
    expect(r.reschedule).toEqual([]);
    expect(r.recommendedPauseHours).toBeNull();
  });

  it('flexibility is measured from the original request: an already-moved shift cannot finish later still', () => {
    const moved: ShiftSpec = { ...shift, startHour: 8 }; // already +2 h from the original 06:00
    const r = replanShift(input({ shift: moved, now: at('2026-12-18T09:20'), breakStart: '2026-12-18T13:00', points: pts(fog([10, 11])) }));
    expect(r.latestFinish).toBe('2026-12-18T16:00');
    expect(r.reschedule.every((o) => !o.eligible && o.excludedReason === 'outside_flexibility')).toBe(true);
    expect(r.recommendedPauseHours).toBeNull();
  });

  it('a later block with less data is not offered (missing hours never look easier)', () => {
    const gaps = Object.fromEntries([14, 15].map((h) => [h, { visibilityM: null, apparentC: null }]));
    const r = replanShift(input({ points: pts({ ...fog([9]), ...gaps }) }));
    expect(r.reschedule.find((o) => o.pauseHours === 2)!.excludedReason).toBe('less_data');
  });

  it('is not suggested when pausing makes no meaningful difference', () => {
    const r = replanShift(input());
    expect(r.recommendedPauseHours).toBeNull();
  });
});

describe('Replan: forecast problems', () => {
  it('missing forecast → no recommendation', () => {
    const r = replanShift(input({ forecast: null }));
    expect(r.status).toBe('unavailable');
    expect(r.unavailableReason).toBe('missing_forecast');
  });

  it('a forecast older than 6 hours is treated as expired', () => {
    const r = replanShift(input({ forecast: { source: 'stale', fetchedAt: iso('2026-12-18T02:00') } }));
    expect(r.unavailableReason).toBe('expired_forecast');
  });

  it('a stale but usable forecast is labelled', () => {
    const r = replanShift(input({ forecast: { source: 'stale', fetchedAt: iso('2026-12-18T05:00') } }));
    expect(r.status).toBe('active');
    expect(r.staleForecast).toBe(true);
  });

  it('insufficient coverage → no options', () => {
    const gaps = Object.fromEntries([9, 10, 11, 12, 13].map((h) => [h, { visibilityM: null }]));
    const r = replanShift(input({ points: pts(gaps) }));
    expect(r.reliable).toBe(false);
    expect(r.adjustBreak.available).toBe(false);
    expect(r.reschedule).toEqual([]);
  });
});

describe('Replan: demo scenario and API validation', () => {
  it('the active-shift demo is deterministic: dense fog 3–4 hours after the shift starts', () => {
    const s: ShiftSpec = { date: '2026-12-18', startHour: 7, durationHours: 8 };
    const a = simulateScenario('active', s, 'ghaziabad');
    const b = simulateScenario('active', s, 'ghaziabad');
    expect(a).toEqual(b);
    const vis = (h: string) => a.find((p) => p.time === `2026-12-18T${h}:00`)!.visibilityM;
    expect(vis('10')).toBeLessThan(200);
    expect(vis('11')).toBeLessThan(200);
    expect(vis('07')).toBeGreaterThan(1000);
    // Two hours in, Replan sees the fog ahead and can suggest a pause within ±2 h.
    const r = replanShift(input({ shift: s, originalShift: s, breakStart: '2026-12-18T12:00', points: a,
      now: at('2026-12-18T09:05'), forecast: { source: 'simulated', fetchedAt: iso('2026-12-18T09:00') } }));
    expect(r.remaining!.highConcernHours).toBeGreaterThanOrEqual(2);
    expect(r.recommendedPauseHours).not.toBeNull();
  });

  const now = at('2026-12-18T08:20');
  const ok = { choice: 'reschedule', pauseStart: '2026-12-18T09:00', pauseHours: 2, resumeAt: '2026-12-18T11:00', newEnd: '2026-12-18T16:00' };
  it('accepts a valid reschedule and stamps it with the server time', () => {
    const r = validateReplan({ ...ok, decidedAt: '1999-01-01T00:00:00Z' }, shift, shift, 2, now);
    expect(typeof r).toBe('object');
    expect((r as { decidedAt: string }).decidedAt).toBe(now.toISOString());
  });
  it('rejects a finish beyond flexibility, a fixed shift, a changed working time and a half-hour pause', () => {
    expect(validateReplan({ ...ok, pauseHours: 3, resumeAt: '2026-12-18T12:00', newEnd: '2026-12-18T17:00' }, shift, shift, 2, now)).toMatch(/flexibility/);
    expect(validateReplan(ok, shift, shift, 0, now)).toMatch(/flexibility/);
    expect(validateReplan({ ...ok, newEnd: '2026-12-18T15:00' }, shift, shift, 2, now)).toMatch(/working time/);
    expect(validateReplan({ ...ok, pauseStart: '2026-12-18T09:30' }, shift, shift, 2, now)).toMatch(/whole hour/);
    expect(validateReplan({ ...ok, pauseStart: '2026-12-18T06:00' }, shift, shift, 2, now)).toMatch(/inside the shift/);
    expect(validateReplan({ choice: 'extend' }, shift, shift, 2, now)).toMatch(/choice/);
  });
});
