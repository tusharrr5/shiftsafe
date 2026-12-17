import { AlertTriangle, ArrowRight, Check, ChevronDown, Coffee, Eye, RefreshCw, Sparkles, Thermometer, Wind } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { CITIES } from '../../../core/cities';
import { addMinutesLocal, toIstLocal } from '../../../core/time';
import { usAqiCategory } from '../../../core/thresholds';
import type { HourAssessment, Level } from '../../../core/types';
import { DataLine, headline, shiftPartKey } from '../components/shiftText';
import { Voice } from '../components/Voice';
import { WeatherScene, type SceneMood } from '../components/WeatherScene';
import { fmtDay, fmtHour, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { worstVisibilityHour } from '../lib/briefing';
import { hrefFor } from '../lib/router';
import { dates, type T } from '../lib/shared';
import type { Planner } from '../state/usePlanner';

const Timeline = lazy(() => import('../components/Timeline').then((m) => ({ default: m.Timeline })));

export function greetingKey(now: Date): MsgKey {
  const h = Number(toIstLocal(now).slice(11, 13));
  return h >= 4 && h < 12 ? 'greetMorning' : h >= 12 && h < 17 ? 'greetAfternoon' : 'greetEvening';
}

export function longDate(now: Date, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata',
  }).format(now);
}

/** "Today's shift" only when it really is today; never call tomorrow's shift today's. */
export function shiftDayLabel(date: string, now: Date, t: T, lang: Lang): string {
  const { today, tomorrow } = dates(now);
  if (date === today) return t('todayShift');
  if (date === tomorrow) return t('tomorrowShift');
  return t('shiftOnDay', { day: fmtDay(`${date}T12:00`, lang) });
}

function Skeleton({ t }: { t: T }) {
  return (
    <div className="ov-skeleton" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
      <div className="sk sk-hero" /><div className="sk sk-line" /><div className="sk sk-row" />
    </div>
  );
}

export function Overview({ p }: { p: Planner }) {
  const { t, lang, now, data, derived } = p;
  const [whyOpen, setWhyOpen] = useState(false);
  const [hourly, setHourly] = useState(false);
  const cityName = lang === 'hi' ? CITIES[p.city].nameHi : CITIES[p.city].name;

  const greet = (
    <div className="ov-greet">
      <div>
        <h1 className="page-title" tabIndex={-1}>{t(greetingKey(now))}</h1>
        <p className="page-sub">{cityName} · {longDate(now, lang)}</p>
      </div>
      {derived && data && !p.tooOld && (
        <Voice lang={lang} t={t} analysis={derived.analysis} opt={derived.opt}
          simulated={data.data.source === 'simulated'} update={p.update} />
      )}
    </div>
  );

  if (!data) {
    return (
      <div className="screen">
        {greet}
        {p.error ? (
          <section className="state-card" role="alert">
            <AlertTriangle size={22} aria-hidden />
            <h2 className="section-title">{t('errorTitle')}</h2>
            <p className="muted">{t(p.error === 'unavailable' ? 'errorUnavailable' : p.error === 'timeout' ? 'errorTimeout' : 'errorNetwork')}</p>
            <button className="btn btn-primary" onClick={p.retry}><RefreshCw size={18} aria-hidden /> {t('retry')}</button>
          </section>
        ) : <Skeleton t={t} />}
      </div>
    );
  }

  if (p.tooOld || !derived) {
    return (
      <div className="screen">
        {greet}
        <section className="state-card" role="alert">
          <AlertTriangle size={22} aria-hidden />
          <h2 className="section-title">{t('tooOldTitle')}</h2>
          <DataLine data={data} t={t} lang={lang} now={now} offline={p.offline} />
          <p className="muted">{t('tooOldBody')}</p>
          {p.savedPlan && (
            <p className="small">{t('yourSavedSchedule')}: {fmtDay(p.savedPlan.breakStart, lang)} · {t('breakAt', { time: fmtTime(p.savedPlan.breakStart, lang) })}</p>
          )}
          <button className="btn btn-primary" onClick={p.retry}><RefreshCw size={18} aria-hidden /> {t('retry')}</button>
        </section>
      </div>
    );
  }

  const a = derived.analysis;
  const opt = derived.opt;
  const e = opt.explanation;
  const dur = derived.selected.durationHours;
  const hl = headline(a, t, lang);
  const w = worstVisibilityHour(a);
  const cold = [...a.hours].filter((h) => h.point.apparentC !== null).sort((x, y) => x.point.apparentC! - y.point.apparentC!)[0];
  const gust = [...a.hours].filter((h) => h.point.gustKmh !== null).sort((x, y) => y.point.gustKmh! - x.point.gustKmh!)[0];
  const aqiHour = [...a.hours].filter((h) => h.point.usAqi !== null).sort((x, y) => y.point.usAqi! - x.point.usAqi!)[0];
  const lv = (h: HourAssessment | null | undefined, f: string) => h?.reasons.find((r) => r.factor === f)?.level ?? 0;

  const startH = derived.selected.startHour;
  const mood: SceneMood = {
    fog: !w ? 0 : w.point.visibilityM! < 200 ? 2 : w.point.visibilityM! < 1000 ? 1 : 0,
    night: startH >= 18 || startH < 5,
    cold: !!cold && cold.point.apparentC! <= 10,
    unknown: a.hours.every((h) => h.point.visibilityM === null),
  };

  const better = (e.code === 'shift_later' || e.code === 'shift_earlier') ? e : null;
  const kept = p.kept;
  const moved = derived.offset !== 0;
  const brk = p.chosenBreak;
  const brkEnd = brk ? addMinutesLocal(brk, p.breakMin) : null;

  const saveBtn = (
    <button className={`btn btn-primary ${p.isCurrentSaved ? 'is-done' : ''}`} onClick={p.onSave}
      disabled={p.saving || p.isCurrentSaved || !brk || p.loading}>
      {p.isCurrentSaved ? <><Check size={18} aria-hidden /> {t('savedOk')}</> : p.saving ? t('saving') : t('savePlan')}
    </button>
  );

  return (
    <div className="screen overview">
      {greet}

      <section className={`hero ${mood.night ? 'is-night' : ''}`} aria-labelledby="hero-time">
        <div className="hero-scene"><WeatherScene mood={mood} /></div>
        <div className="hero-body">
          <p className="hero-eyebrow">{shiftDayLabel(derived.selected.date, now, t, lang)} · {t(shiftPartKey(startH))}</p>
          <p className="hero-time tnum" id="hero-time">
            <span>{fmtTime(a.shiftStart, lang)}</span><span className="hero-dash" aria-hidden> – </span><span className="sr-only"> {t('sumTo')} </span><span>{fmtTime(a.shiftEnd, lang)}</span>
          </p>
          <p className="hero-meta">
            {t('workingHours', { n: dur })}
            {moved && <> · {t('movedFrom', { from: fmtTime(opt.original.start, lang), to: fmtTime(opt.original.end, lang) })}</>}
          </p>
          <p className={`hero-headline tone-${hl.tone}`}>
            {hl.tone !== 'calm' && <AlertTriangle size={17} aria-hidden />}<span>{hl.text}</span>
          </p>
          <DataLine data={data} t={t} lang={lang} now={now} offline={p.offline} />
        </div>
      </section>

      <div className="ov-grid">
        <div className="ov-main">
          <section className={`rec ${better && !moved && !kept ? 'rec-better' : ''}`} aria-labelledby="rec-title">
            {better && !moved && !kept ? (
              <>
                <p className="rec-kicker"><Sparkles size={16} aria-hidden /> {t('recKicker')}</p>
                <h2 className="rec-title" id="rec-title">{t('recBetterTitle')}</h2>
                <p className="rec-body">{better.avoidedHigh > 0
                  ? t('recBodyHigh', { start: fmtTime(opt.recommended.start, lang), n: better.avoidedHigh, dur })
                  : better.avoidedLowVis > 0
                    ? t('recBodyLowVis', { start: fmtTime(opt.recommended.start, lang), lv: better.avoidedLowVis, dur })
                    : t('recBodyScore', { start: fmtTime(opt.recommended.start, lang), dur })}</p>
                <div className="actions">
                  <a className="btn btn-primary" href={hrefFor('compare')}>{t('compareShifts')} <ArrowRight size={18} aria-hidden /></a>
                  <button className="btn btn-quiet" onClick={p.keepOriginal}>{t('keepMyShift')}</button>
                </div>
              </>
            ) : moved ? (
              <>
                <h2 className="rec-title" id="rec-title">{t('recChosenTitle')}</h2>
                <p className="rec-body">{t('recChosenBody', { range: `${fmtTime(a.shiftStart, lang)} – ${fmtTime(a.shiftEnd, lang)}` })}</p>
                <div className="actions">
                  {saveBtn}
                  {p.isCurrentSaved
                    ? <a className="btn btn-quiet" href={hrefFor('saved')}>{t('viewSaved')}</a>
                    : <button className="btn btn-quiet" onClick={() => p.setOffset(0)}>{t('backToOriginal')}</button>}
                </div>
              </>
            ) : (
              <>
                <h2 className="rec-title" id="rec-title">{kept ? t('recKeptTitle') : t('recSameTitle')}</h2>
                <p className="rec-body">{kept ? t('recKeptBody') : t(`exp_${e.code}` as MsgKey, { dur })}</p>
                <div className="actions">
                  {saveBtn}
                  {p.isCurrentSaved
                    ? <a className="btn btn-quiet" href={hrefFor('saved')}>{t('viewSaved')}</a>
                    : <a className="btn btn-quiet" href={hrefFor('compare')}>{kept ? t('compareAgain') : t('seeStartTimes')}</a>}
                </div>
              </>
            )}
          </section>

          <section className="break-row" aria-labelledby="brk-label">
            <span className="break-icon" aria-hidden><Coffee size={20} /></span>
            <div className="break-text">
              <p className="break-label" id="brk-label">{p.customBreak ? t('yourBreak') : t('suggestedBreak')}</p>
              {brk && brkEnd ? (
                <p className="break-time tnum">{fmtTime(brk, lang)} – {fmtTime(brkEnd, lang)}</p>
              ) : (
                <p className="break-none">{t(`breakNone_${a.suggestion.note ?? 'insufficient_data'}` as MsgKey)}</p>
              )}
            </div>
            {brk && (
              <button className="btn btn-quiet btn-sm" aria-expanded={whyOpen} aria-controls="brk-why" onClick={() => setWhyOpen(!whyOpen)}>
                {whyOpen ? t('hideWhy') : t('why')}
              </button>
            )}
            {brk && whyOpen && (
              <p className="break-why" id="brk-why">
                {p.customBreak ? t('breakChosenNote') : a.suggestion.inProgress ? t('breakInProgress')
                  : a.suggestion.kind === 'worst_conditions' ? t('breakWhyWorst') : t('breakWhyMid')}
              </p>
            )}
          </section>
        </div>

        <section className="conditions" aria-labelledby="cond-title">
          <h2 className="section-title" id="cond-title">{t('conditionsTitle')}</h2>
          <dl className="cond-grid">
            <Cond icon={<Eye size={18} aria-hidden />} label={t('mLowestVis')} level={lv(w, 'visibility')}
              value={w ? fmtVisibility(w.point.visibilityM!) : t('noData')}
              sub={w ? `${fmtTime(w.time, lang)} · ${t(w.point.visibilityM! < 200 ? 'ctxDenseFog' : w.point.visibilityM! < 1000 ? 'ctxFog' : 'ctxClear')}` : t('ctxMissing')} />
            <Cond icon={<Thermometer size={18} aria-hidden />} label={t('mColdest')} level={lv(cold, 'cold')}
              value={cold ? fmtTemp(cold.point.apparentC!) : t('noData')}
              sub={cold ? `${fmtTime(cold.time, lang)} · ${t('ctxFeelsLike')}` : t('ctxMissing')} />
            <Cond icon={<Wind size={18} aria-hidden />} label={t('mGust')} level={lv(gust, 'wind')}
              value={gust ? fmtWind(gust.point.gustKmh!) : t('noData')}
              sub={gust ? `${fmtTime(gust.time, lang)} · ${t('ctxGust')}` : t('ctxMissing')} />
            <Cond icon={<span className="aqi-glyph" aria-hidden>AQI</span>} label={t('mAqi')} level={lv(aqiHour, 'air')}
              value={aqiHour ? String(Math.round(aqiHour.point.usAqi!)) : t('noData')}
              sub={aqiHour ? `${t(`aqi_${usAqiCategory(aqiHour.point.usAqi!)}` as MsgKey)} · ${t('ctxUsAqi')}` : t('ctxMissing')} />
          </dl>
          {(a.shiftWide.length > 0 || a.missingHours > 0 || data.data.notes.includes('air_unavailable')) && (
            <ul className="notes">
              {a.shiftWide.map((f) => <li key={f}>{t(`shiftWide_${f}` as MsgKey)}</li>)}
              {a.missingHours > 0 && <li>{t('missingNote', { n: a.missingHours })}</li>}
              {data.data.notes.includes('air_unavailable') && <li>{t('note_air_unavailable')}</li>}
            </ul>
          )}
        </section>
      </div>

      <section className="hours" aria-labelledby="hours-title">
        <div className="section-head">
          <h2 className="section-title" id="hours-title">{t('hoursTitle')}</h2>
        </div>
        <HourStrip levels={derived.selectedCandidate.cellLevels} hours={a.hours.map((h) => h.time)} brk={brk} now={now} t={t} lang={lang} />
        <button className="btn btn-quiet btn-block-sm hourly-toggle" aria-expanded={hourly} onClick={() => setHourly(!hourly)}>
          {hourly ? t('hideHourly') : t('viewHourly')} <ChevronDown size={18} aria-hidden className={hourly ? 'rot' : ''} />
        </button>
        {hourly && (
          <Suspense fallback={<p className="muted small">{t('loading')}</p>}>
            <Timeline lang={lang} t={t} now={now} points={data.points} analysis={a} chosenBreak={brk}
              onPickBreak={(time) => p.setCustomBreak(time)} />
          </Suspense>
        )}
      </section>
    </div>
  );
}

function Cond({ icon, label, value, sub, level }: { icon: JSX.Element; label: string; value: string; sub: string; level: Level }) {
  return (
    <div className={`cond lvl-${level}`}>
      <dt><span className="cond-icon">{icon}</span>{label}</dt>
      <dd>
        <span className="cond-value tnum">{value}</span>
        <span className="cond-sub">{sub}</span>
      </dd>
    </div>
  );
}

/** Compact summary of the working hours: one cell per hour, same colours as the Shift Window. */
function HourStrip({ levels, hours, brk, now, t, lang }: {
  levels: Record<string, Level | 'na'>; hours: string[]; brk: string | null; now: Date; t: T; lang: Lang;
}) {
  const nowKey = `${toIstLocal(now).slice(0, 13)}:00`;
  const every = hours.length > 10 ? 2 : 1;
  const label = (l: Level | 'na') => t(l === 'na' ? 'status_nodata' : l === 2 ? 'legendHigh' : l === 1 ? 'legendWatch' : 'legendTypical');
  return (
    <div className="hstrip">
      <ol className="hstrip-cells" aria-label={t('hourStripLabel')}>
        {hours.map((h, i) => {
          const l = levels[h] ?? 'na';
          const isBreak = brk?.slice(0, 13) === h.slice(0, 13);
          return (
            <li key={h} className={`hcell lv-${l} ${h === nowKey ? 'is-now' : ''}`}>
              <span className="hcell-bar">{isBreak && <Coffee size={13} aria-hidden />}</span>
              <span className="hcell-time" aria-hidden={i % every !== 0}>{i % every === 0 ? fmtHour(Number(h.slice(11, 13)), lang) : ''}</span>
              <span className="sr-only">{fmtTime(h, lang)}: {label(l)}{isBreak ? `, ${t('breakBadge')}` : ''}</span>
            </li>
          );
        })}
      </ol>
      <ul className="sw-legend" aria-hidden="true">
        <li><i className="lv-2" />{t('legendHigh')}</li>
        <li><i className="lv-1" />{t('legendWatch')}</li>
        <li><i className="lv-0" />{t('legendTypical')}</li>
        <li><i className="lv-na" />{t('legendNoData')}</li>
      </ul>
    </div>
  );
}
