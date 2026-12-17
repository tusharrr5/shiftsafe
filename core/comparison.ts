import type { CandidateResult, Difference } from './types.js';

/** Lower is better for these; higher is better for visibility and feels-like temperature. */
const LOWER_BETTER = new Set<Difference['metric']>(['highConcernHours', 'lowVisibilityHours', 'maxGustKmh', 'meanPm25']);

/** Minimum change worth reporting, per metric (avoids noise like 4.7 km vs 4.8 km). */
const MIN_DELTA: Partial<Record<Difference['metric'], number>> = {
  minVisibilityM: 100, minApparentC: 1, maxGustKmh: 5, meanPm25: 5,
};

/** Relevant differences between two shifts of the same length, in display order. */
export function diffCandidates(a: CandidateResult, b: CandidateResult): Difference[] {
  const out: Difference[] = [];
  const num = (metric: Difference['metric'], from: number | null, to: number | null) => {
    if (from === null || to === null) {
      if (from !== to) out.push({ metric, from, to, better: null });
      return;
    }
    if (Math.abs(to - from) < (MIN_DELTA[metric] ?? 1)) return;
    const better = LOWER_BETTER.has(metric) ? to < from : to > from;
    out.push({ metric, from, to, better });
  };
  num('highConcernHours', a.highConcernHours, b.highConcernHours);
  num('lowVisibilityHours', a.lowVisibilityHours, b.lowVisibilityHours);
  num('minVisibilityM', a.minVisibilityM, b.minVisibilityM);
  num('minApparentC', a.minApparentC, b.minApparentC);
  num('maxGustKmh', a.maxGustKmh, b.maxGustKmh);
  num('meanPm25', a.meanPm25, b.meanPm25);
  const ab = a.breakSuggestion.start;
  const bb = b.breakSuggestion.start;
  if (ab !== bb) out.push({ metric: 'breakStart', from: ab, to: bb, better: null });
  return out;
}
