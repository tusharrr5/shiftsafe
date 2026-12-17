/**
 * Regression tests for the correctness review (A–G). Each block names the issue it covers.
 */
import { describe, expect, it } from 'vitest';
import { analyzeShift, isBreakValid } from '../core/analysis';
import { optimizeShift, scoreHours } from '../core/optimizer';
import { assessHour } from '../core/analysis';
import { fromIstLocal } from '../core/time';
import type { BreakSuggestion, FlexHours, ForecastResponse, HourPoint, SavedPlan, ShiftSpec } from '../core/types';
import { forecastAgeMs, MAX_FORECAST_AGE_MS } from '../web/src/lib/offline';
import {
  breakForAcceptedUpdate, checkBeforeSave, checkStillApplies, plansEquivalent, resolveSelection, snapOffset, type PlanDraft,
} from '../web/src/lib/planGuards';
import { point, times } from './helpers';

const morning: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 };
const opts = (flexHours: FlexHours, now: Date) => ({ now, breakMinutes: 30, flexHours });
function clear(over: Record<string, Partial<HourPoint>> = {}): HourPoint[] {
  return times('2026-12-17T12:00', 48).map((t) => point(t, { usAqi: 90, ...over[t] }));
}
const at = (local: string) => fromIstLocal(local);
const sugg = (start: string | null): BreakSuggestion => ({
  kind: start ? 'calmest' : 'none', start, end: null, minutes: 30, comparisons: [],
  note: start ? null : 'insufficient_data', inProgress: false,
} as unknown as BreakSuggestion);

function plan(o: Partial<SavedPlan> = {}): SavedPlan {
  return {
    version: 2, cityId: 'ghaziabad', scenario: 'live', shift: morning, originalShift: morning, flexHours: 2,
    breakStart: '2026-12-18T10:00', breakMinutes: 30, savedAt: '2026-12-17T12:00:00.000Z',
    snapshot: { suggestedBreakStart: '2026-12-18T10:00' } as SavedPlan['snapshot'],
    ...o,
  };
}

describe('A. accepting an updated forecast never saves an expired break', () => {
  it('a break that followed the old suggestion moves to the new suggestion while both are in the future', () => {
    const r = breakForAcceptedUpdate(plan(), sugg('2026-12-18T12:00'), at('2026-12-18T07:00'));
    expect(r).toEqual({ outcome: 'updated', breakStart: '2026-12-18T12:00' });
  });

  it('a break the rider picked is kept while it is still in the future', () => {
    const p = plan({ breakStart: '2026-12-18T11:00' });
    expect(breakForAcceptedUpdate(p, sugg('2026-12-18T12:00'), at('2026-12-18T07:00')))
      .toEqual({ outcome: 'kept', breakStart: '2026-12-18T11:00' });
  });

  it('a completed break is kept as it was: never moved, and no second break is added', () => {
    const p = plan({ breakStart: '2026-12-18T09:00' });
    const r = breakForAcceptedUpdate(p, sugg('2026-12-18T12:00'), at('2026-12-18T10:15'));
    expect(r).toEqual({ outcome: 'already_passed', breakStart: '2026-12-18T09:00' });
  });

  it('a break that has started counts as passed too (it is happening, not upcoming)', () => {
    const p = plan({ breakStart: '2026-12-18T10:00' });
    expect(breakForAcceptedUpdate(p, sugg('2026-12-18T12:00'), at('2026-12-18T10:10')).outcome).toBe('already_passed');
  });

  it('a new suggestion that is already in the past is never used', () => {
    // Followed the suggestion; the latest suggestion (computed earlier) now lies in the past.
    const r = breakForAcceptedUpdate(plan({ breakStart: '2026-12-18T11:00', snapshot: { suggestedBreakStart: '2026-12-18T11:00' } as SavedPlan['snapshot'] }),
      sugg('2026-12-18T08:00'), at('2026-12-18T09:00'));
    expect(r).toEqual({ outcome: 'kept', breakStart: '2026-12-18T11:00' });
    expect(isBreakValid(r.breakStart!, 30, morning, at('2026-12-18T09:00'))).toBe(true);
  });

  it('with no valid break left, nothing is saved', () => {
    const corrupt = plan({ breakStart: '2026-12-18T20:00' }); // outside the shift
    expect(breakForAcceptedUpdate(corrupt, sugg(null), at('2026-12-18T07:00'))).toEqual({ outcome: 'no_valid_break', breakStart: null });
  });
});

describe('B. excluded start times are never actionable', () => {
  const now = at('2026-12-18T04:30'); // the −2 h candidate (04:00) has already started
  const opt = optimizeShift(clear(), morning, opts(2, now));

  it('the optimizer marks the started alternative as excluded', () => {
    const c = opt.candidates.find((x) => x.offsetHours === -2)!;
    expect(c.eligible).toBe(false);
    expect(c.excludedReason).toBe('started');
  });

  it('selecting it (slider, saved offset, old link) falls back to the original shift', () => {
    const r = resolveSelection(opt, -2);
    expect(r.offset).toBe(0);
    expect(r.candidate.isOriginal).toBe(true);
    expect(r.dropped).toBe(true);
  });

  it('the slider skips unavailable start times in the direction of travel', () => {
    expect(snapOffset(opt, -1, 0)).toBe(-1);
    expect(snapOffset(opt, -2, -1)).toBe(-1); // nothing usable further left: stays
    expect(snapOffset(opt, 2, 1)).toBe(2);
  });

  it('save is refused for an excluded schedule', () => {
    const c = opt.candidates.find((x) => x.offsetHours === -2)!;
    expect(checkBeforeSave({ hasForecast: true, requestIsCurrent: true, candidate: c, breakStart: '2026-12-18T08:00',
      breakMinutes: 30, shift: c.shift, now })).toBe('schedule_unavailable');
  });

  it('once the shift itself has started, no alternative can be chosen (Replan handles the rest)', () => {
    const o = optimizeShift(clear(), morning, opts(2, at('2026-12-18T07:30')));
    expect(o.explanation.code).toBe('shift_underway');
    expect(o.candidates.filter((c) => !c.isOriginal).every((c) => !c.eligible)).toBe(true);
    expect(o.recommended.isOriginal).toBe(true);
  });
});

describe('C. revalidation with a fresh clock right before saving', () => {
  it('a break that was valid when shown but has since passed blocks the save', () => {
    const shownAt = at('2026-12-18T09:50');
    const savedAt = at('2026-12-18T10:20');
    expect(isBreakValid('2026-12-18T10:00', 30, morning, shownAt)).toBe(true);
    const opt = optimizeShift(clear(), morning, opts(0, savedAt));
    expect(checkBeforeSave({ hasForecast: true, requestIsCurrent: true, candidate: opt.original,
      breakStart: '2026-12-18T10:00', breakMinutes: 30, shift: morning, now: savedAt })).toBe('break_expired');
  });

  it('a forecast that belongs to older inputs, or no forecast, blocks the save', () => {
    const now = at('2026-12-17T12:00');
    const opt = optimizeShift(clear(), morning, opts(0, now));
    const base = { candidate: opt.original, breakStart: '2026-12-18T10:00', breakMinutes: 30, shift: morning, now };
    expect(checkBeforeSave({ ...base, hasForecast: true, requestIsCurrent: false })).toBe('outdated_request');
    expect(checkBeforeSave({ ...base, hasForecast: false, requestIsCurrent: true })).toBe('no_forecast');
    expect(checkBeforeSave({ ...base, hasForecast: true, requestIsCurrent: true })).toBeNull();
  });

  it('a suggestion recomputed with the fresh clock never lies in the past', () => {
    const fresh = at('2026-12-18T10:47');
    const s = analyzeShift(clear(), morning, { now: fresh, breakMinutes: 30 }).suggestion;
    expect(s.start).not.toBeNull();
    expect(fromIstLocal(s.start!).getTime()).toBeGreaterThanOrEqual(fresh.getTime());
  });
});

describe('D. an older forecast check is never applied to a newer plan', () => {
  it('a check started before a save or delete is discarded', () => {
    const started = { seq: 3, savedAt: 'A' };
    expect(checkStillApplies(started, { seq: 3, savedAt: 'A' })).toBe(true);
    expect(checkStillApplies(started, { seq: 4, savedAt: 'B' })).toBe(false); // re-saved
    expect(checkStillApplies(started, { seq: 4, savedAt: null })).toBe(false); // deleted
    expect(checkStillApplies(started, { seq: 4, savedAt: 'A' })).toBe(false); // deleted and restored
  });
});

describe('E. saved-plan equivalence and v1 records', () => {
  const draft: PlanDraft = {
    cityId: 'ghaziabad', scenario: 'live', shift: morning, originalShift: morning, flexHours: 2,
    breakStart: '2026-12-18T10:00', breakMinutes: 30,
  };
  it('matches only when every defining field matches', () => {
    expect(plansEquivalent(plan(), draft)).toBe(true);
    expect(plansEquivalent(plan(), { ...draft, breakStart: '2026-12-18T10:30' })).toBe(false);
    expect(plansEquivalent(plan(), { ...draft, breakMinutes: 15 })).toBe(false);
    expect(plansEquivalent(plan(), { ...draft, flexHours: 1 })).toBe(false);
    expect(plansEquivalent(plan(), { ...draft, scenario: 'fog' })).toBe(false);
    expect(plansEquivalent(plan(), { ...draft, cityId: 'noida' })).toBe(false);
    expect(plansEquivalent(plan(), { ...draft, shift: { ...morning, durationHours: 7 } })).toBe(false);
    // Same worked shift, reached from a different original request: a different plan.
    expect(plansEquivalent(plan({ shift: { ...morning, startHour: 8 }, originalShift: morning }),
      { ...draft, shift: { ...morning, startHour: 8 }, originalShift: { ...morning, startHour: 7 } })).toBe(false);
  });

  it('a v1 record never counts as already saved, so saving again upgrades it', () => {
    const v1 = plan();
    delete (v1 as Partial<SavedPlan>).version;
    delete (v1 as Partial<SavedPlan>).originalShift;
    delete (v1 as Partial<SavedPlan>).flexHours;
    expect(plansEquivalent(v1, draft)).toBe(false);
    expect(plansEquivalent(null, draft)).toBe(false);
  });
});

describe('F. missing data never makes an alternative look better', () => {
  it('an alternative with less usable data than the original is excluded, even if it looks calmer', () => {
    // Fog in the original's hours; the later candidate's extra hours have NO data at all.
    const over: Record<string, Partial<HourPoint>> = {};
    for (const h of [6, 7, 8]) over[`2026-12-18T${String(h).padStart(2, '0')}:00`] = { visibilityM: 100 };
    for (const h of [14, 15]) over[`2026-12-18T${h}:00`] = { visibilityM: null, apparentC: null, gustKmh: null };
    const opt = optimizeShift(clear(over), morning, opts(2, at('2026-12-17T12:00')));
    const plus2 = opt.candidates.find((c) => c.offsetHours === 2)!;
    expect(plus2.eligible).toBe(false);
    expect(plus2.excludedReason).toBe('less_data');
    expect(opt.recommended.offsetHours).not.toBe(2);
  });

  it('unknown hours are scaled out of the score, not counted as zero', () => {
    const now = at('2026-12-17T12:00');
    const fog = point('2026-12-18T06:00', { visibilityM: 100 });
    const gap = point('2026-12-18T07:00', { visibilityM: null, apparentC: null });
    const full = scoreHours([assessHour(fog, now), assessHour(fog, now)], [1, 1]);
    const withGap = scoreHours([assessHour(fog, now), assessHour(gap, now)], [1, 1]);
    // Scaled: the known fog hour stands in for the unknown one (only the run bonus differs).
    // Counted as zero, the score would be half of the known hour's total instead.
    expect(withGap.conditionScore).toBe(full.conditionScore - 1);
    expect(withGap.conditionScore).toBeGreaterThan(full.conditionScore / 2);
    expect(withGap.coverage).toBe(0.5);
  });
});

describe('G. stale information never looks current', () => {
  it('an offline copy older than 6 hours is flagged as too old', () => {
    const data = { data: { fetchedAt: '2026-12-17T00:00:00.000Z', source: 'cache' } } as ForecastResponse;
    expect(forecastAgeMs(data, new Date('2026-12-17T06:00:01.000Z'))).toBeGreaterThan(MAX_FORECAST_AGE_MS);
    expect(forecastAgeMs(data, new Date('2026-12-17T05:59:00.000Z'))).toBeLessThan(MAX_FORECAST_AGE_MS);
  });
});
