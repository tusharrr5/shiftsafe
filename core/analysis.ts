import { FACTOR_WEIGHT, levelFor } from './thresholds.js';
import { addMinutesLocal, fromIstLocal, toIstLocal } from './time.js';
import type {
  BreakSuggestion, Comparison, Factor, HourAssessment, HourPoint, Level, Reason, ShiftAnalysis, ShiftSpec,
} from './types.js';

export const FACTORS: Factor[] = ['visibility', 'cold', 'wind', 'air'];

const pad = (n: number) => String(n).padStart(2, '0');

export function shiftSlots(shift: ShiftSpec): string[] {
  const start = `${shift.date}T${pad(shift.startHour)}:00`;
  return Array.from({ length: shift.durationHours }, (_, i) => addMinutesLocal(start, i * 60));
}

export function factorValue(p: HourPoint, f: Factor): number | null {
  switch (f) {
    case 'visibility': return p.visibilityM;
    case 'cold': return p.apparentC;
    case 'wind': return p.gustKmh;
    case 'air': return p.usAqi;
  }
}

export function emptyPoint(time: string): HourPoint {
  return {
    time, temperatureC: null, apparentC: null, visibilityM: null, windKmh: null, gustKmh: null,
    humidityPct: null, pm25: null, pm10: null, usAqi: null,
  };
}

export function assessHour(point: HourPoint, now: Date): HourAssessment {
  const reasons: Reason[] = [];
  const missing: Factor[] = [];
  let level: Level = 0;
  let score = 0;
  for (const f of FACTORS) {
    const v = factorValue(point, f);
    if (v === null) {
      missing.push(f);
      continue;
    }
    const r = levelFor(f, v);
    if (r.level > 0) reasons.push({ factor: f, level: r.level, value: v, threshold: r.threshold });
    if (r.level > level) level = r.level;
    score += r.level * FACTOR_WEIGHT[f];
  }
  reasons.sort((a, b) => b.level - a.level || FACTOR_WEIGHT[b.factor] - FACTOR_WEIGHT[a.factor]);
  const slotEnd = fromIstLocal(addMinutesLocal(point.time, 60));
  return { time: point.time, point, level, score, reasons, missing, isPast: slotEnd.getTime() <= now.getTime() };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * A factor is "shift-wide" when every hour with data is at or above the watch level
 * (e.g. Delhi's winter air on many days). It is reported once, not as a per-hour standout.
 */
function shiftWideFactors(hours: HourAssessment[]): Factor[] {
  return FACTORS.filter((f) => {
    const withData = hours.filter((h) => !h.missing.includes(f));
    return withData.length > 0 && withData.every((h) => h.reasons.some((r) => r.factor === f));
  });
}

/** Comparisons that explain why `hour` stands out against the shift median. Pure and tested. */
export function compareToShift(hour: HourAssessment, hours: HourAssessment[]): Comparison[] {
  const out: Comparison[] = [];
  const med = (sel: (p: HourPoint) => number | null) =>
    median(hours.map((h) => sel(h.point)).filter((v): v is number => v !== null));
  const p = hour.point;

  const vis = med((x) => x.visibilityM);
  if (p.visibilityM !== null && vis !== null && p.visibilityM < vis * 0.8) {
    out.push({ factor: 'visibility', hourValue: p.visibilityM, shiftMedian: vis });
  }
  const cold = med((x) => x.apparentC);
  if (p.apparentC !== null && cold !== null && p.apparentC <= cold - 1) {
    out.push({ factor: 'cold', hourValue: p.apparentC, shiftMedian: cold });
  }
  const gust = med((x) => x.gustKmh);
  if (p.gustKmh !== null && gust !== null && p.gustKmh >= gust + 5) {
    out.push({ factor: 'wind', hourValue: p.gustKmh, shiftMedian: gust });
  }
  // Air: hourly PM2.5 varies hour to hour; US AQI is a 24 h rolling value, so compare PM2.5.
  const pm = med((x) => x.pm25);
  if (p.pm25 !== null && pm !== null && p.pm25 >= pm * 1.1 && p.pm25 - pm >= 5) {
    out.push({ factor: 'air', hourValue: p.pm25, shiftMedian: pm });
  }
  return out;
}

/** Next 5-minute mark at or after `now`, as IST local time. */
export function ceilToFiveMinutes(now: Date): string {
  const step = 5 * 60_000;
  return toIstLocal(new Date(Math.ceil(now.getTime() / step) * step));
}

function suggestBreak(hours: HourAssessment[], breakMinutes: number, now: Date): BreakSuggestion {
  const none = (note: BreakSuggestion['note']): BreakSuggestion => ({
    kind: 'none', start: null, end: null, minutes: breakMinutes, comparisons: [], note, inProgress: false,
  });
  if (hours.length < 3) return none('short_shift');

  // Practical: not in the first or last hour of the shift, and not in an hour that is over.
  const candidates = hours.slice(1, -1).filter((h) => !h.isPast);
  if (candidates.length === 0) return none('shift_over');

  // Missing data is "unknown", never "fine": an hour without visibility, or with two or more
  // factors missing, is not ranked.
  const usable = candidates.filter((h) => !h.missing.includes('visibility') && h.missing.length < 2);
  if (usable.length === 0 || usable.length < candidates.length / 2) return none('insufficient_data');

  const middleIdx = (hours.length - 1) / 2;
  const distMid = (h: HourAssessment) => Math.abs(hours.indexOf(h) - middleIdx);
  const make = (h: HourAssessment, kind: BreakSuggestion['kind'], note: BreakSuggestion['note']): BreakSuggestion => {
    // An hour already in progress must not produce a break that starts in the past.
    const inProgress = fromIstLocal(h.time).getTime() < now.getTime();
    const start = inProgress ? ceilToFiveMinutes(now) : h.time;
    return {
      kind, start, end: addMinutesLocal(start, breakMinutes), minutes: breakMinutes,
      comparisons: kind === 'worst_conditions' ? compareToShift(h, hours) : [], note, inProgress,
    };
  };

  const scores = usable.map((h) => h.score);
  const max = Math.max(...scores);
  const min = Math.min(...scores);
  if (max === min) {
    // Check whether raw values still differ meaningfully (e.g. 300 m vs 5 km both below "watch"?).
    const ranked = [...usable].sort((a, b) => (a.point.visibilityM! - b.point.visibilityM!) || distMid(a) - distMid(b));
    const worst = ranked[0]!;
    if (compareToShift(worst, hours).some((c) => c.factor === 'visibility') && worst.point.visibilityM! < 1000) {
      return make(worst, 'worst_conditions', null);
    }
    const mid = [...usable].sort((a, b) => distMid(a) - distMid(b))[0]!;
    return make(mid, 'mid_shift', 'similar_conditions');
  }
  const best = [...usable].sort((a, b) =>
    b.score - a.score ||
    a.point.visibilityM! - b.point.visibilityM! ||
    (b.point.pm25 ?? -1) - (a.point.pm25 ?? -1) ||
    distMid(a) - distMid(b),
  )[0]!;
  return make(best, 'worst_conditions', null);
}

export interface AnalyzeOptions {
  now: Date;
  breakMinutes: number;
}

export function analyzeShift(points: HourPoint[], shift: ShiftSpec, opts: AnalyzeOptions): ShiftAnalysis {
  const byTime = new Map(points.map((p) => [p.time, p]));
  const slots = shiftSlots(shift);
  const hours = slots.map((t) => assessHour(byTime.get(t) ?? emptyPoint(t), opts.now));
  const shiftWide = shiftWideFactors(hours);
  const standout: Record<string, Level> = {};
  for (const h of hours) {
    standout[h.time] = h.reasons
      .filter((r) => !shiftWide.includes(r.factor))
      .reduce<Level>((m, r) => (r.level > m ? r.level : m), 0);
  }
  const missingHours = hours.filter((h) => h.missing.length > 0).length;
  return {
    shift,
    shiftStart: slots[0]!,
    shiftEnd: addMinutesLocal(slots[0]!, shift.durationHours * 60),
    hours,
    attentionCount: hours.filter((h) => standout[h.time] === 2).length,
    missingHours,
    suggestion: suggestBreak(hours, opts.breakMinutes, opts.now),
    shiftWide,
    standout,
  };
}

/**
 * A break is valid if it starts now or later, lies inside the shift, and has a supported length.
 * Used to expire a break the rider picked earlier as time moves on.
 */
export function isBreakValid(breakStart: string, minutes: number, shift: ShiftSpec, now: Date): boolean {
  const slots = shiftSlots(shift);
  const startMs = fromIstLocal(breakStart).getTime();
  const shiftStart = fromIstLocal(slots[0]!).getTime();
  const shiftEnd = shiftStart + shift.durationHours * 3_600_000;
  return startMs >= now.getTime() - 60_000 && startMs >= shiftStart && startMs + minutes * 60_000 <= shiftEnd;
}
