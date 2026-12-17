import { AlertTriangle } from 'lucide-react';
import type { CandidateResult, ForecastResponse, OptimizerResult, ShiftAnalysis, ShiftSpec } from '../../../core/types';
import type { T } from '../lib/shared';
import { ageMinutes, fmtInstantTime, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { worstVisibilityHour } from '../lib/briefing';

export type Derived = {
  opt: OptimizerResult; selected: ShiftSpec; analysis: ShiftAnalysis; selectedCandidate: CandidateResult; offset: number;
};

export function shiftPartKey(startHour: number): MsgKey {
  if (startHour >= 4 && startHour < 12) return 'partMorning';
  if (startHour >= 12 && startHour < 17) return 'partAfternoon';
  if (startHour >= 17 && startHour < 21) return 'partEvening';
  return 'partNight';
}

/** The single most important sentence about this shift, from calculated values. */
export function headline(a: ShiftAnalysis, t: T, lang: Lang): { text: string; tone: 'attn' | 'watch' | 'calm' } {
  const w = worstVisibilityHour(a);
  if (w && w.point.visibilityM! < 200) return { text: t('hlDenseFog', { time: fmtTime(w.time, lang), vis: fmtVisibility(w.point.visibilityM!) }), tone: 'attn' };
  if (w && w.point.visibilityM! < 1000) return { text: t('hlFog', { time: fmtTime(w.time, lang), vis: fmtVisibility(w.point.visibilityM!) }), tone: 'watch' };
  const top = [...a.hours].filter((h) => h.reasons.some((r) => r.factor !== 'air' && r.factor !== 'visibility'))
    .sort((x, y) => y.score - x.score)[0];
  if (top) {
    // The factor comes from the hardest hour; the time and value come from that factor's extreme hour,
    // so the headline always agrees with the metric tiles below it.
    const r = top.reasons.find((x) => x.factor === 'cold' || x.factor === 'wind')!;
    if (r.factor === 'cold') {
      const c = [...a.hours].filter((h) => h.point.apparentC !== null).sort((x, y) => x.point.apparentC! - y.point.apparentC!)[0]!;
      const lvl = c.reasons.find((x) => x.factor === 'cold')?.level ?? r.level;
      return { text: t('hlCold', { time: fmtTime(c.time, lang), v: fmtTemp(c.point.apparentC!) }), tone: lvl === 2 ? 'attn' : 'watch' };
    }
    const g = [...a.hours].filter((h) => h.point.gustKmh !== null).sort((x, y) => y.point.gustKmh! - x.point.gustKmh!)[0]!;
    const lvl = g.reasons.find((x) => x.factor === 'wind')?.level ?? r.level;
    return { text: t('hlWind', { time: fmtTime(g.time, lang), v: fmtWind(g.point.gustKmh!) }), tone: lvl === 2 ? 'attn' : 'watch' };
  }
  if (a.missingHours === a.hours.length) return { text: t('hlNoData'), tone: 'watch' };
  return { text: t('hlCalm'), tone: 'calm' };
}

export function DataLine({ data, t, lang, now, offline }: { data: ForecastResponse; t: T; lang: Lang; now: Date; offline: boolean }) {
  const d = data.data;
  if (d.source === 'simulated') {
    return <p className="data-line sim" role="note"><span className="tag">{t('simulatedTag')}</span> {t('simLine')}</p>;
  }
  const age = ageMinutes(d.fetchedAt, now);
  const ageText = age >= 60 ? t('hoursAgo', { n: Math.floor(age / 60) }) : t('minutesAgo', { n: age });
  const time = fmtInstantTime(d.fetchedAt, lang);
  const warn = offline || d.source === 'stale' || age >= 60;
  const label = offline ? t('srcOffline', { time, age: ageText })
    : d.source === 'stale' ? t('srcStale', { time, age: ageText })
    : d.source === 'cache' ? t('srcCache', { time, age: ageText })
    : t('srcLive', { time });
  return (
    <p className={`data-line ${warn ? 'warn' : ''}`}>
      {warn && <AlertTriangle size={16} aria-hidden />} {label}
      <span className="muted"> · {t('modelNote')}</span>
    </p>
  );
}
