import { ArrowRight, Info } from 'lucide-react';
import { CITIES } from '../../../core/cities';
import { addMinutesLocal } from '../../../core/time';
import type { CityId, FlexHours, ShiftSpec } from '../../../core/types';
import { dates, type T } from '../App';
import { fmtDay, fmtHour, fmtTime } from '../format';
import type { Lang } from '../i18n';

const PRESETS = [
  { key: 'presetMorning', start: 6 },
  { key: 'presetAfternoon', start: 14 },
  { key: 'presetNight', start: 22 },
] as const;
const BREAKS = [15, 30, 45, 60];
const CITY_IDS: CityId[] = ['ghaziabad', 'noida', 'delhi'];

export function PlanForm(p: {
  lang: Lang; t: T; now: Date; desktop: boolean;
  city: CityId; setCity: (c: CityId) => void;
  shift: ShiftSpec; setShift: (s: ShiftSpec) => void;
  breakMin: number; setBreakMin: (n: number) => void;
  flex: FlexHours; setFlex: (f: FlexHours) => void;
  onDone: () => void;
}) {
  const { t, lang, shift } = p;
  const { today, tomorrow } = dates(p.now);
  const start = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, shift.durationHours * 60);
  const overnight = end.slice(0, 10) !== shift.date;

  return (
    <div className="card plan">
      <h2 className="card-title">{t('planTitle')}</h2>

      <fieldset>
        <legend>{t('cityTitle')}</legend>
        <div className="seg seg-3">
          {CITY_IDS.map((c) => (
            <button key={c} type="button" aria-pressed={p.city === c} onClick={() => p.setCity(c)}>
              {lang === 'hi' ? CITIES[c].nameHi : CITIES[c].name}
            </button>
          ))}
        </div>
        <p className="hint">{t('cityHint')}</p>
      </fieldset>

      <fieldset>
        <legend>{t('dayTitle')}</legend>
        <div className="seg seg-2">
          {([['today', today], ['tomorrow', tomorrow]] as const).map(([k, d]) => (
            <button key={k} type="button" aria-pressed={shift.date === d} onClick={() => p.setShift({ ...shift, date: d })}>
              {t(k)} <small>{fmtDay(`${d}T12:00`, lang)}</small>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t('shiftTitle')}</legend>
        <div className="seg seg-3">
          {PRESETS.map((pr) => (
            <button key={pr.key} type="button" aria-pressed={shift.startHour === pr.start && shift.durationHours === 8}
              onClick={() => p.setShift({ ...shift, startHour: pr.start, durationHours: 8 })}>
              {t(pr.key)} <small>{fmtHour(pr.start, lang)} – {fmtHour((pr.start + 8) % 24, lang)}</small>
            </button>
          ))}
        </div>
        <div className="row2">
          <label>
            <span>{t('startLabel')}</span>
            <select value={shift.startHour} onChange={(e) => p.setShift({ ...shift, startHour: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fmtHour(h, lang)}</option>)}
            </select>
          </label>
          <label>
            <span>{t('lengthLabel')}</span>
            <select value={shift.durationHours} onChange={(e) => p.setShift({ ...shift, durationHours: Number(e.target.value) })}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{t('hoursN', { n })}</option>)}
            </select>
          </label>
        </div>
        <p className="end-time" aria-live="polite">
          {t('endsAt', { time: fmtTime(end, lang) })}
          {overnight && <> · <strong>{t('nextDay', { day: fmtDay(end, lang) })}</strong></>}
        </p>
      </fieldset>

      <fieldset>
        <legend>{t('breakLen')}</legend>
        <div className="seg seg-4">
          {BREAKS.map((b) => (
            <button key={b} type="button" aria-pressed={p.breakMin === b} onClick={() => p.setBreakMin(b)}>{t('minN', { n: b })}</button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t('flexTitle')}</legend>
        <div className="seg seg-4">
          {([0, 1, 2, 3] as const).map((f) => (
            <button key={f} type="button" aria-pressed={p.flex === f} onClick={() => p.setFlex(f)}>
              {f === 0 ? t('flexFixed') : t('flexPlusMinus', { n: f })}
            </button>
          ))}
        </div>
        <p className="hint"><Info size={14} aria-hidden /> {t('flexHint')}</p>
      </fieldset>

      {!p.desktop && (
        <button className="btn btn-primary btn-block" onClick={p.onDone}>{t('seeMyShift')} <ArrowRight size={18} aria-hidden /></button>
      )}
    </div>
  );
}
