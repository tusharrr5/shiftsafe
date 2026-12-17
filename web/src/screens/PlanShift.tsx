import { ArrowRight, Minus, Plus } from 'lucide-react';
import { CITIES } from '../../../core/cities';
import { addMinutesLocal } from '../../../core/time';
import type { CityId, FlexHours } from '../../../core/types';
import { startedAtOptions } from '../components/QuickSetup';
import { fmtDay, fmtHour, fmtTime } from '../format';
import type { MsgKey } from '../i18n';
import type { Route } from '../lib/router';
import { dates } from '../lib/shared';
import type { Planner } from '../state/usePlanner';
import { shiftDayLabel } from './Overview';

const CITY_IDS: CityId[] = ['ghaziabad', 'noida', 'delhi'];
const PRESETS = [
  { key: 'presetMorning', start: 6 },
  { key: 'presetAfternoon', start: 14 },
  { key: 'presetNight', start: 22 },
] as const;
const BREAKS = [15, 30, 45, 60];

/**
 * One calm page instead of a wizard: five short choices and a live summary. Nothing is fetched
 * until a field that changes the forecast request changes; "Analyse my shift" opens the Overview.
 */
export function PlanShift({ p, go }: { p: Planner; go: (r: Route) => void }) {
  const { t, lang, shift, now } = p;
  const { today, tomorrow } = dates(now);
  const start = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, shift.durationHours * 60);
  const overnight = end.slice(0, 10) !== shift.date;
  const mode = p.setupMode;
  const started = startedAtOptions(now, shift.durationHours);
  const cityName = (c: CityId) => (lang === 'hi' ? CITIES[c].nameHi : CITIES[c].name);
  const setDuration = (n: number) => p.setShift({ ...shift, durationHours: Math.max(1, Math.min(12, n)) });

  const flexLabel = mode === 'working' ? t('qsWorking') : p.flex === 0 ? t('qsFixed') : t('flexSummary', { n: p.flex });

  return (
    <div className="screen plan-screen">
      <div className="page-head">
        <h1 className="page-title" tabIndex={-1}>{t('planTitle')}</h1>
        <p className="page-sub">{t('planSub')}</p>
      </div>

      <div className="plan-layout">
        <form className="plan-form" onSubmit={(e) => { e.preventDefault(); go('overview'); }}>
          <fieldset className="field">
            <legend><span className="step">1</span>{t('cityTitle')}</legend>
            <div className="seg seg-3">
              {CITY_IDS.map((c) => (
                <button key={c} type="button" aria-pressed={p.city === c} onClick={() => p.setCity(c)}>{cityName(c)}</button>
              ))}
            </div>
            <p className="hint">{t('cityHint')}</p>
          </fieldset>

          <fieldset className="field">
            <legend><span className="step">2</span>{t('qsTitle')}</legend>
            <div className="seg seg-3">
              {(['fixed', 'flexible', 'working'] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m}
                  onClick={() => p.quickSetup(m, m === 'working' ? (started[1] ?? started[0]) : undefined)}>
                  {t(m === 'fixed' ? 'qsFixed' : m === 'flexible' ? 'qsFlexible' : 'qsWorking')}
                </button>
              ))}
            </div>
            {mode === 'flexible' && (
              <div className="sub-field">
                <p className="sub-label" id="flex-amt">{t('flexAmount')}</p>
                <div className="seg seg-3" role="group" aria-labelledby="flex-amt">
                  {([1, 2, 3] as FlexHours[]).map((f) => (
                    <button key={f} type="button" aria-pressed={p.flex === f} onClick={() => p.setFlex(f)}>{t('flexPlusMinus', { n: f })}</button>
                  ))}
                </div>
              </div>
            )}
            <p className="hint">{t(mode === 'fixed' ? 'qsFixedBody' : mode === 'flexible' ? 'qsFlexibleBody' : 'qsWorkingBody')}</p>
          </fieldset>

          {mode !== 'working' && (
            <fieldset className="field">
              <legend><span className="step">3</span>{t('dayTitle')}</legend>
              <div className="seg seg-2">
                {([['today', today], ['tomorrow', tomorrow]] as const).map(([k, d]) => (
                  <button key={k} type="button" aria-pressed={shift.date === d} onClick={() => p.setShift({ ...shift, date: d })}>
                    {t(k)} <small>{fmtDay(`${d}T12:00`, lang)}</small>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="field">
            <legend><span className="step">{mode === 'working' ? 3 : 4}</span>{t('timingTitle')}</legend>
            {mode !== 'working' && (
              <div className="chips" role="group" aria-label={t('presetsLabel')}>
                {PRESETS.map((pr) => (
                  <button key={pr.key} type="button" className="chip-btn" aria-pressed={shift.startHour === pr.start && shift.durationHours === 8}
                    onClick={() => p.setShift({ ...shift, startHour: pr.start, durationHours: 8 })}>
                    {t(pr.key as MsgKey)} <small>{fmtHour(pr.start, lang)}–{fmtHour((pr.start + 8) % 24, lang)}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="timing">
              <label className="select-field">
                <span>{mode === 'working' ? t('qsStartedAt') : t('startLabel')}</span>
                {mode === 'working' ? (
                  <select value={started.includes(start) ? start : ''} onChange={(e) => p.quickSetup('working', e.target.value)}>
                    {!started.includes(start) && <option value="">—</option>}
                    {started.map((o) => <option key={o} value={o}>{fmtTime(o, lang)}</option>)}
                  </select>
                ) : (
                  <select value={shift.startHour} onChange={(e) => p.setShift({ ...shift, startHour: Number(e.target.value) })}>
                    {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fmtHour(h, lang)}</option>)}
                  </select>
                )}
              </label>
              <div className="select-field">
                <span id="dur-label">{t('lengthLabel')}</span>
                <div className="stepper" role="group" aria-labelledby="dur-label">
                  <button type="button" onClick={() => setDuration(shift.durationHours - 1)} disabled={shift.durationHours <= 1} aria-label={t('durLess')}><Minus size={18} aria-hidden /></button>
                  <output className="tnum" aria-live="polite">{t('hoursN', { n: shift.durationHours })}</output>
                  <button type="button" onClick={() => setDuration(shift.durationHours + 1)} disabled={shift.durationHours >= 12} aria-label={t('durMore')}><Plus size={18} aria-hidden /></button>
                </div>
              </div>
              <div className="select-field end-field">
                <span>{t('endsLabel')}</span>
                <p className="end-value tnum" aria-live="polite">
                  {fmtTime(end, lang)}{overnight && <small> · {t('nextDay', { day: fmtDay(end, lang) })}</small>}
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset className="field">
            <legend><span className="step">{mode === 'working' ? 4 : 5}</span>{t('breakLen')}</legend>
            <div className="seg seg-4">
              {BREAKS.map((b) => (
                <button key={b} type="button" aria-pressed={p.breakMin === b} onClick={() => p.setBreakMin(b)}>{t('minN', { n: b })}</button>
              ))}
            </div>
          </fieldset>

          <div className="plan-submit">
            <div className="plan-summary" aria-live="polite">
              <p className="ps-main tnum">{fmtTime(start, lang)} – {fmtTime(end, lang)}</p>
              <p className="ps-sub">{shiftDayLabel(shift.date, now, t, lang)} · {cityName(p.city)}</p>
              <p className="ps-sub">{t('hoursN', { n: shift.durationHours })} · {t('breakMinShort', { n: p.breakMin })} · {flexLabel}</p>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">{t('analyse')} <ArrowRight size={18} aria-hidden /></button>
          </div>
        </form>
      </div>
    </div>
  );
}
