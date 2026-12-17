import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { analyzeShift, isBreakValid } from '../../core/analysis';
import { compareWithSaved, snapshotFrom } from '../../core/forecastChanges';
import { optimizeShift, shiftAtOffset } from '../../core/optimizer';
import { addMinutesLocal, istDate, toIstLocal } from '../../core/time';
import type {
  CityId, FlexHours, ForecastChangeReport, ForecastResponse, SavedPlan, Scenario, ShiftSpec,
} from '../../core/types';
import { ApiError, deletePlan, getForecast, loadPlan, savePlan } from './api';
import { BottomNav, type Tab } from './components/BottomNav';
import { DemoPicker, DEMOS } from './components/DemoPicker';
import { Hero } from './components/Hero';
import { Optimizer } from './components/Optimizer';
import { PlanForm } from './components/PlanForm';
import { SavedPanel } from './components/SavedPanel';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { translate, type Lang, type MsgKey } from './i18n';
import { useMediaQuery, useNow, useOnline } from './lib/hooks';
import { forecastAgeMs, MAX_FORECAST_AGE_MS, recallForecast, recallPlan, rememberForecast, rememberPlan } from './lib/offline';

export type T = (key: MsgKey, params?: Record<string, string | number>) => string;

const CITY_IDS: CityId[] = ['ghaziabad', 'noida', 'delhi'];

export function dates(now: Date) {
  const today = istDate(now);
  return { today, tomorrow: addMinutesLocal(`${today}T00:00`, 24 * 60).slice(0, 10) };
}

const stored = <V extends string>(key: string, allowed: readonly V[], fallback: V): V => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  return allowed.includes(v as V) ? (v as V) : fallback;
};

export const sameShift = (a: ShiftSpec, b: ShiftSpec) =>
  a.date === b.date && a.startHour === b.startHour && a.durationHours === b.durationHours;

type Loaded = { key: string; data: ForecastResponse; fromOfflineCopy: boolean };
export type PlanState =
  | { status: 'loading' } | { status: 'none' } | { status: 'error'; copy: SavedPlan | null }
  | { status: 'loaded'; plan: SavedPlan };

export default function App() {
  const now = useNow();
  const online = useOnline();
  const desktop = useMediaQuery('(min-width: 1024px)');
  const [lang, setLang] = useState<Lang>(() => stored('shiftsafe.lang', ['en', 'hi'] as const, 'en'));
  const [city, setCity] = useState<CityId>(() => stored('shiftsafe.city', CITY_IDS, 'ghaziabad'));
  const [shift, setShift] = useState<ShiftSpec>(() => {
    const n = new Date();
    const { today, tomorrow } = dates(n);
    return { date: Number(toIstLocal(n).slice(11, 13)) < 4 ? today : tomorrow, startHour: 6, durationHours: 8 };
  });
  const [scenario, setScenario] = useState<Scenario>('live');
  const [breakMin, setBreakMin] = useState(30);
  const [flex, setFlex] = useState<FlexHours>(2);
  const [offset, setOffset] = useState(0);
  const [customBreak, setCustomBreak] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError['code'] | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<Tab>('shift');
  const [planState, setPlanState] = useState<PlanState>({ status: 'loading' });
  const [report, setReport] = useState<{ report: ForecastChangeReport; latest: ForecastResponse } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const reqId = useRef(0);
  const pendingOffset = useRef<number | null>(null);

  const t: T = useCallback((k, p) => translate(lang, k, p), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem('shiftsafe.lang', lang);
  }, [lang]);
  useEffect(() => localStorage.setItem('shiftsafe.city', city), [city]);

  // The request depends only on city, shift and scenario. Break length, flexibility and what-if
  // moves are recalculated locally from the returned hourly points: no request per change.
  const requestKey = `${city}|${shift.date}|${shift.startHour}|${shift.durationHours}|${scenario}`;
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    if (pendingOffset.current === null) setOffset(0);
    setCustomBreak(null);
    getForecast({ city, shift, scenario, breakMin: 30, flex: 0 })
      .then((d) => {
        if (id !== reqId.current) return;
        setLoaded({ key: requestKey, data: d, fromOfflineCopy: false });
        rememberForecast(requestKey, d);
      })
      .catch((e: unknown) => {
        if (id !== reqId.current) return;
        const copy = recallForecast(requestKey);
        if (copy) {
          setLoaded({ key: requestKey, data: copy, fromOfflineCopy: true });
        } else {
          setLoaded(null);
          setError(e instanceof ApiError ? e.code : 'network');
        }
      })
      .finally(() => {
        if (id !== reqId.current) return;
        setLoading(false);
        if (pendingOffset.current !== null) {
          setOffset(pendingOffset.current);
          pendingOffset.current = null;
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, reloadKey]);

  // Only use data that belongs to the CURRENT inputs, so a slow older request can never be saved.
  const current = loaded && loaded.key === requestKey ? loaded : null;
  const data = current?.data ?? null;
  const tooOld = !!data && data.data.source !== 'simulated' && forecastAgeMs(data, now) > MAX_FORECAST_AGE_MS;

  const derived = useMemo(() => {
    if (!data || tooOld) return null;
    const opt = optimizeShift(data.points, shift, { now, breakMinutes: breakMin, flexHours: flex });
    const clamped = Math.max(-flex, Math.min(flex, offset));
    const selected = shiftAtOffset(shift, clamped);
    const analysis = analyzeShift(data.points, selected, { now, breakMinutes: breakMin });
    const selectedCandidate = opt.candidates.find((c) => c.offsetHours === clamped) ?? opt.original;
    return { opt, selected, analysis, selectedCandidate, offset: clamped };
  }, [data, tooOld, shift, now, breakMin, flex, offset]);

  // A break the rider picked becomes invalid once its time passes or the shift moves away from it.
  const customValid = !!derived && !!customBreak && isBreakValid(customBreak, breakMin, derived.selected, now);
  const chosenBreak = customValid ? customBreak : derived?.analysis.suggestion.start ?? null;

  /* ---------------- saved plan ---------------- */

  const refreshPlan = useCallback(() => {
    setPlanState({ status: 'loading' });
    loadPlan()
      .then((plan) => {
        setPlanState(plan ? { status: 'loaded', plan } : { status: 'none' });
        rememberPlan(plan);
      })
      .catch(() => setPlanState({ status: 'error', copy: recallPlan() }));
  }, []);
  useEffect(refreshPlan, [refreshPlan]);

  const savedPlan = planState.status === 'loaded' ? planState.plan : null;
  // Matched against the complete plan: city, scenario, full shift, break time and length.
  // A v1 plan has no forecast snapshot, so it never counts as "already saved": re-saving upgrades it.
  const isCurrentSaved = !!savedPlan && savedPlan.version === 2 && !!derived && savedPlan.cityId === city && savedPlan.scenario === scenario &&
    sameShift(savedPlan.shift, derived.selected) && savedPlan.breakStart === chosenBreak && savedPlan.breakMinutes === breakMin;

  async function onSave() {
    if (!data || !derived || !chosenBreak || !current || current.key !== requestKey || loading) return;
    setSaving(true);
    try {
      const plan = await savePlan({
        version: 2, cityId: city, scenario, shift: derived.selected, originalShift: shift, flexHours: flex,
        breakStart: chosenBreak, breakMinutes: breakMin,
        snapshot: snapshotFrom(derived.analysis, { source: data.data.source, scenario, fetchedAt: data.data.fetchedAt }),
      });
      setPlanState({ status: 'loaded', plan });
      rememberPlan(plan);
      setReport(null);
      autoChecked.current = plan.savedAt;
      toast.success(t('toastSaved'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    try {
      await deletePlan();
      setPlanState({ status: 'none' });
      rememberPlan(null);
      setReport(null);
      toast(t('toastRemoved'));
    } catch {
      toast.error(t('deleteFailed'));
    }
  }

  /** Fetch the latest forecast for the saved plan and compare it with what was saved. */
  const checkPlan = useCallback(async (plan: SavedPlan, scenarioOverride?: Scenario) => {
    setChecking(true);
    try {
      const sc = scenarioOverride ?? plan.scenario;
      const latest = await getForecast({ city: plan.cityId, shift: plan.shift, scenario: sc, breakMin: plan.breakMinutes, flex: 0 });
      const r = compareWithSaved(plan, {
        source: latest.data.source, scenario: sc, fetchedAt: latest.data.fetchedAt, points: latest.points,
      }, new Date());
      setReport({ report: r, latest });
    } catch {
      toast.error(t('checkFailed'));
    } finally {
      setChecking(false);
    }
  }, [t]);

  // Check once automatically when a plan with a forecast snapshot is opened.
  const autoChecked = useRef<string | null>(null);
  useEffect(() => {
    if (savedPlan?.snapshot && autoChecked.current !== savedPlan.savedAt) {
      autoChecked.current = savedPlan.savedAt;
      void checkPlan(savedPlan);
    }
  }, [savedPlan, checkPlan]);

  /** The rider explicitly accepts the updated forecast; nothing is overwritten silently. */
  async function acceptUpdate() {
    if (!savedPlan || !report) return;
    const { latest } = report;
    const a = latest.analysis;
    const followedSuggestion = savedPlan.breakStart === savedPlan.snapshot?.suggestedBreakStart;
    const newBreak = followedSuggestion && a.suggestion.start ? a.suggestion.start : savedPlan.breakStart;
    try {
      const plan = await savePlan({
        version: 2, cityId: savedPlan.cityId, scenario: latest.scenario, shift: savedPlan.shift,
        originalShift: savedPlan.originalShift ?? savedPlan.shift, flexHours: savedPlan.flexHours ?? 0,
        breakStart: newBreak, breakMinutes: savedPlan.breakMinutes,
        snapshot: snapshotFrom(a, { source: latest.data.source, scenario: latest.scenario, fetchedAt: latest.data.fetchedAt }),
      });
      autoChecked.current = plan.savedAt;
      setPlanState({ status: 'loaded', plan });
      rememberPlan(plan);
      setReport(null);
      toast.success(t('toastUpdated'));
    } catch {
      toast.error(t('saveFailed'));
    }
  }

  function openPlan(plan: SavedPlan) {
    const orig = plan.originalShift ?? plan.shift;
    const toMs = (s: ShiftSpec) => Date.parse(`${s.date}T${String(s.startHour).padStart(2, '0')}:00Z`);
    pendingOffset.current = Math.round((toMs(plan.shift) - toMs(orig)) / 3_600_000);
    setCity(plan.cityId);
    setScenario(plan.scenario);
    setBreakMin(plan.breakMinutes);
    setFlex(plan.flexHours ?? 0);
    setShift(orig);
    setTab('shift');
    if (`${plan.cityId}|${orig.date}|${orig.startHour}|${orig.durationHours}|${plan.scenario}` === requestKey) {
      setOffset(pendingOffset.current);
      pendingOffset.current = null;
    }
  }

  function applyDemo(id: (typeof DEMOS)[number]['id']) {
    const d = DEMOS.find((x) => x.id === id)!;
    const { tomorrow } = dates(new Date());
    setCity('ghaziabad');
    setScenario(d.scenario);
    setShift({ date: tomorrow, startHour: d.startHour, durationHours: 8 });
    setBreakMin(30);
    setFlex(2);
    setTab('shift');
  }

  const common = { lang, t, now };
  const panelClass = (p: Tab) => `panel panel-${p}${!desktop && tab !== p ? ' is-hidden' : ''}`;

  return (
    <div className="app">
      <a className="skip" href="#main">{t('skip')}</a>
      <TopBar {...common} city={city} online={online} hasPlan={!!savedPlan}
        onLang={() => setLang(lang === 'en' ? 'hi' : 'en')}
        onCity={() => setTab('plan')} onSaved={() => setTab('saved')}
        demo={<DemoPicker t={t} active={scenario} onPick={applyDemo} onLive={() => setScenario('live')} />} />

      <main id="main" className="layout">
        <div className="col col-a">
          <section className={panelClass('shift')} aria-label={t('navShift')}>
            <Hero {...common} city={city} data={data} derived={derived} loading={loading} error={error}
              tooOld={tooOld} offline={!!current?.fromOfflineCopy || !online} chosenBreak={chosenBreak}
              customBreak={customValid ? customBreak : null} breakMin={breakMin} saving={saving} isSaved={isCurrentSaved}
              savedPlan={savedPlan} onSave={onSave} onRetry={() => setReloadKey((k) => k + 1)}
              onCompare={() => setTab('compare')} onEdit={() => setTab('plan')}
              onUseSuggested={() => derived && setOffset(derived.opt.recommended.offsetHours)} />
          </section>
          <section className={panelClass('plan')} aria-label={t('navPlan')}>
            <PlanForm {...common} city={city} setCity={setCity} shift={shift} setShift={setShift}
              breakMin={breakMin} setBreakMin={setBreakMin} flex={flex} setFlex={setFlex}
              onDone={() => setTab('shift')} desktop={desktop} />
          </section>
          <section className={panelClass('saved')} aria-label={t('navSaved')}>
            <SavedPanel {...common} state={planState} report={report?.report ?? null} checking={checking}
              onRetryLoad={refreshPlan} onCheck={(p) => checkPlan(p)}
              onSimulateUpdate={(p) => checkPlan(p, 'fog_update')} onAccept={acceptUpdate}
              onDismiss={() => setReport(null)} onDelete={onDelete} onOpen={openPlan} />
          </section>
        </div>
        <div className="col col-b">
          <section className={panelClass('compare')} aria-label={t('navCompare')}>
            {derived && data ? (
              <Optimizer {...common} opt={derived.opt} offset={derived.offset} setOffset={setOffset}
                flex={flex} setFlex={setFlex} simulated={data.data.source === 'simulated'}
                saving={saving} isSaved={isCurrentSaved} canSave={!!chosenBreak && !loading} onSave={onSave}
                onReset={() => { setOffset(0); setCustomBreak(null); }} />
            ) : (
              <div className="card muted">{loading ? t('loading') : t('compareUnavailable')}</div>
            )}
          </section>
          {derived && data && (
            <section className={`${panelClass('shift')} timeline-panel`} aria-label={t('timelineTitle')}>
              <Timeline {...common} points={data.points} analysis={derived.analysis} chosenBreak={chosenBreak}
                onPickBreak={(time) => setCustomBreak(time)} />
            </section>
          )}
        </div>
      </main>

      <footer className="footer">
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

      {!desktop && <BottomNav t={t} tab={tab} setTab={setTab} hasPlan={!!savedPlan} />}
      <Toaster position={desktop ? 'bottom-right' : 'top-center'} richColors closeButton />
    </div>
  );
}
