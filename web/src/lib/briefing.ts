/**
 * Spoken/readable shift briefing, built only from calculated results (never hardcoded advice).
 */
import { usAqiCategory } from '../../../core/thresholds';
import type { OptimizerResult, ShiftAnalysis } from '../../../core/types';
import { fmtDay, fmtTime, fmtVisibility } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { translate } from '../i18n';

export function worstVisibilityHour(a: ShiftAnalysis) {
  return a.hours
    .filter((h) => h.point.visibilityM !== null)
    .sort((x, y) => x.point.visibilityM! - y.point.visibilityM! || x.time.localeCompare(y.time))[0] ?? null;
}

export function buildBriefing(lang: Lang, a: ShiftAnalysis, opt: OptimizerResult | null, simulated: boolean): string[] {
  const t = (k: MsgKey, p?: Record<string, string | number>) => translate(lang, k, p);
  const out: string[] = [];
  if (simulated) out.push(t('vb_simulated'));
  out.push(t('vb_shift', { day: fmtDay(a.shiftStart, lang), start: fmtTime(a.shiftStart, lang), end: fmtTime(a.shiftEnd, lang) }));

  const worst = worstVisibilityHour(a);
  if (worst && worst.point.visibilityM! < 1000) {
    out.push(t(worst.point.visibilityM! < 200 ? 'vb_fog_dense' : 'vb_fog', {
      time: fmtTime(worst.time, lang), vis: fmtVisibility(worst.point.visibilityM!),
    }));
  } else if (worst) {
    out.push(t('vb_no_fog'));
  }
  const aqis = a.hours.map((h) => h.point.usAqi).filter((v): v is number => v !== null);
  if (aqis.length && a.shiftWide.includes('air')) {
    out.push(t('vb_air', { cat: t(`aqi_${usAqiCategory(Math.max(...aqis))}` as MsgKey) }));
  }
  const s = a.suggestion;
  if (s.start) out.push(t('vb_break', { time: fmtTime(s.start, lang), min: s.minutes }));
  else out.push(t('vb_no_break'));

  const e = opt?.explanation;
  if (opt && e && (e.code === 'shift_later' || e.code === 'shift_earlier')) {
    out.push(t(e.code === 'shift_later' ? 'vb_move_later' : 'vb_move_earlier', {
      h: e.hours, start: fmtTime(opt.recommended.start, lang), avoided: e.avoidedHigh,
    }));
  }
  if (a.missingHours > 0) out.push(t('vb_missing', { n: a.missingHours }));
  out.push(t('vb_close'));
  return out;
}
