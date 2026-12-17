/**
 * ShiftSafe Replan: re-plans the REMAINING part of a shift that has already started.
 *
 * Rules (each one is tested):
 * - Completed work is never moved. Only hours that have not started yet can change.
 * - A break is never placed in the past, and no extra break is added if the planned break is over.
 * - Rescheduling is only offered within the rider's own flexibility: the new finish time may not be
 *   later than the original shift's end + flexibility. A fixed shift is never rescheduled.
 * - The hour in progress keeps its hourly forecast value; no minute-level weather is invented.
 * - No recommendation is made from a missing, expired (over 6 h old) or too-incomplete forecast.
 * Nothing here changes a plan: the app shows the options and saves only what the rider confirms.
 */
import { analyzeShift, assessHour, emptyPoint, shiftSlots } from './analysis.js';
import { MIN_COVERAGE, MIN_SCORE_IMPROVEMENT, scoreHours, workedFractions } from './optimizer.js';
import { addMinutesLocal, fromIstLocal, toIstLocal } from './time.js';
import type { DataSource, FlexHours, HourAssessment, HourPoint, ShiftSpec } from './types.js';

export const MAX_FORECAST_AGE_MS = 6 * 3_600_000;

export interface ReplanInput {
  /** The shift as currently planned (it may already be an optimizer alternative). */
  shift: ShiftSpec;
  /** The shift the rider first asked for; flexibility is measured from it. */
  originalShift: ShiftSpec;
  flexHours: FlexHours;
  breakStart: string | null;
  breakMinutes: number;
  /** The rider's own answer, if given. null/undefined: inferred from the planned time. */
  breakTaken?: boolean | null;
  points: HourPoint[];
  now: Date;
  /** null when no forecast could be loaded. */
  forecast: { source: DataSource; fetchedAt: string } | null;
}

export type BreakState = 'none' | 'upcoming' | 'in_progress' | 'taken' | 'missed';

export interface RemainingSummary {
  hours: number;
  coverage: number;
  highConcernHours: number;
  lowVisibilityHours: number;
  conditionScore: number;
  /** First remaining hour (including the one in progress) that is high-concern. */
  nextHighConcern: string | null;
}

export interface BreakAdjustment {
  available: boolean;
  reason: 'break_over' | 'break_in_progress' | 'no_suitable_hour' | 'already_best' | null;
  start: string | null;
  inProgressHour: boolean;
}

export interface RescheduleOption {
  pauseHours: number;
  pauseStart: string;
  resumeAt: string;
  newEnd: string;
  highConcernHours: number;
  lowVisibilityHours: number;
  conditionScore: number;
  coverage: number;
  eligible: boolean;
  excludedReason: 'beyond_forecast' | 'less_data' | 'outside_flexibility' | null;
}

export interface ReplanResult {
  status: 'not_started' | 'finished' | 'active' | 'unavailable';
  unavailableReason: 'missing_forecast' | 'expired_forecast' | null;
  shiftStart: string;
  shiftEnd: string;
  elapsedMinutes: number;
  remainingMinutes: number;
  endingSoon: boolean;
  completedHours: string[];
  currentHour: string | null;
  futureHours: string[];
  breakState: BreakState;
  breakAssumed: boolean;
  staleForecast: boolean;
  reliable: boolean;
  remaining: RemainingSummary | null;
  adjustBreak: BreakAdjustment;
  /** Pause now (from the next full hour) and finish later, within flexibility. Empty if not allowed. */
  reschedule: RescheduleOption[];
  recommendedPauseHours: number | null;
  /** The same remaining hours if the rider keeps going without pausing (for comparison). */
  rescheduleBaseline: { highConcernHours: number; lowVisibilityHours: number; conditionScore: number; pauseStart: string } | null;
  /** Latest finish the rider's flexibility allows. */
  latestFinish: string;
  fixedShift: boolean;
}

const startOf = (s: ShiftSpec) => `${s.date}T${String(s.startHour).padStart(2, '0')}:00`;
const ms = (local: string) => fromIstLocal(local).getTime();

function hoursFor(points: HourPoint[], slots: string[], now: Date): HourAssessment[] {
  const byTime = new Map(points.map((p) => [p.time, p]));
  return slots.map((t) => assessHour(byTime.get(t) ?? emptyPoint(t), now));
}

function breakStateOf(i: ReplanInput, nowMs: number): { state: BreakState; assumed: boolean } {
  if (i.breakTaken === true) return { state: 'taken', assumed: false };
  if (!i.breakStart) return { state: 'none', assumed: false };
  const bs = ms(i.breakStart);
  const be = bs + i.breakMinutes * 60_000;
  if (be <= nowMs) {
    // The planned break time is over. Unless the rider says otherwise, assume it was taken,
    // so ShiftSafe never adds a second break on its own.
    return i.breakTaken === false ? { state: 'missed', assumed: false } : { state: 'taken', assumed: true };
  }
  if (bs <= nowMs) return { state: 'in_progress', assumed: false };
  return { state: 'upcoming', assumed: false };
}

export function replanShift(i: ReplanInput): ReplanResult {
  const nowMs = i.now.getTime();
  const shiftStart = startOf(i.shift);
  const shiftEnd = addMinutesLocal(shiftStart, i.shift.durationHours * 60);
  const originalEnd = addMinutesLocal(startOf(i.originalShift), i.originalShift.durationHours * 60);
  const latestFinish = addMinutesLocal(originalEnd, i.flexHours * 60);
  const slots = shiftSlots(i.shift);

  const completedHours = slots.filter((t) => ms(t) + 3_600_000 <= nowMs);
  const currentHour = slots.find((t) => ms(t) < nowMs && ms(t) + 3_600_000 > nowMs) ?? null;
  const futureHours = slots.filter((t) => ms(t) >= nowMs);
  const elapsedMinutes = Math.max(0, Math.min(i.shift.durationHours * 60, Math.floor((nowMs - ms(shiftStart)) / 60_000)));
  const remainingMinutes = Math.max(0, Math.ceil((ms(shiftEnd) - nowMs) / 60_000));
  const { state: breakState, assumed: breakAssumed } = breakStateOf(i, nowMs);

  const base: ReplanResult = {
    status: 'active', unavailableReason: null, shiftStart, shiftEnd, elapsedMinutes, remainingMinutes,
    endingSoon: remainingMinutes > 0 && remainingMinutes <= 60,
    completedHours, currentHour, futureHours, breakState, breakAssumed,
    staleForecast: false, reliable: false, remaining: null,
    adjustBreak: { available: false, reason: null, start: null, inProgressHour: false },
    reschedule: [], recommendedPauseHours: null, rescheduleBaseline: null, latestFinish, fixedShift: i.flexHours === 0,
  };
  if (nowMs < ms(shiftStart)) return { ...base, status: 'not_started' };
  if (nowMs >= ms(shiftEnd)) return { ...base, status: 'finished' };
  if (!i.forecast) return { ...base, status: 'unavailable', unavailableReason: 'missing_forecast' };
  const simulated = i.forecast.source === 'simulated';
  if (!simulated && nowMs - Date.parse(i.forecast.fetchedAt) > MAX_FORECAST_AGE_MS) {
    return { ...base, status: 'unavailable', unavailableReason: 'expired_forecast' };
  }
  const staleForecast = i.forecast.source === 'stale';

  // Remaining work: the hour in progress (whole-hour forecast value) plus every future hour.
  const remainingSlots = [...(currentHour ? [currentHour] : []), ...futureHours];
  const remainingHours = hoursFor(i.points, remainingSlots, i.now);
  const plannedBreakAhead = breakState === 'upcoming' || breakState === 'in_progress' ? i.breakStart : null;
  const remainingScore = scoreHours(remainingHours, workedFractions(remainingSlots, plannedBreakAhead, i.breakMinutes));
  const reliable = remainingScore.coverage >= MIN_COVERAGE;
  const nextHigh = remainingHours.find((h, k) => remainingScore.usable[k] && h.reasons.some((r) => r.level === 2 && r.factor !== 'air'));
  const remaining: RemainingSummary = {
    hours: remainingSlots.length,
    coverage: remainingScore.coverage,
    highConcernHours: remainingScore.highConcernHours,
    lowVisibilityHours: remainingScore.lowVisibilityHours,
    conditionScore: remainingScore.conditionScore,
    nextHighConcern: nextHigh?.time ?? null,
  };
  const out: ReplanResult = { ...base, staleForecast, reliable, remaining };
  if (!reliable) return out;

  // 2. Adjust the remaining break: only if the planned break has not happened yet.
  if (breakState === 'taken') {
    out.adjustBreak = { available: false, reason: 'break_over', start: null, inProgressHour: false };
  } else if (breakState === 'in_progress') {
    out.adjustBreak = { available: false, reason: 'break_in_progress', start: null, inProgressHour: false };
  } else {
    const s = analyzeShift(i.points, i.shift, { now: i.now, breakMinutes: i.breakMinutes }).suggestion;
    if (!s.start || ms(s.start) < nowMs) {
      out.adjustBreak = { available: false, reason: 'no_suitable_hour', start: null, inProgressHour: false };
    } else if (breakState === 'upcoming' && s.start === i.breakStart) {
      out.adjustBreak = { available: false, reason: 'already_best', start: s.start, inProgressHour: s.inProgress };
    } else {
      out.adjustBreak = { available: true, reason: null, start: s.start, inProgressHour: s.inProgress };
    }
  }

  // 3. Reschedule the remaining whole hours: pause from the next full hour, resume later.
  if (i.flexHours > 0) {
    // The next full IST hour. (Rounding the UTC instant would land on :30 IST, since IST is UTC+5:30.)
    const thisHour = `${toIstLocal(i.now).slice(0, 13)}:00`;
    const pauseStart = ms(thisHour) >= nowMs ? thisHour : addMinutesLocal(thisHour, 60);
    if (ms(pauseStart) < ms(shiftEnd)) {
      const blockSlots = slots.filter((t) => ms(t) >= ms(pauseStart));
      const baseline = scoreHours(hoursFor(i.points, blockSlots, i.now),
        workedFractions(blockSlots, plannedBreakAhead, i.breakMinutes));
      const lastPoint = i.points.length ? i.points[i.points.length - 1]!.time : '';
      const options: RescheduleOption[] = [];
      for (let d = 1; d <= i.flexHours; d++) {
        const resumeAt = addMinutesLocal(pauseStart, d * 60);
        const newEnd = addMinutesLocal(shiftEnd, d * 60);
        const moved = blockSlots.map((t) => addMinutesLocal(t, d * 60));
        // The pause (at least one hour) replaces a break that has not happened yet.
        const sc = scoreHours(hoursFor(i.points, moved, i.now), moved.map(() => 1));
        const excludedReason = ms(newEnd) > ms(latestFinish) ? 'outside_flexibility'
          : moved[moved.length - 1]! > lastPoint ? 'beyond_forecast'
          : sc.coverage < Math.max(MIN_COVERAGE, baseline.coverage) ? 'less_data' : null;
        options.push({
          pauseHours: d, pauseStart, resumeAt, newEnd,
          highConcernHours: sc.highConcernHours, lowVisibilityHours: sc.lowVisibilityHours,
          conditionScore: sc.conditionScore, coverage: sc.coverage,
          eligible: excludedReason === null, excludedReason,
        });
      }
      out.reschedule = options;
      const best = options.filter((o) => o.eligible).sort((a, b) =>
        a.highConcernHours - b.highConcernHours || a.conditionScore - b.conditionScore || a.pauseHours - b.pauseHours)[0];
      if (best) {
        const avoided = baseline.highConcernHours - best.highConcernHours;
        const drop = baseline.conditionScore - best.conditionScore;
        if (avoided >= 1 || drop >= MIN_SCORE_IMPROVEMENT) out.recommendedPauseHours = best.pauseHours;
      }
      out.rescheduleBaseline = {
        highConcernHours: baseline.highConcernHours, lowVisibilityHours: baseline.lowVisibilityHours,
        conditionScore: baseline.conditionScore, pauseStart,
      };
    }
  }
  return out;
}
