/**
 * Adaptive Shift Optimizer.
 *
 * Given the forecast and a requested shift, it evaluates the same-length shift moved by whole
 * hours within the rider's flexibility (forecast data is hourly, so finer moves would invent
 * precision). It recommends a move only if the move is a meaningful improvement.
 *
 * The "condition score" is a transparent PLANNING HEURISTIC built from the same thresholds as
 * the hourly assessment. It is not an injury probability, a medical risk or a safety rating.
 */
import { analyzeShift, assessHour, emptyPoint, shiftSlots } from './analysis.js';
import { diffCandidates } from './comparison.js';
import { FACTOR_WEIGHT } from './thresholds.js';
import { addMinutesLocal, fromIstLocal } from './time.js';
import type {
  CandidateResult, FlexHours, HourAssessment, HourPoint, Level, Limitation, OptimizerExplanation, OptimizerResult, ShiftSpec,
} from './types.js';

/** Minimum share of hours with usable data before a shift can be ranked at all. */
export const MIN_COVERAGE = 0.75;
/** A move must remove a high-concern hour, or cut the score by this many points (≈ one dense-fog hour minus a little). */
export const MIN_SCORE_IMPROVEMENT = 3;

const ROAD_FACTORS = ['visibility', 'cold', 'wind'] as const;

export function shiftAtOffset(shift: ShiftSpec, offsetHours: number): ShiftSpec {
  const start = addMinutesLocal(`${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`, offsetHours * 60);
  return { date: start.slice(0, 10), startHour: Number(start.slice(11, 13)), durationHours: shift.durationHours };
}

/** Usable = visibility known and at most one other factor missing (same rule as break ranking). */
export function isUsable(h: HourAssessment): boolean {
  return !h.missing.includes('visibility') && h.missing.length < 2;
}

export function isHighConcern(h: HourAssessment): boolean {
  return h.reasons.some((r) => r.level === 2 && (ROAD_FACTORS as readonly string[]).includes(r.factor));
}

/**
 * Share of each hour actually spent working, given the break. A 15-minute break removes only
 * a quarter of that hour's exposure. This assumes the break is taken off the road (sheltered);
 * the app says so because it cannot know the rider's surroundings.
 */
export function workedFractions(slots: string[], breakStart: string | null, breakMinutes: number): number[] {
  if (!breakStart) return slots.map(() => 1);
  const bs = fromIstLocal(breakStart).getTime();
  const be = bs + breakMinutes * 60_000;
  return slots.map((t) => {
    const hs = fromIstLocal(t).getTime();
    const he = hs + 3_600_000;
    const overlap = Math.max(0, Math.min(he, be) - Math.max(hs, bs));
    return 1 - overlap / 3_600_000;
  });
}

function hourScore(h: HourAssessment): number {
  return h.reasons.reduce((s, r) => s + r.level * FACTOR_WEIGHT[r.factor], 0);
}

function longestRun(flags: boolean[]): number {
  let best = 0;
  let cur = 0;
  for (const f of flags) {
    cur = f ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

const minOf = (v: (number | null)[]) => {
  const n = v.filter((x): x is number => x !== null);
  return n.length ? Math.min(...n) : null;
};
const maxOf = (v: (number | null)[]) => {
  const n = v.filter((x): x is number => x !== null);
  return n.length ? Math.max(...n) : null;
};

export interface OptimizeOptions {
  now: Date;
  breakMinutes: number;
  flexHours: FlexHours;
}

export interface HourSetScore {
  coverage: number;
  highConcernHours: number;
  lowVisibilityHours: number;
  longestDifficultRun: number;
  conditionScore: number;
  usable: boolean[];
}

/**
 * Scores any run of hours (a whole shift, or only the hours still to work). Only usable hours are
 * scored, then scaled to the full worked weight, so gaps can never make a set of hours look calmer.
 */
export function scoreHours(hours: HourAssessment[], worked: number[]): HourSetScore {
  const usable = hours.map(isUsable);
  const coverage = hours.length ? usable.filter(Boolean).length / hours.length : 0;
  let raw = 0;
  let weight = 0;
  hours.forEach((h, i) => {
    if (!usable[i]) return;
    raw += hourScore(h) * worked[i]!;
    weight += worked[i]!;
  });
  const high = hours.map((h, i) => usable[i]! && isHighConcern(h));
  const run = longestRun(high);
  const totalWeight = worked.reduce((a, b) => a + b, 0);
  const conditionScore = weight > 0
    ? Math.round(((raw / weight) * totalWeight + Math.max(0, run - 1)) * 10) / 10
    : 0;
  return {
    coverage: Math.round(coverage * 100) / 100,
    highConcernHours: high.filter(Boolean).length,
    lowVisibilityHours: hours.filter((h) => h.point.visibilityM !== null && h.point.visibilityM < 1000).length,
    longestDifficultRun: run,
    conditionScore,
    usable,
  };
}

export function evaluateCandidate(
  points: HourPoint[], original: ShiftSpec, offsetHours: number, opts: OptimizeOptions,
): CandidateResult {
  const shift = shiftAtOffset(original, offsetHours);
  const slots = shiftSlots(shift);
  const byTime = new Map(points.map((p) => [p.time, p]));
  const analysis = analyzeShift(points, shift, { now: opts.now, breakMinutes: opts.breakMinutes });
  const hours = slots.map((t) => assessHour(byTime.get(t) ?? emptyPoint(t), opts.now));
  const worked = workedFractions(slots, analysis.suggestion.start, opts.breakMinutes);
  const sc = scoreHours(hours, worked);
  const usable = sc.usable;
  const coverage = sc.coverage;

  const lastPoint = points.length ? points[points.length - 1]!.time : null;
  const beyond = !lastPoint || slots[slots.length - 1]! > lastPoint || slots[0]! < points[0]!.time;
  const started = offsetHours !== 0 && fromIstLocal(slots[0]!).getTime() < opts.now.getTime();
  const excludedReason = beyond ? 'beyond_forecast' : started ? 'started' : coverage < MIN_COVERAGE ? 'insufficient_coverage' : null;

  return {
    offsetHours,
    shift,
    start: slots[0]!,
    end: addMinutesLocal(slots[0]!, shift.durationHours * 60),
    isOriginal: offsetHours === 0,
    highConcernHours: sc.highConcernHours,
    lowVisibilityHours: sc.lowVisibilityHours,
    longestDifficultRun: sc.longestDifficultRun,
    coverage,
    conditionScore: sc.conditionScore,
    minVisibilityM: minOf(hours.map((h) => h.point.visibilityM)),
    minApparentC: minOf(hours.map((h) => h.point.apparentC)),
    maxGustKmh: maxOf(hours.map((h) => h.point.gustKmh)),
    meanPm25: (() => {
      const v = hours.map((h) => h.point.pm25).filter((x): x is number => x !== null);
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    })(),
    breakSuggestion: analysis.suggestion,
    cellLevels: Object.fromEntries(hours.map((h, i) => [h.time, usable[i]
      ? h.reasons.filter((r) => r.factor !== 'air').reduce<Level>((m, r) => (r.level > m ? r.level : m), 0)
      : 'na'])),
    eligible: excludedReason === null,
    excludedReason,
  };
}

/** Deterministic order: fewer high-concern hours, lower score, smaller change, earlier start. */
export function rankCandidates(a: CandidateResult, b: CandidateResult): number {
  return a.highConcernHours - b.highConcernHours ||
    a.conditionScore - b.conditionScore ||
    Math.abs(a.offsetHours) - Math.abs(b.offsetHours) ||
    a.start.localeCompare(b.start);
}

export function optimizeShift(points: HourPoint[], shift: ShiftSpec, opts: OptimizeOptions): OptimizerResult {
  const offsets: number[] = [];
  for (let o = -opts.flexHours; o <= opts.flexHours; o++) offsets.push(o);
  const candidates = offsets.map((o) => evaluateCandidate(points, shift, o, opts));
  const original = candidates.find((c) => c.isOriginal)!;

  // Once the shift has begun, moving it would move completed work into the future. Replan
  // (core/replan.ts) handles the remaining hours instead.
  const underway = fromIstLocal(original.start).getTime() <= opts.now.getTime();
  for (const c of candidates) {
    if (c.isOriginal || !c.eligible) continue;
    if (underway) {
      c.eligible = false;
      c.excludedReason = 'shift_underway';
    } else if (c.coverage < original.coverage) {
      // Fewer known hours could make a start time look calmer only because hours are unknown.
      c.eligible = false;
      c.excludedReason = 'less_data';
    }
  }

  const limitations: Limitation[] = [
    'heuristic_not_risk', 'city_level', 'model_forecast', 'hourly_resolution', 'sheltered_break_assumed', 'air_rolling_average',
  ];
  if (candidates.some((c) => c.coverage < 1)) limitations.push('partial_coverage');

  const result = (recommended: CandidateResult, explanation: OptimizerExplanation, reliable: boolean): OptimizerResult => {
    const origSlots = new Set(shiftSlots(original.shift));
    const recSlots = new Set(shiftSlots(recommended.shift));
    return {
      flexHours: opts.flexHours,
      original,
      recommended,
      candidates,
      changedHours: {
        removed: [...origSlots].filter((t) => !recSlots.has(t)),
        added: [...recSlots].filter((t) => !origSlots.has(t)),
      },
      differences: diffCandidates(original, recommended),
      explanation,
      limitations,
      reliable,
    };
  };

  if (original.excludedReason === 'beyond_forecast' || original.coverage < MIN_COVERAGE) {
    return result(original, { code: 'unreliable_coverage' }, false);
  }
  if (opts.flexHours === 0) return result(original, { code: 'fixed_shift' }, true);
  if (underway) return result(original, { code: 'shift_underway' }, true);

  // Only alternatives with at least the original's data coverage are comparable.
  const comparable = candidates.filter((c) => c.isOriginal || c.eligible);
  if (comparable.length === 1) return result(original, { code: 'no_alternatives' }, true);

  const best = [...comparable].sort(rankCandidates)[0]!;
  if (best.isOriginal) return result(original, { code: 'keep_best' }, true);

  const avoidedHigh = original.highConcernHours - best.highConcernHours;
  const scoreDrop = Math.round((original.conditionScore - best.conditionScore) * 10) / 10;
  if (avoidedHigh < 1 && scoreDrop < MIN_SCORE_IMPROVEMENT) return result(original, { code: 'keep_no_improvement' }, true);

  return result(best, {
    code: best.offsetHours > 0 ? 'shift_later' : 'shift_earlier',
    hours: Math.abs(best.offsetHours),
    avoidedHigh: Math.max(0, avoidedHigh),
    avoidedLowVis: Math.max(0, original.lowVisibilityHours - best.lowVisibilityHours),
    scoreDrop,
  }, true);
}
