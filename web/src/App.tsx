import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { analyzeShift, isBreakValid } from '../../core/analysis';
import { compareWithSaved, snapshotFrom } from '../../core/forecastChanges';
import { optimizeShift } from '../../core/optimizer';
import { replanShift } from '../../core/replan';
import { addMinutesLocal, fromIstLocal, istDate, toIstLocal } from '../../core/time';
import type {
  CityId, FlexHours, ForecastChangeReport, ForecastResponse, SavedPlan, Scenario, ShiftSpec,
} from '../../core/types';
import { ApiError, deletePlan, getForecast, loadPlan, savePlan } from './api';
import { BottomNav, type Tab } from './components/BottomNav';
import { DemoPicker, DEMOS } from './components/DemoPicker';
import { Hero } from './components/Hero';
import { Optimizer } from './components/Optimizer';
import { PlanForm } from './components/PlanForm';
import { QuickSetup, type SetupMode } from './components/QuickSetup';
import type { ReplanChoice } from './components/Replan';
import { SavedPanel } from './components/SavedPanel';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { translate, type Lang, type MsgKey } from './i18n';
import { useMediaQuery, useNow, useOnline } from './lib/hooks';
import { forecastAgeMs, MAX_FORECAST_AGE_MS, recallForecast, recallPlan, rememberForecast, rememberPlan } from './lib/offline';
import {
  breakForAcceptedUpdate, checkBeforeSave, checkStillApplies, plansEquivalent, resolveSelection, sameShift as sameShiftFn, type PlanDraft,
} from './lib/planGuards';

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

export { sameShift } from './lib/planGuards';

const planKeyOf = (p: SavedPlan) => `${p.cityId}|${p.scenario}|${p.shift.date}|${p.shift.startHour}|${p.shift.durationHours}`;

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
  const [report, setReport] = useState<{ report: ForecastChangeReport; latest: ForecastResponse; savedAt: string } | null>(null);
  // Latest forecast for the saved plan (used by Replan). Keyed by the plan's shift, not its save time.
  const [planForecast, setPlanForecast] = useState<{ key: string; data: ForecastResponse | null } | null>(null);
  const [breakTaken, setBreakTaken] = useState<{ savedAt: string; value: boolean | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const reqId = useRef(0);
  const pendingOffset = useRef<number | null>(null);
  // Incremented whenever the saved plan is replaced or removed, so an older forecast check can
  // never be applied to a newer plan.
  const planSeq = useRef(0);
  const savedPlanRef = useRef<SavedPlan | null>(null);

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
    // An excluded start time (already started, beyond the forecast, less data, shift underway) is
    // never actionable: the selection falls back to the original shift.
    const sel = resolveSelection(opt, offset);
    const selected = sel.candidate.shift;
    const analysis = analyzeShift(data.points, selected, { now, breakMinutes: breakMin });
    return { opt, selected, analysis, selectedCandidate: sel.candidate, offset: sel.offset, dropped: sel.dropped };
  }, [data, tooOld, shift, now, breakMin, flex, offset]);

  // Revalidated whenever the clock advances (every 30 s, and on returning to the tab).
  useEffect(() => {
    if (derived?.dropped) {
      setOffset(0);
      toast(translate(lang, 'scheduleDropped'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derived?.dropped]);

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
  savedPlanRef.current = savedPlan;
  const draft: PlanDraft | null = derived ? {
    cityId: city, scenario, shift: derived.selected, originalShift: shift, flexHours: flex, breakStart: chosenBreak, breakMinutes: breakMin,
  } : null;
  // Matched against the complete plan. A v1 plan never counts as "already saved": re-saving upgrades it.
  const isCurrentSaved = plansEquivalent(savedPlan, draft);

  /** Replaces the saved plan and invalidates any forecast check still in flight. */
  function storePlan(plan: SavedPlan | null) {
    planSeq.current += 1;
    autoChecked.current = plan?.savedAt ?? null;
    setPlanState(plan ? { status: 'loaded', plan } : { status: 'none' });
    rememberPlan(plan);
    setReport(null);
  }

  async function onSave() {
    if (!data || !derived || !current) return;
    // Everything is re-checked with a fresh clock right before saving: the screen may be minutes old.
    const fresh = new Date();
    const opt = optimizeShift(data.points, shift, { now: fresh, breakMinutes: breakMin, flexHours: flex });
    const sel = resolveSelection(opt, derived.offset);
    const analysis = analyzeShift(data.points, sel.candidate.shift, { now: fresh, breakMinutes: breakMin });
    const pickedExpired = !!customBreak && !isBreakValid(customBreak, breakMin, sel.candidate.shift, fresh);
    const breakStart = customBreak && !pickedExpired ? customBreak : analysis.suggestion.start;
    const block = sel.dropped ? 'schedule_unavailable' : pickedExpired ? 'break_expired' : checkBeforeSave({
      hasForecast: !tooOld, requestIsCurrent: current.key === requestKey && !loading, candidate: sel.candidate,
      breakStart, breakMinutes: breakMin, shift: sel.candidate.shift, now: fresh,
    });
    if (block) {
      if (block === 'break_expired') setCustomBreak(null);
      if (block === 'schedule_unavailable') setOffset(0);
      toast.error(t(`block_${block}` as MsgKey));
      return;
    }
    setSaving(true);
    try {
      const plan = await savePlan({
        version: 2, cityId: city, scenario, shift: sel.candidate.shift, originalShift: shift, flexHours: flex,
        breakStart: breakStart!, breakMinutes: breakMin,
        snapshot: snapshotFrom(analysis, { source: data.data.source, scenario, fetchedAt: data.data.fetchedAt }),
      });
      storePlan(plan);
      setPlanForecast({ key: planKeyOf(plan), data });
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
      storePlan(null);
      setPlanForecast(null);
      toast(t('toastRemoved'));
    } catch {
      toast.error(t('deleteFailed'));
    }
  }

  /** Fetch the latest forecast for the saved plan and compare it with what was saved. */
  const checkPlan = useCallback(async (plan: SavedPlan, scenarioOverride?: Scenario) => {
    const started = { seq: planSeq.current, savedAt: plan.savedAt };
    const stillApplies = () => checkStillApplies(started, { seq: planSeq.current, savedAt: savedPlanRef.current?.savedAt ?? null });
    setChecking(true);
    try {
      const sc = scenarioOverride ?? plan.scenario;
      const latest = await getForecast({ city: plan.cityId, shift: plan.shift, scenario: sc, breakMin: plan.breakMinutes, flex: 0 });
      // The plan may have been re-saved or removed while this request was in flight.
      if (!stillApplies()) return;
      const r = compareWithSaved(plan, {
        source: latest.data.source, scenario: sc, fetchedAt: latest.data.fetchedAt, points: latest.points,
      }, new Date());
      setReport({ report: r, latest, savedAt: plan.savedAt });
      setPlanForecast({ key: planKeyOf(plan), data: latest });
    } catch {
      if (!stillApplies()) return;
      setPlanForecast((f) => (f && f.key === planKeyOf(plan) ? f : { key: planKeyOf(plan), data: null }));
      toast.error(t('checkFailed'));
    } finally {
      setChecking(false);
    }
  }, [t]);

  // Check once automatically when a saved plan is opened.
  const autoChecked = useRef<string | null>(null);
  useEffect(() => {
    if (savedPlan && autoChecked.current !== savedPlan.savedAt) {
      autoChecked.current = savedPlan.savedAt;
      void checkPlan(savedPlan);
    }
  }, [savedPlan, checkPlan]);

  /** The rider explicitly accepts the updated forecast; nothing is overwritten silently. */
  async function acceptUpdate() {
    if (!savedPlan || !report || report.savedAt !== savedPlan.savedAt) return;
    const { latest } = report;
    // Re-analysed with a fresh clock: the report may have been open for a while.
    const fresh = new Date();
    const a = analyzeShift(latest.points, savedPlan.shift, { now: fresh, breakMinutes: savedPlan.breakMinutes });
    const b = breakForAcceptedUpdate(savedPlan, a.suggestion, fresh);
    if (b.outcome === 'no_valid_break') {
      toast.error(t('acc_no_valid_break'));
      return;
    }
    try {
      const plan = await savePlan({
        version: 2, cityId: savedPlan.cityId, scenario: latest.scenario, shift: savedPlan.shift,
        originalShift: savedPlan.originalShift ?? savedPlan.shift, flexHours: savedPlan.flexHours ?? 0,
        breakStart: b.breakStart, breakMinutes: savedPlan.breakMinutes,
        snapshot: snapshotFrom(a, { source: latest.data.source, scenario: latest.scenario, fetchedAt: latest.data.fetchedAt }),
        ...(savedPlan.replan ? { replan: savedPlan.replan } : {}),
      });
      storePlan(plan);
      setPlanForecast({ key: planKeyOf(plan), data: latest });
      toast.success(t(b.outcome === 'already_passed' ? 'acc_already_passed' : 'toastUpdated'));
    } catch {
      toast.error(t('saveFailed'));
    }
  }

  /* ---------------- Replan: a saved shift that is underway ---------------- */

  const planFc = savedPlan && planForecast?.key === planKeyOf(savedPlan) ? planForecast : null;
  const replan = useMemo(() => {
    if (!savedPlan) return null;
    const taken = breakTaken?.savedAt === savedPlan.savedAt ? breakTaken.value : null;
    const fc = planFc?.data ?? null;
    const r = replanShift({
      shift: savedPlan.shift, originalShift: savedPlan.originalShift ?? savedPlan.shift, flexHours: savedPlan.flexHours ?? 0,
      breakStart: savedPlan.breakStart, breakMinutes: savedPlan.breakMinutes, breakTaken: taken,
      points: fc?.points ?? [], now,
      forecast: fc ? { source: fc.data.source, fetchedAt: fc.data.fetchedAt } : null,
    });
    // Until the first check finishes, "missing forecast" would be misleading: show nothing yet.
    if (r.status === 'unavailable' && !planFc) return { ...r, status: 'loading' as const };
    return r;
  }, [savedPlan, planFc, breakTaken, now]);

  async function confirmReplan(choice: ReplanChoice) {
    if (!savedPlan || !planFc?.data) return;
    const fc = planFc.data;
    const fresh = new Date();
    // Recalculate with a fresh clock and save only if the confirmed option is still on offer.
    const r = replanShift({
      shift: savedPlan.shift, originalShift: savedPlan.originalShift ?? savedPlan.shift, flexHours: savedPlan.flexHours ?? 0,
      breakStart: savedPlan.breakStart, breakMinutes: savedPlan.breakMinutes,
      breakTaken: breakTaken?.savedAt === savedPlan.savedAt ? breakTaken.value : null,
      points: fc.points, now: fresh, forecast: { source: fc.data.source, fetchedAt: fc.data.fetchedAt },
    });
    const stillValid = choice.kind === 'adjust_break'
      ? r.adjustBreak.available && r.adjustBreak.start === choice.start
      : r.reschedule.some((o) => o.eligible && o.pauseStart === choice.option.pauseStart && o.pauseHours === choice.option.pauseHours);
    if (r.status !== 'active' || !stillValid) {
      toast.error(t('rp_expiredOption'));
      return;
    }
    setSaving(true);
    try {
      const a = analyzeShift(fc.points, savedPlan.shift, { now: fresh, breakMinutes: savedPlan.breakMinutes });
      const plan = await savePlan({
        version: 2, cityId: savedPlan.cityId, scenario: savedPlan.scenario, shift: savedPlan.shift,
        originalShift: savedPlan.originalShift ?? savedPlan.shift, flexHours: savedPlan.flexHours ?? 0,
        breakStart: choice.kind === 'adjust_break' ? choice.start : savedPlan.breakStart, breakMinutes: savedPlan.breakMinutes,
        snapshot: snapshotFrom(a, { source: fc.data.source, scenario: fc.scenario, fetchedAt: fc.data.fetchedAt }),
        replan: choice.kind === 'adjust_break'
          ? { decidedAt: fresh.toISOString(), choice: 'adjust_break' }
          : { decidedAt: fresh.toISOString(), choice: 'reschedule', pauseStart: choice.option.pauseStart,
              pauseHours: choice.option.pauseHours, resumeAt: choice.option.resumeAt, newEnd: choice.option.newEnd },
      });
      storePlan(plan);
      setPlanForecast({ key: planKeyOf(plan), data: fc });
      toast.success(t('rp_saved'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  /* ---------------- quick setup (optional, always editable in Plan) ---------------- */

  const shiftStartMs = fromIstLocal(`${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`).getTime();
  const setupMode: SetupMode = flex === 0 && shiftStartMs > now.getTime() ? 'fixed'
    : shiftStartMs <= now.getTime() ? 'working' : 'flexible';

  function quickSetup(kind: SetupMode, startedAt?: string) {
    setOffset(0);
    setCustomBreak(null);
    if (kind === 'fixed') setFlex(0);
    if (kind === 'flexible') {
      setFlex(2);
      if (shiftStartMs <= Date.now()) setShift({ ...shift, date: dates(new Date()).tomorrow });
    }
    if (kind === 'working' && startedAt) {
      setShift({ date: startedAt.slice(0, 10), startHour: Number(startedAt.slice(11, 13)), durationHours: shift.durationHours });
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
    const n = new Date();
    const { tomorrow } = dates(n);
    setCity('ghaziabad');
    setScenario(d.scenario);
    if (id === 'active') {
      // Started two hours before the current hour, today (or yesterday just after midnight).
      const start = addMinutesLocal(`${toIstLocal(n).slice(0, 13)}:00`, -120);
      setShift({ date: start.slice(0, 10), startHour: Number(start.slice(11, 13)), durationHours: 8 });
    } else {
      setShift({ date: tomorrow, startHour: d.startHour, durationHours: 8 });
    }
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
            <QuickSetup {...common} mode={setupMode} shift={shift} onPick={quickSetup} />
            <Hero {...common} city={city} data={data} derived={derived} loading={loading} error={error}
              tooOld={tooOld} offline={!!current?.fromOfflineCopy || !online} chosenBreak={chosenBreak}
              customBreak={customValid ? customBreak : null} breakMin={breakMin} saving={saving} isSaved={isCurrentSaved}
              savedPlan={savedPlan} onSave={onSave}
              update={report && savedPlan && report.savedAt === savedPlan.savedAt && derived && savedPlan.cityId === city &&
                sameShiftFn(savedPlan.shift, derived.selected) ? report.report : null} onRetry={() => setReloadKey((k) => k + 1)}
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
              replan={replan} saving={saving}
              onBreakTaken={(v) => savedPlan && setBreakTaken({ savedAt: savedPlan.savedAt, value: v })}
              onReplan={confirmReplan} onReplanKeep={() => toast(t('rp_kept'))}
              onRetryLoad={refreshPlan} onCheck={(p) => checkPlan(p)}
              onSimulateUpdate={(p) => checkPlan(p, 'fog_update')} onAccept={acceptUpdate}
              onDismiss={() => setReport(null)} onDelete={onDelete} onOpen={openPlan} />
          </section>
        </div>
        <div className="col col-b">
          <section className={panelClass('compare')} aria-label={t('navCompare')}>
            {derived && data ? (
              <Optimizer {...common} opt={derived.opt} offset={derived.offset} setOffset={setOffset}
                flex={flex} setFlex={setFlex} simulated={data.data.source === 'simulated'} desktop={desktop}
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
