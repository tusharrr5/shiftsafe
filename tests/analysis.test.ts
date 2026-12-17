import { describe, expect, it } from 'vitest';
import { analyzeShift, compareToShift, median, shiftSlots } from '../core/analysis';
import { fogPeak, simulateClear, simulateFog, simulateGaps } from '../core/simulate';
import { levelFor, usAqiCategory } from '../core/thresholds';
import { fromIstLocal } from '../core/time';
import type { ShiftSpec } from '../core/types';
import { point, times } from './helpers';

const BEFORE = fromIstLocal('2026-12-17T12:00'); // "now" before the test shifts on 2026-12-18
const opts = { now: BEFORE, breakMinutes: 30 };
const morning: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 };

describe('thresholds (boundaries)', () => {
  it.each([
    ['visibility', 199, 2], ['visibility', 200, 1], ['visibility', 999, 1], ['visibility', 1000, 0],
    ['cold', 5, 2], ['cold', 5.1, 1], ['cold', 10, 1], ['cold', 10.1, 0],
    ['wind', 29.9, 0], ['wind', 30, 1], ['wind', 45, 2],
    ['air', 150, 0], ['air', 151, 1], ['air', 200, 1], ['air', 201, 2],
  ] as const)('%s %d -> level %d', (f, v, lvl) => {
    expect(levelFor(f, v).level).toBe(lvl);
  });

  it('labels US AQI with EPA category names', () => {
    expect([50, 100, 150, 200, 300, 301].map(usAqiCategory)).toEqual(
      ['good', 'moderate', 'usg', 'unhealthy', 'very_unhealthy', 'hazardous']);
  });

  it('median', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe('normal shift', () => {
  it('suggests a break inside the shift, never in the first or last hour', () => {
    const a = analyzeShift(simulateClear(morning, 'ghaziabad'), morning, opts);
    expect(a.hours).toHaveLength(8);
    expect(a.shiftStart).toBe('2026-12-18T06:00');
    expect(a.shiftEnd).toBe('2026-12-18T14:00');
    expect(a.suggestion.kind).not.toBe('none');
    expect(a.suggestion.start).not.toBe('2026-12-18T06:00');
    expect(a.suggestion.start).not.toBe('2026-12-18T13:00');
    expect(a.suggestion.end).toBe(`${a.suggestion.start!.slice(0, 11)}${a.suggestion.start!.slice(11, 13)}:30`);
    expect(a.missingHours).toBe(0);
  });

  it('uses a mid-shift break when every hour is the same', () => {
    const pts = times('2026-12-18T06:00', 8).map((t) => point(t));
    const a = analyzeShift(pts, morning, opts);
    expect(a.suggestion.kind).toBe('mid_shift');
    expect(a.suggestion.note).toBe('similar_conditions');
    expect(['2026-12-18T09:00', '2026-12-18T10:00']).toContain(a.suggestion.start);
    expect(a.attentionCount).toBe(0);
  });

  it('reports a factor that is bad all shift once (shift-wide), not as a per-hour standout', () => {
    const pts = times('2026-12-18T06:00', 8).map((t) => point(t, { usAqi: 250 }));
    const a = analyzeShift(pts, morning, opts);
    expect(a.shiftWide).toEqual(['air']);
    expect(Object.values(a.standout).every((l) => l === 0)).toBe(true);
    expect(a.attentionCount).toBe(0);
  });
});

describe('foggy shift', () => {
  it('moves the break to the dense-fog hour and explains it against the shift median', () => {
    const pts = times('2026-12-18T06:00', 8).map((t, i) => point(t, { visibilityM: i === 3 ? 80 : 4000 }));
    const a = analyzeShift(pts, morning, opts);
    expect(a.suggestion.kind).toBe('worst_conditions');
    expect(a.suggestion.start).toBe('2026-12-18T09:00');
    expect(a.attentionCount).toBe(1);
    expect(a.standout['2026-12-18T09:00']).toBe(2);
    const vis = a.suggestion.comparisons.find((c) => c.factor === 'visibility');
    expect(vis).toEqual({ factor: 'visibility', hourValue: 80, shiftMedian: 4000 });
    expect(a.hours[3]!.reasons[0]).toMatchObject({ factor: 'visibility', level: 2, value: 80, threshold: 200 });
  });

  it('never puts the break in the first hour even if it is the foggiest', () => {
    const pts = times('2026-12-18T06:00', 8).map((t, i) => point(t, { visibilityM: i === 0 ? 50 : 4000 }));
    const a = analyzeShift(pts, morning, opts);
    expect(a.suggestion.start).not.toBe('2026-12-18T06:00');
  });

  it('simulated fog demo changes the advice for every start hour and shift length of 4+ hours', () => {
    for (let start = 0; start < 24; start++) {
      for (let hours = 3; hours <= 12; hours++) {
        const shift: ShiftSpec = { date: '2026-12-18', startHour: start, durationHours: hours };
        const clear = analyzeShift(simulateClear(shift, 'noida'), shift, opts).suggestion;
        const fog = analyzeShift(simulateFog(shift, 'noida', clear.start), shift, opts).suggestion;
        const peak = fogPeak(shift, clear.start);
        expect(fog.start, `start=${start} hours=${hours}`).toBe(peak);
        // A 3-hour shift has only one eligible (middle) hour, so the advice cannot move.
        if (hours > 3) expect(fog.start, `start=${start} hours=${hours}`).not.toBe(clear.start);
        expect(fog.kind).toBe('worst_conditions');
      }
    }
  });

  it('is deterministic', () => {
    expect(simulateFog(morning, 'delhi', null)).toEqual(simulateFog(morning, 'delhi', null));
  });
});

describe('missing data', () => {
  it('shows gaps as missing, never as fine, and declines to suggest a break', () => {
    const a = analyzeShift(simulateGaps(morning, 'ghaziabad'), morning, opts);
    expect(a.suggestion.kind).toBe('none');
    expect(a.suggestion.note).toBe('insufficient_data');
    expect(a.missingHours).toBe(8); // air missing everywhere
    expect(a.hours[5]!.missing).toEqual(expect.arrayContaining(['visibility', 'air']));
    expect(a.hours[5]!.point.visibilityM).toBeNull();
  });

  it('treats hours absent from the forecast as fully missing', () => {
    const pts = times('2026-12-18T06:00', 4).map((t) => point(t)); // only the first 4 of 8 hours
    const a = analyzeShift(pts, morning, opts);
    expect(a.hours[6]!.missing).toEqual(['visibility', 'cold', 'wind', 'air']);
    expect(a.hours[6]!.level).toBe(0);
    expect(a.missingHours).toBe(4);
  });

  it('never ranks an hour without visibility as the break hour', () => {
    const pts = times('2026-12-18T06:00', 8).map((t, i) =>
      point(t, i === 2 ? { visibilityM: null, apparentC: 2, gustKmh: 60 } : { visibilityM: i === 5 ? 600 : 4000 }));
    const a = analyzeShift(pts, morning, opts);
    expect(a.suggestion.start).toBe('2026-12-18T11:00');
  });
});

describe('overnight shift', () => {
  const night: ShiftSpec = { date: '2026-12-18', startHour: 22, durationHours: 8 };

  it('crosses midnight into the next IST date', () => {
    expect(shiftSlots(night)).toEqual([
      '2026-12-18T22:00', '2026-12-18T23:00', '2026-12-19T00:00', '2026-12-19T01:00',
      '2026-12-19T02:00', '2026-12-19T03:00', '2026-12-19T04:00', '2026-12-19T05:00',
    ]);
  });

  it('uses data from both dates and can put the break after midnight', () => {
    const pts = times('2026-12-18T20:00', 12).map((t) => point(t, { visibilityM: t === '2026-12-19T03:00' ? 150 : 3000 }));
    const a = analyzeShift(pts, night, opts);
    expect(a.shiftEnd).toBe('2026-12-19T06:00');
    expect(a.missingHours).toBe(0);
    expect(a.suggestion.start).toBe('2026-12-19T03:00');
    expect(a.suggestion.end).toBe('2026-12-19T03:30');
  });

  it('handles a break that ends after midnight', () => {
    const pts = times('2026-12-18T20:00', 12).map((t) => point(t, { visibilityM: t === '2026-12-18T23:00' ? 150 : 3000 }));
    const a = analyzeShift(pts, night, { now: BEFORE, breakMinutes: 60 });
    expect(a.suggestion.start).toBe('2026-12-18T23:00');
    expect(a.suggestion.end).toBe('2026-12-19T00:00');
  });
});

describe('time-aware', () => {
  it('marks past hours and never suggests them', () => {
    const now = fromIstLocal('2026-12-18T10:30');
    const pts = times('2026-12-18T06:00', 8).map((t, i) => point(t, { visibilityM: i === 2 ? 60 : 4000 }));
    const a = analyzeShift(pts, morning, { now, breakMinutes: 30 });
    expect(a.hours.filter((h) => h.isPast).map((h) => h.time)).toEqual(
      ['2026-12-18T06:00', '2026-12-18T07:00', '2026-12-18T08:00', '2026-12-18T09:00']);
    expect(a.suggestion.start).not.toBe('2026-12-18T08:00');
  });

  it('says the shift is over when no candidate hour is left', () => {
    const a = analyzeShift(simulateClear(morning, 'delhi'), morning, { now: fromIstLocal('2026-12-18T15:00'), breakMinutes: 30 });
    expect(a.suggestion).toMatchObject({ kind: 'none', note: 'shift_over' });
  });

  it('does not suggest a break for a shift under 3 hours', () => {
    const s: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 2 };
    expect(analyzeShift(simulateClear(s, 'delhi'), s, opts).suggestion.note).toBe('short_shift');
  });
});

describe('compareToShift', () => {
  it('only reports factors that are meaningfully worse than the median', () => {
    const pts = times('2026-12-18T06:00', 5).map((t, i) =>
      point(t, i === 2 ? { visibilityM: 300, apparentC: 9, gustKmh: 17, pm25: 120 } : { apparentC: 14, gustKmh: 15, pm25: 80 }));
    const a = analyzeShift(pts, { date: '2026-12-18', startHour: 6, durationHours: 5 }, opts);
    const c = compareToShift(a.hours[2]!, a.hours);
    expect(c.map((x) => x.factor)).toEqual(['visibility', 'cold', 'air']); // gust +2 km/h is not meaningful
  });
});
