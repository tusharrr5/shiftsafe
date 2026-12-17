/**
 * Spoken/readable shift briefing, built only from calculated results (never hardcoded advice).
 * Five short sections, in the order a rider needs them. Never meant to be used while riding.
 */
import { usAqiCategory } from '../../../core/thresholds';
import type { ForecastChangeReport, OptimizerResult, ShiftAnalysis } from '../../../core/types';
import { fmtDay, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { translate } from '../i18n';

export function worstVisibilityHour(a: ShiftAnalysis) {
  return a.hours
    .filter((h) => h.point.visibilityM !== null)
    .sort((x, y) => x.point.visibilityM! - y.point.visibilityM! || x.time.localeCompare(y.time))[0] ?? null;
}

export type BriefingSectionId = 'shift' | 'concern' | 'break' | 'adjust' | 'update';
export interface BriefingSection { id: BriefingSectionId; title: string; text: string }
export interface Briefing { intro: string | null; sections: BriefingSection[]; outro: string }

/** The main weather concern, in order: fog, cold, wind, air. */
function concern(a: ShiftAnalysis, t: (k: MsgKey, p?: Record<string, string | number>) => string, lang: Lang): string {
  const worst = worstVisibilityHour(a);
  if (worst && worst.point.visibilityM! < 1000) {
    return t(worst.point.visibilityM! < 200 ? 'vb_fog_dense' : 'vb_fog', { time: fmtTime(worst.time, lang), vis: fmtVisibility(worst.point.visibilityM!) });
  }
  const cold = a.hours.filter((h) => h.reasons.some((r) => r.factor === 'cold') && h.point.apparentC !== null)
    .sort((x, y) => x.point.apparentC! - y.point.apparentC!)[0];
  if (cold) return t('vb_cold', { time: fmtTime(cold.time, lang), temp: fmtTemp(cold.point.apparentC!) });
  const wind = a.hours.filter((h) => h.reasons.some((r) => r.factor === 'wind') && h.point.gustKmh !== null)
    .sort((x, y) => y.point.gustKmh! - x.point.gustKmh!)[0];
  if (wind) return t('vb_wind', { time: fmtTime(wind.time, lang), v: fmtWind(wind.point.gustKmh!) });
  const aqis = a.hours.map((h) => h.point.usAqi).filter((v): v is number => v !== null);
  if (aqis.length && a.shiftWide.includes('air')) return t('vb_air', { cat: t(`aqi_${usAqiCategory(Math.max(...aqis))}` as MsgKey) });
  return worst ? t('vb_no_concern') : t('vb_missing', { n: a.missingHours });
}

export function buildBriefing(
  lang: Lang, a: ShiftAnalysis, opt: OptimizerResult | null, simulated: boolean,
  update: ForecastChangeReport | null = null,
): Briefing {
  const t = (k: MsgKey, p?: Record<string, string | number>) => translate(lang, k, p);
  const sections: BriefingSection[] = [];

  sections.push({ id: 'shift', title: t('vb_sec_shift'),
    text: t('vb_shift', { day: fmtDay(a.shiftStart, lang), start: fmtTime(a.shiftStart, lang), end: fmtTime(a.shiftEnd, lang) }) });

  let c = concern(a, t, lang);
  if (a.missingHours > 0 && !c.includes(String(a.missingHours))) c += ` ${t('vb_missing', { n: a.missingHours })}`;
  sections.push({ id: 'concern', title: t('vb_sec_concern'), text: c });

  const s = a.suggestion;
  sections.push({ id: 'break', title: t('vb_sec_break'),
    text: s.start ? t('vb_break', { time: fmtTime(s.start, lang), min: s.minutes }) : t('vb_no_break') });

  const e = opt?.explanation;
  let adjust = t('vb_keep');
  if (opt && e && (e.code === 'shift_later' || e.code === 'shift_earlier')) {
    adjust = t(e.code === 'shift_later' ? 'vb_move_later' : 'vb_move_earlier', {
      h: e.hours, start: fmtTime(opt.recommended.start, lang), avoided: e.avoidedHigh,
    });
  } else if (e?.code === 'fixed_shift') {
    adjust = t('vb_fixed');
  }
  sections.push({ id: 'adjust', title: t('vb_sec_adjust'), text: adjust });

  if (update) {
    const text = update.status === 'changed' && update.highConcernFrom !== null
      ? t('vb_update_changed', { from: update.highConcernFrom, to: update.highConcernTo ?? 0 })
      : update.status === 'similar' ? t('vb_update_similar') : t('vb_update_none');
    sections.push({ id: 'update', title: t('vb_sec_update'), text });
  }

  return { intro: simulated ? t('vb_simulated') : null, sections, outro: t('vb_close') };
}

/** Plain text for speech: section titles become short spoken lead-ins. */
export function briefingSpeech(b: Briefing): string {
  return [b.intro, ...b.sections.map((s) => `${s.title}. ${s.text}`), b.outro].filter(Boolean).join(' ');
}
