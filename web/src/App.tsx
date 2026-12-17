import { useCallback, useEffect, useRef, useState } from 'react';
import { CITIES } from '../../core/cities';
import { usAqiCategory } from '../../core/thresholds';
import { addMinutesLocal, istDate, toIstLocal } from '../../core/time';
import type {
  CityId, Factor, ForecastResponse, HourAssessment, SavedPlan, Scenario, ShiftSpec,
} from '../../core/types';
import { ApiError, deletePlan, getForecast, loadPlan, savePlan } from './api';
import { ageMinutes, fmtDay, fmtHour, fmtInstantTime, fmtPm, fmtTemp, fmtTime, fmtVisibility, fmtWind } from './format';
import { translate, type Lang, type MsgKey } from './i18n';

type T = (key: MsgKey, params?: Record<string, string | number>) => string;

const PRESETS = [
  { key: 'presetMorning', start: 6, hours: 8 },
  { key: 'presetAfternoon', start: 14, hours: 8 },
  { key: 'presetNight', start: 22, hours: 8 },
] as const;
const BREAKS = [15, 30, 45, 60];
const CITY_IDS: CityId[] = ['ghaziabad', 'noida', 'delhi'];

function dates(now: Date) {
  const today = istDate(now);
  return { today, tomorrow: addMinutesLocal(`${today}T00:00`, 24 * 60).slice(0, 10) };
}

function initialShift(now: Date): ShiftSpec {
  const { today, tomorrow } = dates(now);
  const hour = Number(toIstLocal(now).slice(11, 13));
  return { date: hour < 6 ? today : tomorrow, startHour: 6, durationHours: 8 };
}

const stored = <V extends string>(key: string, allowed: readonly V[], fallback: V): V => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  return allowed.includes(v as V) ? (v as V) : fallback;
};

export default function App() {
  const [lang, setLang] = useState<Lang>(() => stored('shiftsafe.lang', ['en', 'hi'] as const, 'en'));
  const [city, setCity] = useState<CityId>(() => stored('shiftsafe.city', CITY_IDS, 'ghaziabad'));
  const [shift, setShift] = useState<ShiftSpec>(() => initialShift(new Date()));
  const [scenario, setScenario] = useState<Scenario>('live');
  const [breakMin, setBreakMin] = useState(30);
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError['code'] | null>(null);
  const [customBreak, setCustomBreak] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedPlan | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [now, setNow] = useState(() => new Date());
  const [reloadKey, setReloadKey] = useState(0);
  const reqId = useRef(0);

  const t: T = useCallback((k, p) => translate(lang, k, p), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem('shiftsafe.lang', lang);
  }, [lang]);
  useEffect(() => localStorage.setItem('shiftsafe.city', city), [city]);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    loadPlan().then(setSaved).catch(() => setSaved(null));
  }, []);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    setCustomBreak(null);
    getForecast({ city, shift, scenario, breakMin })
      .then((r) => { if (id === reqId.current) setData(r); })
      .catch((e: unknown) => {
        if (id !== reqId.current) return;
        setData(null);
        setError(e instanceof ApiError ? e.code : 'network');
      })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [city, shift, scenario, breakMin, reloadKey]);

  const { today, tomorrow } = dates(now);
  const suggestion = data?.analysis.suggestion;
  const chosenStart = customBreak ?? suggestion?.start ?? null;
  const isSaved = !!saved && !!chosenStart && saved.breakStart === chosenStart && saved.cityId === city &&
    saved.breakMinutes === breakMin && saved.scenario === scenario;

  async function onSave() {
    if (!chosenStart) return;
    setSaveState('saving');
    try {
      const p = await savePlan({ cityId: city, scenario, shift, breakStart: chosenStart, breakMinutes: breakMin });
      setSaved(p);
      setSaveState('idle');
    } catch {
      setSaveState('failed');
    }
  }

  async function onRemove() {
    try {
      await deletePlan();
      setSaved(null);
    } catch {
      /* keep showing it; the user can retry */
    }
  }

  function openSaved(p: SavedPlan) {
    setCity(p.cityId);
    setScenario(p.scenario);
    setBreakMin(p.breakMinutes);
    setShift(p.shift);
  }

  return (
    <div className="app">
      <a className="skip" href="#results">{t('skip')}</a>
      <header className="topbar">
        <div className="brand">
          <Logo />
          <div>
            <h1>ShiftSafe</h1>
            <p className="tagline">{t('tagline')}</p>
          </div>
        </div>
        <button className="lang" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
          title={t('langToggleLabel')} lang={lang === 'en' ? 'hi' : 'en'}>
          {t('langToggle')}
        </button>
      </header>

      <main>
        {saved && <SavedCard plan={saved} lang={lang} t={t} onRemove={onRemove} onOpen={() => openSaved(saved)} />}

        <section className="card" aria-labelledby="city-h">
          <h2 id="city-h">{t('cityTitle')}</h2>
          <div className="seg seg-3" role="group" aria-labelledby="city-h">
            {CITY_IDS.map((c) => (
              <button key={c} aria-pressed={city === c} onClick={() => setCity(c)}>
                {lang === 'hi' ? CITIES[c].nameHi : CITIES[c].name}
              </button>
            ))}
          </div>
          <p className="hint">{t('cityHint')}</p>
        </section>

        <section className="card" aria-labelledby="shift-h">
          <h2 id="shift-h">{t('shiftTitle')}</h2>
          <div className="seg seg-2" role="group" aria-label={t('shiftTitle')}>
            {([['today', today], ['tomorrow', tomorrow]] as const).map(([k, d]) => (
              <button key={k} aria-pressed={shift.date === d} onClick={() => setShift({ ...shift, date: d })}>
                {t(k)} <small>{fmtDay(`${d}T12:00`, lang)}</small>
              </button>
            ))}
          </div>
          <div className="seg seg-3 presets" role="group" aria-label={t('shiftTitle')}>
            {PRESETS.map((p) => {
              const active = shift.startHour === p.start && shift.durationHours === p.hours;
              return (
                <button key={p.key} aria-pressed={active}
                  onClick={() => setShift({ ...shift, startHour: p.start, durationHours: p.hours })}>
                  {t(p.key)}
                  <small>{fmtHour(p.start, lang)} – {fmtHour((p.start + p.hours) % 24, lang)}</small>
                </button>
              );
            })}
          </div>
          <div className="row2">
            <label>
              <span>{t('startLabel')}</span>
              <select value={shift.startHour} onChange={(e) => setShift({ ...shift, startHour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{fmtTime(`2026-01-01T${String(h).padStart(2, '0')}:00`, lang)}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{t('lengthLabel')}</span>
              <select value={shift.durationHours}
                onChange={(e) => setShift({ ...shift, durationHours: Number(e.target.value) })}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{t('hoursN', { n })}</option>
                ))}
              </select>
            </label>
          </div>
          <h3 id="break-h">{t('breakLen')}</h3>
          <div className="seg seg-4" role="group" aria-labelledby="break-h">
            {BREAKS.map((b) => (
              <button key={b} aria-pressed={breakMin === b} onClick={() => setBreakMin(b)}>{t('minN', { n: b })}</button>
            ))}
          </div>
        </section>

        <section className="card" aria-labelledby="data-h">
          <h2 id="data-h">{t('dataTitle')}</h2>
          <div className="seg seg-3 modes" role="group" aria-labelledby="data-h">
            {([['live', 'modeLive'], ['fog', 'modeFog'], ['gaps', 'modeGaps']] as const).map(([s, k]) => (
              <button key={s} aria-pressed={scenario === s} onClick={() => setScenario(s)} className={s !== 'live' ? 'demo' : ''}>
                {t(k)}
                {s !== 'live' && <span className="tag">{t('simulatedTag')}</span>}
              </button>
            ))}
          </div>
        </section>

        <div id="results" aria-live="polite" aria-busy={loading}>
          {scenario !== 'live' && <div className="sim-banner" role="note">{t('simBanner')}</div>}
          {loading && !data && <div className="card muted">{t('loading')}</div>}
          {error && (
            <div className="card error" role="alert">
              <p>{t(error === 'unavailable' ? 'errorUnavailable' : error === 'timeout' ? 'errorTimeout' : 'errorNetwork')}</p>
              <button className="btn" onClick={() => setReloadKey((k) => k + 1)}>{t('retry')}</button>
            </div>
          )}
          {data && !error && (
            <div className={loading ? 'results dim' : 'results'}>
              <SourceLine data={data} lang={lang} t={t} now={now} onRefresh={() => setReloadKey((k) => k + 1)} />
              <Summary data={data} t={t} />
              <BreakCard data={data} lang={lang} t={t} chosen={chosenStart} custom={customBreak !== null}
                breakMin={breakMin} onSave={onSave} saveState={saveState} isSaved={isSaved} />
              <Timeline data={data} lang={lang} t={t} chosen={chosenStart}
                onPick={(time) => { setCustomBreak(time === suggestion?.start ? null : time); }} />
            </div>
          )}
        </div>

        <section className="card how" aria-labelledby="how-h">
          <h2 id="how-h">{t('howTitle')}</h2>
          <ul>
            <li>{t('how1')}</li>
            <li>{t('how2')}</li>
            <li>{t('how3')}</li>
            <li>{t('how4')}</li>
          </ul>
        </section>
      </main>

      <footer>
        <p className="disclaimer">{t('disclaimer')}</p>
        <p>{t('privacy')}</p>
        <p>
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{t('attributionWeather')}</a>
          {' · '}
          <a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noreferrer">{t('attributionAir')}</a>
          {' · '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">{t('licence')}</a>
        </p>
      </footer>
    </div>
  );
}

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 3 6 10v12c0 11 7.6 19.6 18 23 10.4-3.4 18-12 18-23V10L24 3Z" fill="#F2A93B" />
      <path d="M14 21h20M12 27h24M15 33h18" stroke="#13294B" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function SourceLine({ data, lang, t, now, onRefresh }: {
  data: ForecastResponse; lang: Lang; t: T; now: Date; onRefresh: () => void;
}) {
  const d = data.data;
  const age = ageMinutes(d.fetchedAt, now);
  const ageText = age >= 60 ? t('hoursAgo', { n: Math.floor(age / 60) }) : t('minutesAgo', { n: age });
  const time = fmtInstantTime(d.fetchedAt, lang);
  if (d.source === 'simulated') return null;
  const stale = d.source === 'stale';
  const old = !stale && age >= 60;
  return (
    <div className={`source ${stale || old ? 'warn' : ''}`}>
      <p>
        {stale ? t('sourceStale', { time, age: ageText })
          : d.source === 'cache' ? t('sourceCache', { time, age: ageText })
          : t('sourceLive', { time })}
        {old && <> {t('sourceOld', { age: ageText })}</>}
      </p>
      <p className="small">{t('modelNote')}</p>
      <button className="btn ghost" onClick={onRefresh}>{t('refresh')}</button>
    </div>
  );
}

function Summary({ data, t }: { data: ForecastResponse; t: T }) {
  const a = data.analysis;
  const total = a.hours.length;
  const watch = Object.values(a.standout).filter((l) => l === 1).length;
  const noVis = a.hours.filter((h) => h.missing.includes('visibility')).length;
  const aqis = a.hours.map((h) => h.point.usAqi).filter((v): v is number => v !== null);
  const maxAqi = aqis.length ? Math.max(...aqis) : null;
  return (
    <section className="card summary" aria-labelledby="sum-h">
      <h2 id="sum-h" className={a.attentionCount ? 'attn' : ''}>
        {a.attentionCount > 0 ? t('summaryAttention', { n: a.attentionCount, total })
          : noVis > 0 ? t('summaryIncomplete', { n: noVis, total })
          : watch > 0 ? t('summaryWatch', { n: watch, total })
          : t('summaryNone')}
      </h2>
      <ul className="notes">
        {a.shiftWide.map((f) => (
          <li key={f}>
            {f === 'air' && maxAqi !== null
              ? t('shiftWide_air', { cat: t(`aqi_${usAqiCategory(maxAqi)}` as MsgKey), aqi: maxAqi })
              : t(`shiftWide_${f}` as MsgKey)}
          </li>
        ))}
        {a.missingHours > 0 && <li>{t('missingNote', { n: a.missingHours })}</li>}
        {data.data.notes.filter((n) => ['air_unavailable', 'weather_unavailable', 'visibility_gaps'].includes(n))
          .map((n) => <li key={n}>{t(`note_${n}` as MsgKey)}</li>)}
      </ul>
    </section>
  );
}

function compareText(t: T, f: Factor, v: number) {
  switch (f) {
    case 'visibility': return fmtVisibility(v);
    case 'cold': return fmtTemp(v);
    case 'wind': return fmtWind(v);
    case 'air': return fmtPm(v);
  }
  return t('noData');
}

function BreakCard(props: {
  data: ForecastResponse; lang: Lang; t: T; chosen: string | null; custom: boolean; breakMin: number;
  onSave: () => void; saveState: 'idle' | 'saving' | 'failed'; isSaved: boolean;
}) {
  const { data, lang, t, chosen, custom, breakMin } = props;
  const s = data.analysis.suggestion;
  if (s.kind === 'none' && !custom) {
    return (
      <section className="card break none" aria-labelledby="break-title">
        <h2 id="break-title">{t('breakTitle')}</h2>
        <p>{t(`breakNone_${s.note}` as MsgKey)}</p>
      </section>
    );
  }
  const end = chosen ? addMinutesLocal(chosen, breakMin) : null;
  return (
    <section className="card break" aria-labelledby="break-title">
      <h2 id="break-title">{t('breakTitle')}</h2>
      {chosen && end && (
        <p className="break-time">
          {fmtTime(chosen, lang)} – {fmtTime(end, lang)} <span className="ist">IST</span>
          <small>{fmtDay(chosen, lang)}</small>
        </p>
      )}
      {!custom && (
        <>
          <p>{t(s.kind === 'worst_conditions' ? 'breakWorst' : 'breakMid')}</p>
          {s.comparisons.length > 0 && (
            <ul className="why-list">
              {s.comparisons.map((c) => (
                <li key={c.factor}>
                  {t(`cmp_${c.factor}` as MsgKey, {
                    v: compareText(t, c.factor, c.hourValue), m: compareText(t, c.factor, c.shiftMedian),
                  })}
                </li>
              ))}
            </ul>
          )}
          {data.baseline?.start && s.start && data.baseline.start !== s.start && (
            <p className="changed">
              {t('baselineChanged', { old: fmtTime(data.baseline.start, lang), new: fmtTime(s.start, lang) })}
            </p>
          )}
        </>
      )}
      <button className={`btn primary ${props.isSaved ? 'done' : ''}`} onClick={props.onSave}
        disabled={props.saveState === 'saving' || props.isSaved || !chosen}>
        {props.isSaved ? `✓ ${t('savedOk')}` : props.saveState === 'saving' ? t('saving') : t('saveBreak')}
      </button>
      {props.saveState === 'failed' && <p className="err-text" role="alert">{t('saveFailed')}</p>}
    </section>
  );
}

function hourStatus(h: HourAssessment, standout: number): '2' | '1' | '0' | 'nodata' {
  if (h.missing.length === 4) return 'nodata';
  return String(standout) as '2' | '1' | '0';
}

function Timeline({ data, lang, t, chosen, onPick }: {
  data: ForecastResponse; lang: Lang; t: T; chosen: string | null; onPick: (time: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const a = data.analysis;
  const chosenHour = chosen?.slice(0, 13);
  return (
    <section className="card timeline" aria-labelledby="tl-h">
      <h2 id="tl-h">{t('timelineTitle')}</h2>
      <p className="hint">{t('timelineHint')}</p>
      <ol>
        {a.hours.map((h, i) => {
          const status = hourStatus(h, a.standout[h.time] ?? 0);
          const isBreak = chosenHour === h.time.slice(0, 13);
          const newDay = i === 0 || h.time.slice(0, 10) !== a.hours[i - 1]!.time.slice(0, 10);
          const expanded = open === h.time;
          return (
            <li key={h.time} className={`hour st-${status} ${h.isPast ? 'past' : ''} ${isBreak ? 'is-break' : ''}`}>
              {newDay && <div className="day">{fmtDay(h.time, lang)}</div>}
              <button className="hour-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : h.time)}>
                <span className="hour-time">{fmtTime(h.time, lang)}</span>
                <span className="pills">
                  {isBreak && <span className="pill brk">☕ {t('breakBadge')}</span>}
                  {h.isPast && <span className="pill past">{t('past')}</span>}
                  <span className={`pill s-${status}`}>{t(status === 'nodata' ? 'status_nodata' : `status_${status}`)}</span>
                </span>
              </button>
              <Metrics h={h} t={t} />
              {expanded && <Why h={h} shiftWide={a.shiftWide} t={t} isBreak={isBreak} onPick={onPick} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function levelOf(h: HourAssessment, f: Factor) {
  return h.reasons.find((r) => r.factor === f)?.level ?? 0;
}

function Metrics({ h, t }: { h: HourAssessment; t: T }) {
  const p = h.point;
  const vis = p.visibilityM;
  const visPct = vis === null ? 0 : Math.max(4, Math.min(100, (Math.log10(Math.max(vis, 10)) - 1) / 3 * 100));
  const cell = (f: Factor, label: MsgKey, value: string | null, sub?: string) => (
    <div className={`metric lv-${value === null ? 'x' : levelOf(h, f)}`}>
      <span className="m-label">{t(label)}</span>
      <span className="m-value">{value ?? t('noData')}</span>
      {sub && <span className="m-sub">{sub}</span>}
    </div>
  );
  return (
    <>
      <div className="metrics">
        {cell('visibility', 'm_visibility', vis === null ? null : fmtVisibility(vis))}
        {cell('cold', 'm_cold', p.apparentC === null ? null : fmtTemp(p.apparentC))}
        {cell('wind', 'm_wind', p.gustKmh === null ? null : fmtWind(p.gustKmh))}
        {cell('air', 'm_air', p.pm25 === null ? null : String(Math.round(p.pm25)),
          p.pm25 === null ? undefined : `µg/m³${p.usAqi === null ? '' : ` · AQI ${Math.round(p.usAqi)}`}`)}
      </div>
      <div className="visbar" aria-hidden="true"><span style={{ width: `${visPct}%` }} /></div>
    </>
  );
}

function Why({ h, shiftWide, t, isBreak, onPick }: {
  h: HourAssessment; shiftWide: Factor[]; t: T; isBreak: boolean; onPick: (time: string) => void;
}) {
  const fmt = (f: Factor, v: number) =>
    f === 'visibility' ? fmtVisibility(v) : f === 'cold' ? fmtTemp(v) : f === 'wind' ? fmtWind(v) : String(Math.round(v));
  return (
    <div className="why">
      <ul>
        {h.reasons.length === 0 && <li>{t('reasonNone')}</li>}
        {h.reasons.map((r) => (
          <li key={r.factor} className={`r-${r.level}`}>
            {t(`reason_${r.factor}_${r.level}` as MsgKey, { v: fmt(r.factor, r.value) })}
            {shiftWide.includes(r.factor) && <span className="tag soft">{t('shiftWideTag')}</span>}
          </li>
        ))}
        {h.missing.length > 0 && (
          <li className="r-missing">{t('missingFactors', { list: h.missing.map((f) => t(`m_${f}` as MsgKey)).join(', ') })}</li>
        )}
      </ul>
      {!isBreak && !h.isPast && (
        <button className="btn ghost" onClick={() => onPick(h.time)}>{t('breakHere')}</button>
      )}
    </div>
  );
}

function SavedCard({ plan, lang, t, onRemove, onOpen }: {
  plan: SavedPlan; lang: Lang; t: T; onRemove: () => void; onOpen: () => void;
}) {
  const end = addMinutesLocal(plan.breakStart, plan.breakMinutes);
  const c = CITIES[plan.cityId];
  return (
    <section className="card saved" aria-labelledby="saved-h">
      <h2 id="saved-h">{t('savedTitle')}</h2>
      <button className="saved-main" onClick={onOpen}>
        <span className="break-time">{fmtTime(plan.breakStart, lang)} – {fmtTime(end, lang)} <span className="ist">IST</span></span>
        <span>{fmtDay(plan.breakStart, lang)} · {lang === 'hi' ? c.nameHi : c.name}</span>
      </button>
      {plan.scenario !== 'live' && <p className="tag-line"><span className="tag">{t('simulatedTag')}</span> {t('savedSimulated')}</p>}
      <p className="small">{t('savedMeta', { time: fmtInstantTime(plan.savedAt, lang) })}</p>
      <button className="btn ghost" onClick={onRemove}>{t('removeSaved')}</button>
    </section>
  );
}
