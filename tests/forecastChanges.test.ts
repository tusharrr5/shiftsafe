import { describe, expect, it } from 'vitest';
import { analyzeShift } from '../core/analysis';
import { compareWithSaved, lineage, significant, snapshotFrom } from '../core/forecastChanges';
import { simulateScenario } from '../core/simulate';
import { fromIstLocal } from '../core/time';
import type { HourPoint, SavedPlan, ShiftSpec } from '../core/types';
import { point, times } from './helpers';

const NOW = fromIstLocal('2026-12-17T17:00');
const shift: ShiftSpec = { date: '2026-12-18', startHour: 6, durationHours: 8 };

function planFrom(points: HourPoint[], scenario: SavedPlan['scenario'], fetchedAt = '2026-12-17T11:00:00.000Z'): SavedPlan {
  const a = analyzeShift(points, shift, { now: NOW, breakMinutes: 30 });
  return {
    version: 2, cityId: 'ghaziabad', scenario, shift, originalShift: shift, flexHours: 2,
    breakStart: a.suggestion.start!, breakMinutes: 30, savedAt: fetchedAt,
    snapshot: snapshotFrom(a, { source: scenario === 'live' ? 'live' : 'simulated', scenario, fetchedAt }),
  };
}
const livePts = (vis: (h: number) => number) =>
  times('2026-12-18T00:00', 24).map((t) => point(t, { visibilityM: vis(Number(t.slice(11, 13))) }));

describe('forecast change detection', () => {
  it('reports a changed forecast hour by hour, the new break and the high-concern count', () => {
    const plan = planFrom(simulateScenario('fog', shift, 'ghaziabad'), 'fog');
    const r = compareWithSaved(plan, {
      source: 'simulated', scenario: 'fog_update', fetchedAt: '2026-12-17T12:00:00.000Z',
      points: simulateScenario('fog_update', shift, 'ghaziabad'),
    }, NOW);
    expect(r.status).toBe('changed');
    expect(r.changes.some((c) => c.factor === 'visibility' && c.direction === 'worse')).toBe(true);
    expect(r.breakMove).toEqual({ from: '2026-12-18T08:00', to: '2026-12-18T09:00' });
  });

  it('says "similar" when nothing significant changed', () => {
    const pts = livePts(() => 4000);
    const plan = planFrom(pts, 'live');
    const r = compareWithSaved(plan, { source: 'live', scenario: 'live', fetchedAt: '2026-12-17T12:00:00.000Z',
      points: livePts(() => 3900) }, NOW);
    expect(r.status).toBe('similar');
    expect(r.changes).toEqual([]);
  });

  it('says "no newer forecast" when the forecast is the one already saved', () => {
    const pts = livePts(() => 4000);
    const plan = planFrom(pts, 'live');
    const r = compareWithSaved(plan, { source: 'cache', scenario: 'live', fetchedAt: plan.snapshot!.fetchedAt, points: pts }, NOW);
    expect(r.status).toBe('no_newer');
  });

  it('never compares simulated data with a real forecast', () => {
    const plan = planFrom(simulateScenario('fog', shift, 'ghaziabad'), 'fog');
    const r = compareWithSaved(plan, { source: 'live', scenario: 'live', fetchedAt: '2026-12-17T12:00:00.000Z',
      points: livePts(() => 100) }, NOW);
    expect(r).toMatchObject({ status: 'not_comparable', reason: 'simulated_vs_live', changes: [] });
    expect(lineage('fog')).toBe(lineage('fog_update'));
    expect(lineage('gaps')).not.toBe(lineage('fog'));
  });

  it('treats plans saved before v2 as legacy instead of guessing', () => {
    const plan = planFrom(livePts(() => 4000), 'live');
    delete plan.snapshot;
    const r = compareWithSaved(plan, { source: 'live', scenario: 'live', fetchedAt: '2026-12-17T12:00:00.000Z',
      points: livePts(() => 100) }, NOW);
    expect(r.status).toBe('legacy_plan');
  });

  it('reports data that has gone missing as "missing", not as an improvement', () => {
    const plan = planFrom(livePts(() => 800), 'live');
    const r = compareWithSaved(plan, { source: 'live', scenario: 'live', fetchedAt: '2026-12-17T12:00:00.000Z',
      points: livePts(() => 800).map((p) => (p.time === '2026-12-18T09:00' ? { ...p, visibilityM: null } : p)) }, NOW);
    expect(r.changes).toContainEqual(expect.objectContaining({ time: '2026-12-18T09:00', factor: 'visibility', direction: 'missing' }));
  });

  it('significance thresholds ignore small wobble but catch threshold crossings', () => {
    expect(significant('visibility', 4000, 3800)).toBe(false);
    expect(significant('visibility', 1100, 900)).toBe(true); // crosses 1 km
    expect(significant('cold', 12, 11)).toBe(false);
    expect(significant('cold', 12, 9.5)).toBe(true);
    expect(significant('wind', 10, 18)).toBe(false);
    expect(significant('air', 100, 110)).toBe(false);
    expect(significant('air', 100, 160)).toBe(true);
  });
});
