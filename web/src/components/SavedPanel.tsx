import { ArrowDown, ArrowUp, Bookmark, CircleSlash, FlaskConical, RefreshCw, Share2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CITIES } from '../../../core/cities';
import { addMinutesLocal } from '../../../core/time';
import type { ForecastChangeReport, HourChange, SavedPlan } from '../../../core/types';
import type { PlanState, T } from '../App';
import { fmtDay, fmtInstantTime, fmtPm, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import type { ReplanResult } from '../../../core/replan';
import { Replan, type ReplanChoice } from './Replan';

function changeText(c: HourChange, t: T, lang: Lang): string {
  const fmt = (v: number | null) => {
    if (v === null) return t('noData');
    return c.factor === 'visibility' ? fmtVisibility(v) : c.factor === 'cold' ? fmtTemp(v) : c.factor === 'wind' ? fmtWind(v) : fmtPm(v);
  };
  return t(`chg_${c.factor}_${c.direction}` as MsgKey, { time: fmtTime(c.time, lang), from: fmt(c.from), to: fmt(c.to) });
}

export function planSummaryText(plan: SavedPlan, t: T, lang: Lang): string {
  const c = CITIES[plan.cityId];
  const end = addMinutesLocal(`${plan.shift.date}T${String(plan.shift.startHour).padStart(2, '0')}:00`, plan.shift.durationHours * 60);
  const start = `${plan.shift.date}T${String(plan.shift.startHour).padStart(2, '0')}:00`;
  return t('shareText', {
    city: lang === 'hi' ? c.nameHi : c.name, day: fmtDay(start, lang),
    start: fmtTime(start, lang), end: fmtTime(end, lang),
    brk: fmtTime(plan.breakStart, lang), min: plan.breakMinutes,
  }) + (plan.scenario !== 'live' ? ` (${t('simulatedTag')})` : '');
}

export function SavedPanel(p: {
  lang: Lang; t: T; now: Date; state: PlanState; report: ForecastChangeReport | null; checking: boolean;
  replan: (Omit<ReplanResult, 'status'> & { status: ReplanResult['status'] | 'loading' }) | null; saving: boolean;
  onBreakTaken: (v: boolean | null) => void; onReplan: (c: ReplanChoice) => void; onReplanKeep: () => void;
  onRetryLoad: () => void; onCheck: (p: SavedPlan) => void; onSimulateUpdate: (p: SavedPlan) => void;
  onAccept: () => void; onDismiss: () => void; onDelete: () => void; onOpen: (p: SavedPlan) => void;
}) {
  const { t, lang, state } = p;

  if (state.status === 'loading') {
    return <div className="card saved" aria-busy="true"><h2 className="card-title">{t('savedTitle')}</h2><p className="muted">{t('loadingPlan')}</p></div>;
  }
  if (state.status === 'error') {
    return (
      <div className="card saved" role="alert">
        <h2 className="card-title">{t('savedTitle')}</h2>
        <p className="warn-text">{t('planLoadFailed')}</p>
        {state.copy && (
          <p className="small">{t('offlineCopy')}: {planSummaryText(state.copy, t, lang)}</p>
        )}
        <button className="btn btn-secondary" onClick={p.onRetryLoad}><RefreshCw size={16} aria-hidden /> {t('retry')}</button>
      </div>
    );
  }
  if (state.status === 'none') {
    return (
      <div className="card saved empty">
        <Bookmark size={28} aria-hidden />
        <h2 className="card-title">{t('savedTitle')}</h2>
        <p className="muted">{t('noPlanYet')}</p>
      </div>
    );
  }

  const plan = state.plan;
  const start = `${plan.shift.date}T${String(plan.shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, plan.shift.durationHours * 60);
  const c = CITIES[plan.cityId];
  const r = p.report;
  const snap = plan.snapshot;

  async function share() {
    const text = planSummaryText(plan, t, lang);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'ShiftSafe', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      /* user cancelled share */
    }
  }

  return (
    <div className="card saved">
      <div className="saved-head">
        <h2 className="card-title">{t('savedTitle')}</h2>
        {plan.scenario !== 'live' && <span className="tag">{t('simulatedTag')}</span>}
      </div>
      <button className="saved-main" onClick={() => p.onOpen(plan)} aria-label={t('openPlanLabel', { summary: planSummaryText(plan, t, lang) })}>
        <span className="eyebrow">{fmtDay(start, lang)} · {lang === 'hi' ? c.nameHi : c.name}</span>
        <span className="cand-time tnum">{fmtTime(start, lang)} – {fmtTime(end, lang)}</span>
        <span className="small">{t('breakAtLen', { time: fmtTime(plan.breakStart, lang), min: plan.breakMinutes })}</span>
      </button>

      <dl className="saved-meta">
        <div><dt>{t('savedAtLabel')}</dt><dd>{fmtInstantTime(plan.savedAt, lang)} IST</dd></div>
        {snap ? (
          <>
            <div><dt>{t('savedForecastLabel')}</dt><dd>{t(snap.source === 'simulated' ? 'srcKindSim' : 'srcKindReal')} · {fmtInstantTime(snap.fetchedAt, lang)} IST</dd></div>
            <div><dt>{t('statHigh')}</dt><dd className="tnum">{snap.highConcernHours}</dd></div>
          </>
        ) : (
          <div><dt>{t('savedForecastLabel')}</dt><dd>{t('legacyPlan')}</dd></div>
        )}
      </dl>

      {p.replan && p.replan.status === 'loading' && (
        <p className="small muted" aria-busy="true">{t('rp_loading')}</p>
      )}
      {p.replan && (p.replan.status === 'active' || p.replan.status === 'unavailable') && (
        <Replan r={p.replan as ReplanResult} plan={plan} t={t} lang={lang} checking={p.checking} saving={p.saving}
          onBreakTaken={p.onBreakTaken} onConfirm={p.onReplan} onKeep={p.onReplanKeep} onRetry={() => p.onCheck(plan)} />
      )}
      {p.replan && p.replan.status === 'finished' && <p className="small muted">{t('rp_finished')}</p>}

      {r && (
        <div className={`change-report st-${r.status}`} role="status">
          <h3 className="sub-title">{t(`rep_${r.status}` as MsgKey)}</h3>
          {r.status === 'not_comparable' && r.reason && <p className="small">{t(`repReason_${r.reason}` as MsgKey)}</p>}
          {(r.status === 'changed' || r.status === 'similar') && (
            <p className="small muted">
              {t('repTimes', {
                saved: r.savedFetchedAt ? fmtInstantTime(r.savedFetchedAt, lang) : '—',
                latest: fmtInstantTime(r.latestFetchedAt, lang),
              })}
            </p>
          )}
          {r.changes.length > 0 && (
            <ul className="changes">
              {r.changes.slice(0, 6).map((ch) => (
                <li key={`${ch.time}-${ch.factor}`} className={ch.direction}>
                  {ch.direction === 'worse' ? <ArrowDown size={16} aria-hidden /> : ch.direction === 'better' ? <ArrowUp size={16} aria-hidden /> : <CircleSlash size={16} aria-hidden />}
                  {changeText(ch, t, lang)}
                </li>
              ))}
              {r.changes.length > 6 && <li className="muted">{t('moreChanges', { n: r.changes.length - 6 })}</li>}
            </ul>
          )}
          {r.highConcernFrom !== null && r.highConcernFrom !== r.highConcernTo && (
            <p>{t('repHigh', { from: r.highConcernFrom, to: r.highConcernTo })}</p>
          )}
          {r.breakMove && (
            <p><strong>{r.breakMove.to
              ? t('repBreakMoved', { from: r.breakMove.from ? fmtTime(r.breakMove.from, lang) : '—', to: fmtTime(r.breakMove.to, lang) })
              : t('repBreakGone')}</strong></p>
          )}
          {r.status === 'changed' && (
            <div className="row-actions wrap">
              <button className="btn btn-primary" onClick={p.onAccept}>{t('acceptUpdate')}</button>
              <button className="btn btn-ghost" onClick={p.onDismiss}>{t('keepMyPlan')}</button>
            </div>
          )}
        </div>
      )}

      <div className="row-actions wrap">
        <button className="btn btn-secondary" onClick={() => p.onCheck(plan)} disabled={p.checking}>
          <RefreshCw size={16} aria-hidden className={p.checking ? 'spin' : ''} /> {p.checking ? t('checking') : t('checkUpdates')}
        </button>
        {(plan.scenario === 'fog') && snap && (
          <button className="btn btn-secondary" onClick={() => p.onSimulateUpdate(plan)} disabled={p.checking}>
            <FlaskConical size={16} aria-hidden /> {t('simulateUpdate')}
          </button>
        )}
        <button className="btn btn-ghost" onClick={share}><Share2 size={16} aria-hidden /> {t('share')}</button>
        <button className="btn btn-ghost danger" onClick={p.onDelete}><Trash2 size={16} aria-hidden /> {t('removeSaved')}</button>
      </div>
    </div>
  );
}
