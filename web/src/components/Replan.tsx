import { CheckCircle2, ChevronRight, Coffee, PauseCircle, RefreshCw, Route as RouteIcon } from 'lucide-react';
import { useState } from 'react';
import type { RescheduleOption, ReplanResult } from '../../../core/replan';
import type { SavedPlan } from '../../../core/types';
import { fmtTime } from '../format';
import type { Lang, MsgKey } from '../i18n';
import type { T } from '../lib/shared';

export type ReplanChoice =
  | { kind: 'adjust_break'; start: string }
  | { kind: 'reschedule'; option: RescheduleOption };

type Option = { id: 'keep' | 'break' | 'pause'; title: string; body: string; choice: ReplanChoice | null };

function duration(min: number, t: T): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? (m ? t('rp_hm', { h, m }) : t('hoursShort', { n: h })) : t('rp_m', { m });
}

/**
 * ShiftSafe Replan for a saved shift that is underway: one recommended next step, the other
 * available options one tap away, and nothing saved until the rider confirms. Completed hours are
 * shown as done and never move.
 */
export function Replan({ r, plan, t, lang, checking, saving, onBreakTaken, onConfirm, onKeep, onRetry }: {
  r: ReplanResult; plan: SavedPlan; t: T; lang: Lang; checking: boolean; saving: boolean;
  onBreakTaken: (v: boolean | null) => void; onConfirm: (c: ReplanChoice) => void; onKeep: () => void; onRetry: () => void;
}) {
  const [pending, setPending] = useState<Option | null>(null);
  const total = r.elapsedMinutes + r.remainingMinutes;
  const pct = total > 0 ? Math.round((r.elapsedMinutes / total) * 100) : 0;
  const rec = r.reschedule.find((o) => o.pauseHours === r.recommendedPauseHours) ?? null;
  const base = r.rescheduleBaseline;
  const decided = plan.replan;
  const progressText = t('rp_progress', { done: duration(r.elapsedMinutes, t), left: duration(r.remainingMinutes, t), end: fmtTime(r.shiftEnd, lang) });

  const breakLine = (() => {
    const time = fmtTime(plan.breakStart, lang);
    switch (r.breakState) {
      case 'upcoming': return t('rp_break_upcoming', { time });
      case 'in_progress': return t('rp_break_in_progress', { time });
      case 'taken': return r.breakAssumed ? t('rp_break_taken_assumed', { time }) : t('rp_break_taken');
      case 'missed': return t('rp_break_missed');
      default: return t('rp_break_none');
    }
  })();

  // Only options that are actually available; the reasons for the others stay one tap away.
  const options: Option[] = [];
  if (rec && base) {
    options.push({
      id: 'pause', title: t('rp_opt3'), choice: { kind: 'reschedule', option: rec },
      body: t('rp_opt3Body', { pause: fmtTime(rec.pauseStart, lang), resume: fmtTime(rec.resumeAt, lang), end: fmtTime(rec.newEnd, lang), n: rec.highConcernHours, from: base.highConcernHours }),
    });
  }
  if (r.adjustBreak.available && r.adjustBreak.start) {
    options.push({
      id: 'break', title: t('rp_opt2'), choice: { kind: 'adjust_break', start: r.adjustBreak.start },
      body: r.breakState === 'upcoming'
        ? t('rp_opt2Body', { time: fmtTime(r.adjustBreak.start, lang), from: fmtTime(plan.breakStart, lang) })
        : t('rp_opt2BodyNew', { time: fmtTime(r.adjustBreak.start, lang), min: plan.breakMinutes }),
    });
  }
  options.push({ id: 'keep', title: t('rp_opt1'), body: t('rp_opt1Body', { end: fmtTime(r.shiftEnd, lang) }), choice: null });
  const [first, ...others] = options;
  const notOffered = [
    !(r.adjustBreak.available && r.adjustBreak.start) ? t(`rp_opt2_${r.adjustBreak.reason ?? 'no_suitable_hour'}` as MsgKey) : null,
    !(rec && base) ? (r.fixedShift ? t('rp_opt3Fixed')
      : r.reschedule.some((o) => o.eligible) ? t('rp_opt3NoGain', { latest: fmtTime(r.latestFinish, lang) })
      : t('rp_opt3None', { latest: fmtTime(r.latestFinish, lang) })) : null,
  ].filter((x): x is string => !!x);

  const choose = (o: Option) => {
    if (!o.choice) { setPending(null); onKeep(); return; }
    setPending(o);
  };

  const optionButton = (o: Option, primary = false) => (
    <button key={o.id} className={`rp-option ${primary ? 'is-primary' : ''}`} aria-pressed={pending?.id === o.id} onClick={() => choose(o)}>
      <span className="rp-option-icon" aria-hidden>
        {o.id === 'pause' ? <PauseCircle size={20} /> : o.id === 'break' ? <Coffee size={20} /> : <RouteIcon size={20} />}
      </span>
      <span className="rp-option-text">
        <span className="rp-option-title">{o.title}</span>
        <span className="rp-option-body">{o.body}</span>
      </span>
      <ChevronRight size={18} aria-hidden className="rp-option-go" />
    </button>
  );
  const notList = notOffered.length > 0 && <ul className="rp-not">{notOffered.map((x) => <li key={x}>{x}</li>)}</ul>;

  return (
    <section className="replan panel" aria-labelledby="replan-title">
      <h2 className="section-title" id="replan-title">{t('rp_title')}</h2>
      <p className="rp-progress-text tnum">{progressText}</p>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={progressText}>
        <span style={{ width: `${pct}%` }} />
      </div>

      {r.status === 'unavailable' && r.unavailableReason ? (
        <div role="alert" className="rp-alert">
          <p className="warn-text">{t(`rp_unavail_${r.unavailableReason}` as MsgKey)}</p>
          <button className="btn btn-quiet" onClick={onRetry} disabled={checking}>
            <RefreshCw size={16} aria-hidden className={checking ? 'spin' : ''} /> {checking ? t('rp_loading') : t('retry')}
          </button>
        </div>
      ) : (
        <>
          {r.staleForecast && <p className="small warn-text">{t('rp_stale')}</p>}
          {r.remaining && r.reliable && (
            <p className="rp-remaining">
              {t('rp_remaining', { n: r.remaining.highConcernHours, lv: r.remaining.lowVisibilityHours })}{' '}
              {r.remaining.nextHighConcern ? t('rp_nextHigh', { time: fmtTime(r.remaining.nextHighConcern, lang) }) : t('rp_noHigh')}
            </p>
          )}
          {!r.reliable && <p className="small warn-text">{t('rp_unreliable')}</p>}

          <div className="rp-break">
            <Coffee size={16} aria-hidden />
            <p>{breakLine}</p>
            {r.breakState === 'upcoming' && (
              <button className="btn btn-quiet btn-sm" onClick={() => onBreakTaken(true)}>{t('rp_takenBtn')}</button>
            )}
            {r.breakState === 'taken' && r.breakAssumed && (
              <button className="btn btn-quiet btn-sm" onClick={() => onBreakTaken(false)}>{t('rp_missedBtn')}</button>
            )}
          </div>

          {decided ? (
            <p className="rp-recorded"><CheckCircle2 size={18} aria-hidden />
              <span>{decided.choice === 'reschedule' && decided.pauseStart && decided.resumeAt && decided.newEnd
                ? t('rp_recorded', { pause: fmtTime(decided.pauseStart, lang), resume: fmtTime(decided.resumeAt, lang), end: fmtTime(decided.newEnd, lang) })
                : t('rp_recordedBreak')}</span>
            </p>
          ) : r.endingSoon ? (
            <p className="small">{t('rp_endingSoon')}</p>
          ) : r.reliable && first && (
            <>
              <p className="rp-next-label">{t('rp_next')}</p>
              {optionButton(first, true)}
              {others.length > 0 ? (
                <details className="disclosure rp-others">
                  <summary>{t('rp_others', { n: others.length })}<ChevronRight size={18} aria-hidden /></summary>
                  <div className="rp-list">{others.map((o) => optionButton(o))}</div>
                  {notList}
                </details>
              ) : notList}
              {pending && pending.choice && (
                <div className="rp-confirm" role="alertdialog" aria-labelledby="rp-confirm-q" aria-describedby="rp-confirm-d">
                  <p id="rp-confirm-q" className="rp-confirm-q">{t('rp_confirmQ')}</p>
                  <p id="rp-confirm-d" className="small">{pending.choice.kind === 'reschedule'
                    ? t('rp_confirmFinish', { from: fmtTime(r.shiftEnd, lang), to: fmtTime(pending.choice.option.newEnd, lang) })
                    : t('rp_confirmBreak', { time: fmtTime(pending.choice.start, lang), end: fmtTime(r.shiftEnd, lang) })}</p>
                  <div className="actions">
                    <button className="btn btn-primary" disabled={saving} onClick={() => { onConfirm(pending.choice!); setPending(null); }}>{t('rp_confirm')}</button>
                    <button className="btn btn-quiet" onClick={() => setPending(null)}>{t('rp_cancel')}</button>
                  </div>
                </div>
              )}
            </>
          )}
          <p className="small muted rp-assume">{t('rp_assume')}</p>
        </>
      )}
    </section>
  );
}
