import { Clock3, PauseCircle, RefreshCw, Coffee, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import type { RescheduleOption, ReplanResult } from '../../../core/replan';
import type { SavedPlan } from '../../../core/types';
import type { T } from '../App';
import { fmtTime } from '../format';
import type { Lang, MsgKey } from '../i18n';

export type ReplanChoice =
  | { kind: 'adjust_break'; start: string }
  | { kind: 'reschedule'; option: RescheduleOption };

function duration(min: number, t: T): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? t('rp_hm', { h, m }) : t('rp_m', { m });
}

/**
 * ShiftSafe Replan for a saved shift that is underway. It only proposes; nothing changes until the
 * rider confirms. Completed hours are shown as done and never move.
 */
export function Replan({ r, plan, t, lang, checking, saving, onBreakTaken, onConfirm, onKeep, onRetry }: {
  r: ReplanResult; plan: SavedPlan; t: T; lang: Lang; checking: boolean; saving: boolean;
  onBreakTaken: (v: boolean | null) => void; onConfirm: (c: ReplanChoice) => void; onKeep: () => void; onRetry: () => void;
}) {
  const [pending, setPending] = useState<ReplanChoice | null>(null);
  const total = r.elapsedMinutes + r.remainingMinutes;
  const pct = total > 0 ? Math.round((r.elapsedMinutes / total) * 100) : 0;
  const rec = r.reschedule.find((o) => o.pauseHours === r.recommendedPauseHours) ?? null;
  const base = r.rescheduleBaseline;
  const decided = plan.replan;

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

  return (
    <section className="replan" aria-labelledby="replan-title">
      <div className="replan-head">
        <Clock3 size={20} aria-hidden />
        <div>
          <h3 className="sub-title" id="replan-title">{t('rp_title')}</h3>
          <p className="small muted">{t('rp_sub')}</p>
        </div>
      </div>

      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        aria-valuetext={t('rp_progress', { done: duration(r.elapsedMinutes, t), left: duration(r.remainingMinutes, t), end: fmtTime(r.shiftEnd, lang) })}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="small tnum">{t('rp_progress', { done: duration(r.elapsedMinutes, t), left: duration(r.remainingMinutes, t), end: fmtTime(r.shiftEnd, lang) })}</p>

      {r.status === 'unavailable' && r.unavailableReason ? (
        <div role="alert">
          <p className="warn-text">{t(`rp_unavail_${r.unavailableReason}` as MsgKey)}</p>
          <button className="btn btn-secondary" onClick={onRetry} disabled={checking}>
            <RefreshCw size={16} aria-hidden className={checking ? 'spin' : ''} /> {checking ? t('rp_loading') : t('retry')}
          </button>
        </div>
      ) : (
        <>
          {r.staleForecast && <p className="small warn-text">{t('rp_stale')}</p>}
          {r.remaining && r.reliable && (
            <p className="small">
              {t('rp_remaining', { n: r.remaining.highConcernHours, lv: r.remaining.lowVisibilityHours })}{' '}
              {r.remaining.nextHighConcern ? t('rp_nextHigh', { time: fmtTime(r.remaining.nextHighConcern, lang) }) : t('rp_noHigh')}
            </p>
          )}
          {!r.reliable && <p className="small warn-text">{t('rp_unreliable')}</p>}

          <div className="replan-break">
            <p className="small"><Coffee size={15} aria-hidden /> {breakLine}</p>
            {(r.breakState === 'upcoming' || r.breakState === 'missed' || (r.breakState === 'taken' && r.breakAssumed)) && (
              <div className="row-actions wrap">
                {r.breakState !== 'missed' && r.breakState !== 'taken' && (
                  <button className="btn btn-ghost small-btn" onClick={() => onBreakTaken(true)}>{t('rp_takenBtn')}</button>
                )}
                {r.breakState === 'taken' && r.breakAssumed && (
                  <button className="btn btn-ghost small-btn" onClick={() => onBreakTaken(false)}>{t('rp_missedBtn')}</button>
                )}
              </div>
            )}
          </div>

          {decided ? (
            <p className="replan-recorded"><CheckCircle2 size={16} aria-hidden />{' '}
              {decided.choice === 'reschedule' && decided.pauseStart && decided.resumeAt && decided.newEnd
                ? t('rp_recorded', { pause: fmtTime(decided.pauseStart, lang), resume: fmtTime(decided.resumeAt, lang), end: fmtTime(decided.newEnd, lang) })
                : t('rp_recordedBreak')}
            </p>
          ) : r.endingSoon ? (
            <p className="small">{t('rp_endingSoon')}</p>
          ) : r.reliable && (
            <>
              <h4 className="replan-options-title">{t('rp_options')}</h4>
              <ol className="replan-options">
                <li>
                  <button className="replan-opt" onClick={() => { setPending(null); onKeep(); }}>
                    <span className="opt-name">1. {t('rp_opt1')}</span>
                    <span className="small muted">{t('rp_opt1Body', { end: fmtTime(r.shiftEnd, lang) })}</span>
                  </button>
                </li>
                <li>
                  {r.adjustBreak.available && r.adjustBreak.start ? (
                    <button className="replan-opt" aria-pressed={pending?.kind === 'adjust_break'}
                      onClick={() => setPending({ kind: 'adjust_break', start: r.adjustBreak.start! })}>
                      <span className="opt-name">2. {t('rp_opt2')}</span>
                      <span className="small muted">{r.breakState === 'upcoming'
                        ? t('rp_opt2Body', { time: fmtTime(r.adjustBreak.start, lang), from: fmtTime(plan.breakStart, lang) })
                        : t('rp_opt2BodyNew', { time: fmtTime(r.adjustBreak.start, lang), min: plan.breakMinutes })}</span>
                    </button>
                  ) : (
                    <div className="replan-opt is-off">
                      <span className="opt-name">2. {t('rp_opt2')}</span>
                      <span className="small muted">{t(`rp_opt2_${r.adjustBreak.reason ?? 'no_suitable_hour'}` as MsgKey)}</span>
                    </div>
                  )}
                </li>
                <li>
                  {rec && base ? (
                    <button className="replan-opt" aria-pressed={pending?.kind === 'reschedule'}
                      onClick={() => setPending({ kind: 'reschedule', option: rec })}>
                      <span className="opt-name"><PauseCircle size={15} aria-hidden /> 3. {t('rp_opt3')}</span>
                      <span className="small muted">{t('rp_opt3Body', {
                        pause: fmtTime(rec.pauseStart, lang), resume: fmtTime(rec.resumeAt, lang), end: fmtTime(rec.newEnd, lang),
                        n: rec.highConcernHours, from: base.highConcernHours,
                      })}</span>
                    </button>
                  ) : (
                    <div className="replan-opt is-off">
                      <span className="opt-name">3. {t('rp_opt3')}</span>
                      <span className="small muted">{r.fixedShift ? t('rp_opt3Fixed')
                        : r.reschedule.some((o) => o.eligible) ? t('rp_opt3NoGain', { latest: fmtTime(r.latestFinish, lang) })
                        : t('rp_opt3None', { latest: fmtTime(r.latestFinish, lang) })}</span>
                    </div>
                  )}
                </li>
              </ol>
              {pending && (
                <div className="replan-confirm" role="alertdialog" aria-labelledby="rp-confirm-q">
                  <p id="rp-confirm-q"><strong>{t('rp_confirmQ')}</strong></p>
                  <div className="row-actions wrap">
                    <button className="btn btn-primary" disabled={saving} onClick={() => { onConfirm(pending); setPending(null); }}>{t('rp_confirm')}</button>
                    <button className="btn btn-ghost" onClick={() => setPending(null)}>{t('rp_cancel')}</button>
                  </div>
                </div>
              )}
            </>
          )}
          <p className="small muted replan-assume">{t('rp_assume')}</p>
        </>
      )}
    </section>
  );
}
