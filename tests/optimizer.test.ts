import { describe, expect, it } from 'vitest';
import { analyzeShift, isBreakValid, shiftSlots } from '../core/analysis';
import { diffCandidates } from '../core/comparison';
import {
  MIN_COVERAGE, evaluateCandidate, optimizeShift, rankCandidates, shiftAtOffset, workedFractions,
} from '../core/optimizer';
import { simulateScenario } from '../core/simulate';
import { fromIstLocal } from '../core/time';
import type { CandidateResult, FlexHours, HourPoint, ShiftSpec } from '../core/types';
import { point, times } from './helpers';

const NOW = fromIstLocal('2026-12-17T17:00');
const morning: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 };
const opts = (flexHours: FlexHours, now = NOW) => ({ now, breakMinutes: 30, flexHours });

/** Plain clear points for 2026-12-17 12:00 → 2026-12-19 12:00, with optional per-time overrides. */
function clear(over: Record<string, Partial<HourPoint>> = {}): HourPoint[] {
  return times('2026-12-17T12:00', 48).map((t) => point(t, { usAqi: 90, ...over[t] }));
}
const fogAt = (hours: number[], vis = 100) =>
  Object.fromEntries(hours.map((h) => [`2026-12-18T${String(h).padStart(2, '0')}:00`, { visibilityM: vis }]));

describe('optimizer: candidates', () => {
  it('evaluates every whole-hour offset within flexibility and keeps worked hours unchanged', () => {
    const r = optimizeShift(clear(), morning, opts(2));
    expect(r.candidates.map((c) => c.offsetHours)).toEqual([-2, -1, 0, 1, 2]);
    for (const c of r.candidates) {
      expect(c.shift.durationHours).toBe(8);
      expect(shiftSlots(c.shift)).toHaveLength(8);
    }
    expect(r.candidates.map((c) => c.start)).toEqual([
      '2026-12-18T04:00', '2026-12-18T05:00', '2026-12-18T06:00', '2026-12-18T07:00', '2026-12-18T08:00',
    ]);
  });

  it('a fixed shift (flex 0) is never moved', () => {
    const r = optimizeShift(clear(fogAt([6, 7, 8])), morning, opts(0));
    expect(r.candidates).toHaveLength(1);
    expect(r.explanation.code).toBe('fixed_shift');
    expect(r.recommended.isOriginal).toBe(true);
  });

  it('flexible shift moves away from dense fog and explains why', () => {
    const r = optimizeShift(clear(fogAt([6, 7])), morning, opts(2));
    expect(r.recommended.offsetHours).toBe(2);
    expect(r.explanation).toMatchObject({ code: 'shift_later', hours: 2, avoidedHigh: 2 });
    expect(r.changedHours.removed).toEqual(['2026-12-18T06:00', '2026-12-18T07:00']);
    expect(r.changedHours.added).toEqual(['2026-12-18T14:00', '2026-12-18T15:00']);
  });

  it('suggests an earlier start when the fog is at the end of the shift', () => {
    const r = optimizeShift(clear(fogAt([12, 13])), morning, opts(3));
    expect(r.explanation.code).toBe('shift_earlier');
    expect(r.recommended.offsetHours).toBeLessThan(0);
    expect(r.recommended.highConcernHours).toBe(0);
  });

  it('keeps the shift when nothing meaningfully improves', () => {
    const r = optimizeShift(clear(), morning, opts(3));
    expect(['keep_best', 'keep_no_improvement']).toContain(r.explanation.code);
    expect(r.recommended.isOriginal).toBe(true);
    expect(r.differences).toEqual([]);
  });

  it('does not move for a tiny score difference (needs one fewer high-concern hour or a score drop of 3)', () => {
    // A single "watch" hour of cold at the start: moving would only shave a little off the score.
    const r = optimizeShift(clear({ '2026-12-18T06:00': { apparentC: 9 } }), morning, opts(2));
    expect(r.explanation.code).toBe('keep_no_improvement');
  });
});

describe('optimizer: overnight and time', () => {
  it('handles overnight shifts across midnight', () => {
    const night: ShiftSpec = { date: '2026-12-18', startHour: 22, durationHours: 8 };
    const pts = simulateScenario('overnight', night, 'ghaziabad');
    const r = optimizeShift(pts, night, opts(2));
    expect(r.original.end).toBe('2026-12-19T06:00');
    expect(r.explanation.code).toBe('shift_earlier');
    expect(r.recommended.start).toBe('2026-12-18T20:00');
  });

  it('excludes candidates that would already have started', () => {
    const now = fromIstLocal('2026-12-18T05:30');
    const r = optimizeShift(clear(fogAt([6, 7])), morning, opts(2, now));
    const early = r.candidates.filter((c) => c.offsetHours < 0);
    expect(early.every((c) => c.excludedReason === 'started')).toBe(true);
    expect(r.recommended.offsetHours).toBeGreaterThan(0);
  });

  it('excludes candidates beyond the forecast window', () => {
    const pts = times('2026-12-18T04:00', 12).map((t) => point(t));
    const r = optimizeShift(pts, morning, opts(3));
    const late = r.candidates.find((c) => c.offsetHours === 3)!;
    expect(late.excludedReason).toBe('beyond_forecast');
    expect(late.eligible).toBe(false);
  });
});

describe('optimizer: missing data and coverage', () => {
  it('refuses to rank when the original shift has too little data', () => {
    const pts = simulateScenario('gaps', morning, 'ghaziabad');
    const r = optimizeShift(pts, morning, opts(2));
    expect(r.original.coverage).toBeLessThan(MIN_COVERAGE);
    expect(r.explanation.code).toBe('unreliable_coverage');
    expect(r.reliable).toBe(false);
    expect(r.recommended.isOriginal).toBe(true);
  });

  it('never recommends a candidate with less data than the original, even if it looks calmer', () => {
    // Original has fog at 06-07. Moving later would land in hours with no visibility data,
    // which must not be treated as clear.
    const over = { ...fogAt([6, 7]) } as Record<string, Partial<HourPoint>>;
    for (const h of [14, 15]) over[`2026-12-18T${h}:00`] = { visibilityM: null };
    const r = optimizeShift(clear(over), morning, opts(2));
    const plus2 = r.candidates.find((c) => c.offsetHours === 2)!;
    expect(plus2.coverage).toBeLessThan(r.original.coverage);
    expect(r.recommended.offsetHours).not.toBe(2);
    expect(r.limitations).toContain('partial_coverage');
  });

  it('missing hours are shown as "na" cells, never as calm', () => {
    const over: Record<string, Partial<HourPoint>> = { '2026-12-18T09:00': { visibilityM: null } };
    const c = evaluateCandidate(clear(over), morning, 0, opts(0));
    expect(c.cellLevels['2026-12-18T09:00']).toBe('na');
    expect(c.cellLevels['2026-12-18T10:00']).toBe(0);
  });
});

describe('optimizer: ranking and breaks', () => {
  const cand = (o: Partial<CandidateResult>): CandidateResult => ({
    ...evaluateCandidate(clear(), morning, 0, opts(0)), ...o,
  });

  it('tie-break order: fewer high-concern hours → lower score → smaller change → earlier start', () => {
    const a = cand({ highConcernHours: 1, conditionScore: 1, offsetHours: 0, start: '2026-12-18T06:00' });
    const b = cand({ highConcernHours: 0, conditionScore: 9, offsetHours: 3, start: '2026-12-18T09:00' });
    expect([a, b].sort(rankCandidates)[0]).toBe(b);
    const c = cand({ highConcernHours: 0, conditionScore: 4, offsetHours: 2, start: '2026-12-18T08:00' });
    const d = cand({ highConcernHours: 0, conditionScore: 4, offsetHours: -1, start: '2026-12-18T05:00' });
    expect([c, d].sort(rankCandidates)[0]).toBe(d);
    const e = cand({ highConcernHours: 0, conditionScore: 4, offsetHours: 1, start: '2026-12-18T07:00' });
    const f = cand({ highConcernHours: 0, conditionScore: 4, offsetHours: -1, start: '2026-12-18T05:00' });
    expect([e, f].sort(rankCandidates)[0]).toBe(f);
  });

  it('a break only removes the fraction of the hour it covers', () => {
    const slots = shiftSlots(morning);
    expect(workedFractions(slots, '2026-12-18T09:00', 30)[3]).toBeCloseTo(0.5);
    expect(workedFractions(slots, '2026-12-18T09:00', 60)[3]).toBeCloseTo(0);
    const w = workedFractions(slots, '2026-12-18T09:45', 30);
    expect(w[3]).toBeCloseTo(0.75);
    expect(w[4]).toBeCloseTo(0.75);
    expect(workedFractions(slots, null, 30).every((x) => x === 1)).toBe(true);
  });

  it('a longer break lowers the condition score when it covers a hard hour', () => {
    const pts = clear(fogAt([9]));
    const short = evaluateCandidate(pts, morning, 0, { ...opts(0), breakMinutes: 15 });
    const long = evaluateCandidate(pts, morning, 0, { ...opts(0), breakMinutes: 60 });
    expect(long.breakSuggestion.start).toBe('2026-12-18T09:00');
    expect(long.conditionScore).toBeLessThan(short.conditionScore);
  });

  it('shiftAtOffset rolls across midnight correctly', () => {
    expect(shiftAtOffset({ date: '2026-12-18', startHour: 23, durationHours: 8 }, 2))
      .toEqual({ date: '2026-12-19', startHour: 1, durationHours: 8 });
    expect(shiftAtOffset({ date: '2026-12-18', startHour: 1, durationHours: 8 }, -2))
      .toEqual({ date: '2026-12-17', startHour: 23, durationHours: 8 });
  });
});

describe('comparison deltas', () => {
  it('lists only differences above the minimum and marks direction', () => {
    const r = optimizeShift(clear(fogAt([6, 7])), morning, opts(2));
    const d = diffCandidates(r.original, r.recommended);
    const high = d.find((x) => x.metric === 'highConcernHours')!;
    expect(high).toMatchObject({ from: 2, to: 0, better: true });
    expect(diffCandidates(r.original, r.original)).toEqual([]);
  });
});

describe('break timing fixes', () => {
  it('an in-progress hour never gives a break start in the past', () => {
    const now = fromIstLocal('2026-12-18T09:12');
    const s = analyzeShift(clear(fogAt([9])), morning, { now, breakMinutes: 30 }).suggestion;
    expect(s.start).toBe('2026-12-18T09:15');
    expect(s.inProgress).toBe(true);
    expect(fromIstLocal(s.start!).getTime()).toBeGreaterThanOrEqual(now.getTime());
  });

  it('a chosen break expires once its start has passed or it no longer fits the shift', () => {
    expect(isBreakValid('2026-12-18T09:00', 30, morning, fromIstLocal('2026-12-18T08:00'))).toBe(true);
    expect(isBreakValid('2026-12-18T09:00', 30, morning, fromIstLocal('2026-12-18T09:05'))).toBe(false);
    expect(isBreakValid('2026-12-18T13:45', 30, morning, fromIstLocal('2026-12-18T08:00'))).toBe(false);
    expect(isBreakValid('2026-12-18T05:00', 30, morning, fromIstLocal('2026-12-17T08:00'))).toBe(false);
  });

  it('analysis of a demo scenario is deterministic across candidate shifts (data keyed by clock time)', () => {
    const a = simulateScenario('fog', morning, 'ghaziabad');
    const b = simulateScenario('fog', shiftAtOffset(morning, 2), 'ghaziabad');
    const at = (pts: HourPoint[], t: string) => pts.find((p) => p.time === t)?.visibilityM;
    expect(at(a, '2026-12-18T08:00')).toBe(at(b, '2026-12-18T08:00'));
    expect(analyzeShift(a, morning, { now: NOW, breakMinutes: 30 }).suggestion.start).toBe('2026-12-18T08:00');
  });
});
