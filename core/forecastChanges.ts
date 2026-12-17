/**
 * Forecast change detection for saved plans. A plan stores a small snapshot of the forecast
 * for its hours. On reopening, the latest forecast is compared hour by hour.
 * Simulated data is only compared with the same simulated scenario family, never with a
 * real forecast as if the two were successive real observations.
 */
import { analyzeShift, shiftSlots } from './analysis.js';
import { levelFor } from './thresholds.js';
import type {
  DataSource, ForecastChangeReport, ForecastSnapshot, HourChange, HourPoint, SavedPlan, Scenario, ShiftAnalysis,
} from './types.js';

export function snapshotFrom(
  analysis: ShiftAnalysis, meta: { source: DataSource; scenario: Scenario; fetchedAt: string },
): ForecastSnapshot {
  return {
    source: meta.source,
    scenario: meta.scenario,
    fetchedAt: meta.fetchedAt,
    hours: analysis.hours.map((h) => ({
      time: h.time,
      visibilityM: h.point.visibilityM,
      apparentC: h.point.apparentC,
      gustKmh: h.point.gustKmh,
      pm25: h.point.pm25,
      usAqi: h.point.usAqi,
    })),
    suggestedBreakStart: analysis.suggestion.start,
    highConcernHours: analysis.hours.filter((h) =>
      h.reasons.some((r) => r.level === 2 && r.factor !== 'air')).length,
  };
}

/** Which forecasts may be compared with each other. */
export function lineage(scenario: Scenario): string {
  if (scenario === 'live') return 'live';
  if (scenario === 'fog' || scenario === 'fog_update') return 'demo:fog';
  return `demo:${scenario}`;
}

type Factor = HourChange['factor'];

/** Is the change from `a` to `b` large enough to tell the rider about? */
export function significant(factor: Factor, a: number, b: number): boolean {
  // PM2.5 has no hourly threshold of its own (the AQI cues use US AQI), so compare raw change only.
  if (factor !== 'air' && levelFor(factor, a).level !== levelFor(factor, b).level) return true;
  switch (factor) {
    case 'visibility': return Math.min(a, b) < 5000 && Math.abs(b - a) >= 300 && Math.abs(b - a) / Math.max(a, b) >= 0.3;
    case 'cold': return Math.abs(b - a) >= 2;
    case 'wind': return Math.abs(b - a) >= 10;
    case 'air': return Math.abs(b - a) >= 25 && Math.abs(b - a) / Math.max(a, b) >= 0.25;
  }
}

/** Lower visibility / feels-like is worse; higher gusts / PM2.5 is worse. */
const worseIfLower: Record<Factor, boolean> = { visibility: true, cold: true, wind: false, air: false };

export function compareWithSaved(
  plan: SavedPlan,
  latest: { source: DataSource; scenario: Scenario; fetchedAt: string; points: HourPoint[] },
  now: Date,
): ForecastChangeReport {
  const analysis = analyzeShift(latest.points, plan.shift, { now, breakMinutes: plan.breakMinutes });
  const highTo = analysis.hours.filter((h) => h.reasons.some((r) => r.level === 2 && r.factor !== 'air')).length;
  const base = {
    savedFetchedAt: plan.snapshot?.fetchedAt ?? null,
    latestFetchedAt: latest.fetchedAt,
    changes: [] as HourChange[],
    breakMove: null,
    highConcernFrom: plan.snapshot?.highConcernHours ?? null,
    highConcernTo: highTo,
  };
  const snap = plan.snapshot;
  if (!snap) return { ...base, status: 'legacy_plan', reason: null };
  if (lineage(snap.scenario) !== lineage(latest.scenario)) {
    const mixed = (snap.scenario === 'live') !== (latest.scenario === 'live');
    return { ...base, status: 'not_comparable', reason: mixed ? 'simulated_vs_live' : 'different_scenario' };
  }

  const byTime = new Map(latest.points.map((p) => [p.time, p]));
  const changes: HourChange[] = [];
  for (const time of shiftSlots(plan.shift)) {
    const before = snap.hours.find((h) => h.time === time);
    const after = byTime.get(time);
    if (!before) continue;
    const pairs: [Factor, number | null, number | null][] = [
      ['visibility', before.visibilityM, after?.visibilityM ?? null],
      ['cold', before.apparentC, after?.apparentC ?? null],
      ['wind', before.gustKmh, after?.gustKmh ?? null],
      ['air', before.pm25, after?.pm25 ?? null],
    ];
    for (const [factor, from, to] of pairs) {
      if (from === null && to === null) continue;
      if (from === null) { changes.push({ time, factor, from, to, direction: 'available' }); continue; }
      if (to === null) { changes.push({ time, factor, from, to, direction: 'missing' }); continue; }
      if (!significant(factor, from, to)) continue;
      const worse = worseIfLower[factor] ? to < from : to > from;
      changes.push({ time, factor, from, to, direction: worse ? 'worse' : 'better' });
    }
  }
  const newBreak = analysis.suggestion.start;
  const breakMove = snap.suggestedBreakStart !== newBreak ? { from: snap.suggestedBreakStart, to: newBreak } : null;
  const sameFetch = latest.scenario === 'live' && snap.fetchedAt === latest.fetchedAt;
  const status = sameFetch ? 'no_newer' : changes.length || breakMove || highTo !== snap.highConcernHours ? 'changed' : 'similar';
  return { ...base, changes, breakMove: sameFetch ? null : breakMove, status, reason: null };
}
