import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Bookmark, CircleSlash, Coffee, FlaskConical, MoreHorizontal, Pencil, RefreshCw, Share2, Trash2, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CITIES } from '../../../core/cities';
import type { ReplanResult } from '../../../core/replan';
import { addMinutesLocal } from '../../../core/time';
import type { ForecastChangeReport, HourChange, SavedPlan } from '../../../core/types';
import { Replan } from '../components/Replan';
import { fmtDay, fmtInstantTime, fmtPm, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { hrefFor } from '../lib/router';
import type { T } from '../lib/shared';
import type { Planner } from '../state/usePlanner';

export function changeText(c: HourChange, t: T, lang: Lang): string {
  const fmt = (v: number | null) => {
    if (v === null) return t('noData');
    return c.factor === 'visibility' ? fmtVisibility(v) : c.factor === 'cold' ? fmtTemp(v) : c.factor === 'wind' ? fmtWind(v) : fmtPm(v);
  };
  return t(`chg_${c.factor}_${c.direction}` as MsgKey, { time: fmtTime(c.time, lang), from: fmt(c.from), to: fmt(c.to) });
}

export function planSummaryText(plan: SavedPlan, t: T, lang: Lang): string {
  const c = CITIES[plan.cityId];
  const start = `${plan.shift.date}T${String(plan.shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, plan.shift.durationHours * 60);
  return t('shareText', {
    city: lang === 'hi' ? c.nameHi : c.name, day: fmtDay(start, lang),
    start: fmtTime(start, lang), end: fmtTime(end, lang),
    brk: fmtTime(plan.breakStart, lang), min: plan.breakMinutes,
  }) + (plan.scenario !== 'live' ? ` (${t('simulatedTag')})` : '');
}

/** The headline change: the first change that made conditions worse, else the first change. */
function headlineChange(r: ForecastChangeReport) {
  return r.changes.find((c) => c.direction === 'worse') ?? r.changes[0] ?? null;
}

function ReportDetails({ r, t, lang }: { r: ForecastChangeReport; t: T; lang: Lang }) {
  return (
    <>
      {r.status === 'not_comparable' && r.reason && <p className="small">{t(`repReason_${r.reason}` as MsgKey)}</p>}
      <p className="small muted">
        {t('repTimes', { saved: r.savedFetchedAt ? fmtInstantTime(r.savedFetchedAt, lang) : '—', latest: fmtInstantTime(r.latestFetchedAt, lang) })}
      </p>
      {r.changes.length > 0 && (
        <ul className="changes">
          {r.changes.slice(0, 8).map((ch) => (
            <li key={`${ch.time}-${ch.factor}`} className={ch.direction}>
              {ch.direction === 'worse' ? <ArrowDown size={16} aria-hidden /> : ch.direction === 'better' ? <ArrowUp size={16} aria-hidden /> : <CircleSlash size={16} aria-hidden />}
              {changeText(ch, t, lang)}
            </li>
          ))}
          {r.changes.length > 8 && <li className="muted">{t('moreChanges', { n: r.changes.length - 8 })}</li>}
        </ul>
      )}
      {r.highConcernFrom !== null && r.highConcernFrom !== r.highConcernTo && <p>{t('repHigh', { from: r.highConcernFrom, to: r.highConcernTo })}</p>}
      {r.breakMove && (
        <p><strong>{r.breakMove.to
          ? t('repBreakMoved', { from: r.breakMove.from ? fmtTime(r.breakMove.from, lang) : '—', to: fmtTime(r.breakMove.to, lang) })
          : t('repBreakGone')}</strong></p>
      )}
    </>
  );
}

export function Saved({ p }: { p: Planner }) {
  const { t, lang, planState: state } = p;
  const head = (
    <div className="page-head">
      <h1 className="page-title" tabIndex={-1}>{t('savedTitle')}</h1>
      <p className="page-sub">{t('savedSub')}</p>
    </div>
  );

  if (state.status === 'loading') {
    return <div className="screen">{head}<div className="ov-skeleton" aria-busy="true"><span className="sr-only">{t('loadingPlan')}</span><div className="sk sk-hero" /></div></div>;
  }
  if (state.status === 'error') {
    // A failure to load is never shown as "no plan".
    return (
      <div className="screen">{head}
        <section className="state-card" role="alert">
          <AlertTriangle size={22} aria-hidden />
          <h2 className="section-title">{t('planLoadFailed')}</h2>
          {state.copy && <p className="small">{t('offlineCopy')}: {planSummaryText(state.copy, t, lang)}</p>}
          <button className="btn btn-primary" onClick={p.refreshPlan}><RefreshCw size={16} aria-hidden /> {t('retry')}</button>
        </section>
      </div>
    );
  }
  if (state.status === 'none') {
    return (
      <div className="screen">{head}
        <section className="empty-state">
          <span className="empty-icon" aria-hidden><Bookmark size={26} /></span>
          <h2 className="section-title">{t('emptyTitle')}</h2>
          <p className="muted">{t('emptyBody')}</p>
          <a className="btn btn-primary" href={hrefFor('overview')}>{t('emptyCta')} <ArrowRight size={18} aria-hidden /></a>
        </section>
      </div>
    );
  }

  const plan = state.plan;
  const start = `${plan.shift.date}T${String(plan.shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, plan.shift.durationHours * 60);
  const c = CITIES[plan.cityId];
  const r = p.report;
  const snap = plan.snapshot;
  const replan = p.replan;
  const top = r ? headlineChange(r) : null;

  async function share() {
    const text = planSummaryText(plan, t, lang);
    try {
      if (navigator.share) { await navigator.share({ title: 'ShiftSafe', text }); return; }
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch { /* cancelled */ }
  }

  const statusText = p.checking ? t('checking') : r ? t(`rep_${r.status}` as MsgKey) : t('notChecked');

  return (
    <div className="screen saved-screen">
      {head}

      {r && r.status === 'changed' && (
        <Dialog.Root>
          <section className="update-banner" role="status" aria-labelledby="upd-title">
            <AlertTriangle size={20} aria-hidden />
            <div>
              <p className="update-title" id="upd-title">{t('updTitle')}</p>
              {top && <p className="update-body">{changeText(top, t, lang)}</p>}
            </div>
            <Dialog.Trigger asChild><button className="btn btn-primary btn-sm">{t('reviewChanges')}</button></Dialog.Trigger>
          </section>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-overlay" />
            <Dialog.Content className="dialog sheet">
              <div className="dialog-head">
                <Dialog.Title>{t('rep_changed')}</Dialog.Title>
                <Dialog.Close className="icon-btn" aria-label={t('close')}><X size={20} aria-hidden /></Dialog.Close>
              </div>
              <Dialog.Description className="sr-only">{t('updTitle')}</Dialog.Description>
              <ReportDetails r={r} t={t} lang={lang} />
              <div className="actions">
                <Dialog.Close asChild><button className="btn btn-primary" onClick={p.acceptUpdate}>{t('acceptUpdate')}</button></Dialog.Close>
                <Dialog.Close asChild><button className="btn btn-quiet" onClick={p.dismissReport}>{t('keepMyPlan')}</button></Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      <section className="plan-card" aria-labelledby="plan-time">
        <div className="plan-card-top">
          <p className="plan-eyebrow">{fmtDay(start, lang)} · {lang === 'hi' ? c.nameHi : c.name}
            {plan.scenario !== 'live' && <span className="tag">{t('simulatedTag')}</span>}
          </p>
          <Menu.Root>
            <Menu.Trigger asChild>
              <button className="icon-btn" aria-label={t('planActions')}><MoreHorizontal size={20} aria-hidden /></button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="menu" align="end" sideOffset={6}>
                <Menu.Item className="menu-item" onSelect={() => p.openPlan(plan, 'plan')}><Pencil size={16} aria-hidden /> {t('editPlan')}</Menu.Item>
                <Menu.Item className="menu-item" onSelect={share}><Share2 size={16} aria-hidden /> {t('share')}</Menu.Item>
                <Menu.Separator className="menu-sep" />
                <Menu.Item className="menu-item danger" onSelect={p.onDelete}><Trash2 size={16} aria-hidden /> {t('removeSaved')}</Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
        <button className="plan-time-btn" onClick={() => p.openPlan(plan)} aria-label={t('openPlanLabel', { summary: planSummaryText(plan, t, lang) })}>
          <span className="plan-time tnum" id="plan-time">{fmtTime(start, lang)} – {fmtTime(end, lang)}</span>
          <ArrowRight size={20} aria-hidden />
        </button>
        <p className="plan-break"><Coffee size={17} aria-hidden /> {t('breakAtLen', { time: fmtTime(plan.breakStart, lang), min: plan.breakMinutes })}</p>

        <div className="plan-status">
          <p className={`status-line ${r?.status === 'changed' ? 'is-changed' : ''}`} aria-live="polite">
            <span className="status-dot" aria-hidden />
            <span>{statusText}{p.checkedAt && !p.checking && <span className="muted"> · {t('checkedAt', { time: fmtInstantTime(p.checkedAt, lang) })}</span>}</span>
          </p>
          <div className="plan-status-actions">
            <button className="btn btn-quiet btn-sm" onClick={() => p.checkPlan(plan)} disabled={p.checking}>
              <RefreshCw size={15} aria-hidden className={p.checking ? 'spin' : ''} /> {t('checkUpdates')}
            </button>
            {plan.scenario === 'fog' && snap && (
              <button className="btn btn-quiet btn-sm" onClick={() => p.checkPlan(plan, 'fog_update')} disabled={p.checking}>
                <FlaskConical size={15} aria-hidden /> {t('simulateUpdate')}
              </button>
            )}
          </div>
        </div>
        {r && r.status !== 'changed' && r.status !== 'no_newer' && r.status !== 'similar' && (
          <div className="report-inline"><ReportDetails r={r} t={t} lang={lang} /></div>
        )}
      </section>

      {replan && replan.status === 'loading' && <p className="small muted" aria-busy="true">{t('rp_loading')}</p>}
      {replan && (replan.status === 'active' || replan.status === 'unavailable') && (
        <Replan r={replan as ReplanResult} plan={plan} t={t} lang={lang} checking={p.checking} saving={p.saving}
          onBreakTaken={p.setBreakTaken} onConfirm={p.confirmReplan} onKeep={() => toast(t('rp_kept'))} onRetry={() => p.checkPlan(plan)} />
      )}
      {replan && replan.status === 'finished' && <p className="small muted">{t('rp_finished')}</p>}

      <details className="disclosure">
        <summary>{t('planDetails')}</summary>
        <dl className="kv">
          <div><dt>{t('savedAtLabel')}</dt><dd>{fmtInstantTime(plan.savedAt, lang)} IST</dd></div>
          {snap ? (
            <>
              <div><dt>{t('savedForecastLabel')}</dt><dd>{t(snap.source === 'simulated' ? 'srcKindSim' : 'srcKindReal')} · {fmtInstantTime(snap.fetchedAt, lang)} IST</dd></div>
              <div><dt>{t('statHigh')}</dt><dd className="tnum">{snap.highConcernHours}</dd></div>
            </>
          ) : <div><dt>{t('savedForecastLabel')}</dt><dd>{t('legacyPlan')}</dd></div>}
        </dl>
        <p className="small muted">{t('privacy')}</p>
      </details>
    </div>
  );
}
