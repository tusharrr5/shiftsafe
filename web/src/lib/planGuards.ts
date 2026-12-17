/**
 * Pure checks the app runs before it shows a schedule as current or saves anything.
 * Kept free of React so every rule has a regression test (tests/planGuards.test.ts).
 */
import { isBreakValid } from '../../../core/analysis';
import { fromIstLocal } from '../../../core/time';
import type { BreakSuggestion, CandidateResult, FlexHours, OptimizerResult, SavedPlan, Scenario, ShiftSpec } from '../../../core/types';

export const sameShift = (a: ShiftSpec, b: ShiftSpec) =>
  a.date === b.date && a.startHour === b.startHour && a.durationHours === b.durationHours;

export interface PlanDraft {
  cityId: SavedPlan['cityId'];
  scenario: Scenario;
  shift: ShiftSpec;
  originalShift: ShiftSpec;
  flexHours: FlexHours;
  breakStart: string | null;
  breakMinutes: number;
}

/**
 * Is the plan on screen exactly the saved plan? Every field that defines the plan must match.
 * A v1 record has no forecast snapshot, so it is never "already saved": saving again upgrades it.
 */
export function plansEquivalent(saved: SavedPlan | null, draft: PlanDraft | null): boolean {
  if (!saved || !draft || saved.version !== 2) return false;
  return saved.cityId === draft.cityId &&
    saved.scenario === draft.scenario &&
    sameShift(saved.shift, draft.shift) &&
    sameShift(saved.originalShift ?? saved.shift, draft.originalShift) &&
    (saved.flexHours ?? 0) === draft.flexHours &&
    saved.breakStart === draft.breakStart &&
    saved.breakMinutes === draft.breakMinutes;
}

/**
 * The start time the rider has selected, if it can still be used. An excluded alternative (already
 * started, outside the forecast, less data, shift underway) is never actionable: the selection falls
 * back to the original shift and the caller is told why.
 */
export function resolveSelection(opt: OptimizerResult, wanted: number): { offset: number; candidate: CandidateResult; dropped: boolean } {
  const clamped = Math.max(-opt.flexHours, Math.min(opt.flexHours, wanted));
  const c = opt.candidates.find((x) => x.offsetHours === clamped);
  if (!c || (!c.isOriginal && !c.eligible)) return { offset: 0, candidate: opt.original, dropped: clamped !== 0 };
  return { offset: clamped, candidate: c, dropped: false };
}

/** For the slider: move to the nearest usable start time in the direction of travel. */
export function snapOffset(opt: OptimizerResult, wanted: number, previous: number): number {
  const ok = (o: number) => {
    const c = opt.candidates.find((x) => x.offsetHours === o);
    return !!c && (c.isOriginal || c.eligible);
  };
  if (ok(wanted)) return wanted;
  const dir = wanted >= previous ? 1 : -1;
  for (let o = wanted + dir; Math.abs(o) <= opt.flexHours; o += dir) if (ok(o)) return o;
  return previous;
}

export type SaveBlock = 'no_forecast' | 'outdated_request' | 'schedule_unavailable' | 'break_expired' | 'no_break';

/** Checked with a FRESH clock immediately before any save. */
export function checkBeforeSave(p: {
  hasForecast: boolean; requestIsCurrent: boolean; candidate: CandidateResult | null;
  breakStart: string | null; breakMinutes: number; shift: ShiftSpec; now: Date;
}): SaveBlock | null {
  if (!p.hasForecast) return 'no_forecast';
  if (!p.requestIsCurrent) return 'outdated_request';
  if (!p.candidate || (!p.candidate.isOriginal && !p.candidate.eligible)) return 'schedule_unavailable';
  if (!p.breakStart) return 'no_break';
  if (!isBreakValid(p.breakStart, p.breakMinutes, p.shift, p.now)) return 'break_expired';
  return null;
}

export type UpdateBreakOutcome =
  | { outcome: 'updated' | 'kept'; breakStart: string }
  | { outcome: 'already_passed'; breakStart: string }
  | { outcome: 'no_valid_break'; breakStart: null };

/**
 * Which break goes into a plan when the rider accepts an updated forecast.
 * - A break whose time has started or passed is history: it is kept as it was, never moved, and
 *   no second break is added.
 * - A future break that followed the old suggestion follows the new one, if it is still valid now.
 * - A break the rider chose is kept only while it is still valid; an expired choice is never re-saved.
 */
export function breakForAcceptedUpdate(saved: SavedPlan, latest: BreakSuggestion, now: Date): UpdateBreakOutcome {
  const nowMs = now.getTime();
  if (fromIstLocal(saved.breakStart).getTime() <= nowMs) {
    return { outcome: 'already_passed', breakStart: saved.breakStart };
  }
  const valid = (s: string | null): s is string => !!s && isBreakValid(s, saved.breakMinutes, saved.shift, now);
  const followed = saved.breakStart === saved.snapshot?.suggestedBreakStart;
  if (followed && valid(latest.start)) {
    return { outcome: latest.start === saved.breakStart ? 'kept' : 'updated', breakStart: latest.start };
  }
  if (valid(saved.breakStart)) return { outcome: 'kept', breakStart: saved.breakStart };
  if (valid(latest.start)) return { outcome: 'updated', breakStart: latest.start };
  return { outcome: 'no_valid_break', breakStart: null };
}

/** An asynchronous forecast check may only be applied to the plan it was started for. */
export function checkStillApplies(started: { seq: number; savedAt: string }, current: { seq: number; savedAt: string | null }): boolean {
  return started.seq === current.seq && started.savedAt === current.savedAt;
}
