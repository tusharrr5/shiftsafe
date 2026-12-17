import { AlertTriangle, ArrowRight, Check, Coffee, Eye, Pencil, RefreshCw, Thermometer, Wind } from 'lucide-react';
import { CITIES } from '../../../core/cities';
import { usAqiCategory } from '../../../core/thresholds';
import type { CandidateResult, CityId, ForecastResponse, HourAssessment, OptimizerResult, SavedPlan, ShiftAnalysis, ShiftSpec, ForecastChangeReport } from '../../../core/types';
import type { ApiError } from '../api';
import type { T } from '../App';
import { ageMinutes, fmtDay, fmtInstantTime, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { worstVisibilityHour } from '../lib/briefing';
import { Voice } from './Voice';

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

function Metric({ icon, label, value, sub, tone }: { icon: JSX.Element; label: string; value: string; sub: string; tone: string }) {
  return (
    <div className={`metric tone-${tone}`}>
      <span className="metric-label">{icon}{label}</span>
      <span className="metric-value">{value}</span>
      <span className="metric-sub">{sub}</span>
    </div>
  );
}

export function Hero(p: {
  lang: Lang; t: T; now: Date; city: CityId; data: ForecastResponse | null; derived: Derived | null;
  loading: boolean; error: ApiError['code'] | null; tooOld: boolean; offline: boolean;
  chosenBreak: string | null; customBreak: string | null; breakMin: number; saving: boolean; isSaved: boolean;
  savedPlan: SavedPlan | null; update?: ForecastChangeReport | null;
  onSave: () => void; onRetry: () => void; onCompare: () => void; onEdit: () => void; onUseSuggested: () => void;
}) {
  const { t, lang, data, derived } = p;

  if (!data) {
    if (p.error) {
      return (
        <div className="card hero error" role="alert">
          <h1 className="hero-title">{t('errorTitle')}</h1>
          <p>{t(p.error === 'unavailable' ? 'errorUnavailable' : p.error === 'timeout' ? 'errorTimeout' : 'errorNetwork')}</p>
          <button className="btn btn-primary" onClick={p.onRetry}><RefreshCw size={18} aria-hidden /> {t('retry')}</button>
        </div>
      );
    }
    return (
      <div className="card hero skeleton" aria-busy="true">
        <span className="sr-only">{t('loading')}</span>
        <div className="sk sk-line" /><div className="sk sk-title" /><div className="sk sk-line" /><div className="sk sk-block" />
      </div>
    );
  }

  if (p.tooOld || !derived) {
    return (
      <div className="card hero error" role="alert">
        <h1 className="hero-title">{t('tooOldTitle')}</h1>
        <DataLine data={data} t={t} lang={lang} now={p.now} offline={p.offline} />
        <p>{t('tooOldBody')}</p>
        {p.savedPlan && (
          <p className="saved-mini">
            {t('yourSavedSchedule')}: {fmtDay(p.savedPlan.breakStart, lang)} · {t('breakAt', { time: fmtTime(p.savedPlan.breakStart, lang) })}
          </p>
        )}
        <button className="btn btn-primary" onClick={p.onRetry}><RefreshCw size={18} aria-hidden /> {t('retry')}</button>
      </div>
    );
  }

  const a = derived.analysis;
  const opt = derived.opt;
  const hl = headline(a, t, lang);
  const e = opt.explanation;
  const suggestsMove = (e.code === 'shift_later' || e.code === 'shift_earlier') && derived.offset !== opt.recommended.offsetHours;
  const cityName = lang === 'hi' ? CITIES[p.city].nameHi : CITIES[p.city].name;
  const sug = a.suggestion;

  const w = worstVisibilityHour(a);
  const cold = [...a.hours].filter((h) => h.point.apparentC !== null).sort((x, y) => x.point.apparentC! - y.point.apparentC!)[0];
  const gust = [...a.hours].filter((h) => h.point.gustKmh !== null).sort((x, y) => y.point.gustKmh! - x.point.gustKmh!)[0];
  const aqiHour = [...a.hours].filter((h) => h.point.usAqi !== null).sort((x, y) => y.point.usAqi! - x.point.usAqi!)[0];
  const tone = (lvl: number) => (lvl === 2 ? 'attn' : lvl === 1 ? 'watch' : 'calm');
  const lv = (h: HourAssessment | null | undefined, f: string) => h?.reasons.find((r) => r.factor === f)?.level ?? 0;

  return (
    <div className="card hero">
      <div className="hero-head">
        <div>
          <p className="eyebrow">{t(shiftPartKey(derived.selected.startHour))} · {fmtDay(a.shiftStart, lang)} · {cityName}</p>
          <h1 className="hero-title tnum">{fmtTime(a.shiftStart, lang)} – {fmtTime(a.shiftEnd, lang)}</h1>
          <p className="muted small">
            {t('hoursN', { n: derived.selected.durationHours })}
            {derived.offset !== 0 && <> · {t('movedFrom', { from: fmtTime(opt.original.start, lang), to: fmtTime(opt.original.end, lang) })}</>}
          </p>
        </div>
        <button className="icon-btn subtle" onClick={p.onEdit} aria-label={t('editShift')} title={t('editShift')}>
          <Pencil size={18} aria-hidden />
        </button>
      </div>

      <DataLine data={data} t={t} lang={lang} now={p.now} offline={p.offline} />

      <p className={`headline tone-${hl.tone}`}>{hl.text}</p>

      {suggestsMove && 'hours' in e && (
        <div className="opt-teaser">
          <p>
            <strong>{t(e.code === 'shift_later' ? 'expLater' : 'expEarlier', {
              h: e.hours, dur: derived.selected.durationHours, n: e.avoidedHigh, lv: e.avoidedLowVis,
            })}</strong>
          </p>
          <div className="row-actions">
            <button className="btn btn-amber" onClick={p.onUseSuggested}>
              {t('useSuggestedShort', { start: fmtTime(opt.recommended.start, lang) })}
            </button>
            <button className="btn btn-ghost" onClick={p.onCompare}>{t('compareOptions')} <ArrowRight size={16} aria-hidden /></button>
          </div>
        </div>
      )}

      <div className="break-box">
        <Coffee size={22} aria-hidden />
        <div>
          {p.chosenBreak ? (
            <>
              <p className="break-main">
                {t(p.customBreak ? 'breakChosen' : 'breakConsider', { min: p.breakMin, time: fmtTime(p.chosenBreak, lang) })}
              </p>
              <p className="small muted">
                {p.customBreak ? t('breakChosenNote')
                  : sug.inProgress ? t('breakInProgress')
                  : sug.kind === 'worst_conditions' ? t('breakWhyWorst')
                  : t('breakWhyMid')}
              </p>
            </>
          ) : (
            <p className="break-main">{t(`breakNone_${sug.note ?? 'insufficient_data'}` as MsgKey)}</p>
          )}
        </div>
      </div>

      <div className="metrics-grid">
        <Metric icon={<Eye size={16} aria-hidden />} label={t('mLowestVis')} tone={tone(lv(w, 'visibility'))}
          value={w ? fmtVisibility(w.point.visibilityM!) : t('noData')}
          sub={w ? `${fmtTime(w.time, lang)} · ${t(w.point.visibilityM! < 200 ? 'ctxDenseFog' : w.point.visibilityM! < 1000 ? 'ctxFog' : 'ctxClear')}` : t('ctxMissing')} />
        <Metric icon={<Thermometer size={16} aria-hidden />} label={t('mColdest')} tone={tone(lv(cold, 'cold'))}
          value={cold ? fmtTemp(cold.point.apparentC!) : t('noData')}
          sub={cold ? `${fmtTime(cold.time, lang)} · ${t('ctxFeelsLike')}` : t('ctxMissing')} />
        <Metric icon={<Wind size={16} aria-hidden />} label={t('mGust')} tone={tone(lv(gust, 'wind'))}
          value={gust ? fmtWind(gust.point.gustKmh!) : t('noData')}
          sub={gust ? `${fmtTime(gust.time, lang)} · ${t('ctxGust')}` : t('ctxMissing')} />
        <Metric icon={<span className="aqi-dot" aria-hidden />} label={t('mAqi')} tone={tone(lv(aqiHour, 'air'))}
          value={aqiHour ? String(Math.round(aqiHour.point.usAqi!)) : t('noData')}
          sub={aqiHour ? `${t(`aqi_${usAqiCategory(aqiHour.point.usAqi!)}` as MsgKey)} · ${t('ctxUsAqi')}` : t('ctxMissing')} />
      </div>

      {(a.shiftWide.length > 0 || a.missingHours > 0 || data.data.notes.includes('air_unavailable')) && (
        <ul className="notes">
          {a.shiftWide.map((f) => <li key={f}>{t(`shiftWide_${f}` as MsgKey)}</li>)}
          {a.missingHours > 0 && <li>{t('missingNote', { n: a.missingHours })}</li>}
          {data.data.notes.includes('air_unavailable') && <li>{t('note_air_unavailable')}</li>}
        </ul>
      )}

      <div className="row-actions hero-actions">
        <button className={`btn btn-primary ${p.isSaved ? 'is-done' : ''}`} onClick={p.onSave}
          disabled={p.saving || p.isSaved || !p.chosenBreak || p.loading}>
          {p.isSaved ? <><Check size={18} aria-hidden /> {t('savedOk')}</> : p.saving ? t('saving') : t('savePlan')}
        </button>
        <Voice lang={lang} t={t} analysis={a} opt={opt} simulated={data.data.source === 'simulated'} update={p.update ?? null} />
      </div>
    </div>
  );
}
