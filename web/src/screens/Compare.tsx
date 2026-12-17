import { ArrowDown, ArrowUp, Check, ChevronRight, Info } from 'lucide-react';
import { diffCandidates } from '../../../core/comparison';
import { MIN_SCORE_IMPROVEMENT } from '../../../core/optimizer';
import { shiftSlots } from '../../../core/analysis';
import { addMinutesLocal } from '../../../core/time';
import type { CandidateResult, Difference, FlexHours, OptimizerResult } from '../../../core/types';
import { offsetText, ShiftWindow } from '../components/ShiftWindow';
import { fmtHour, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { hrefFor } from '../lib/router';
import type { T } from '../lib/shared';
import type { Planner } from '../state/usePlanner';

function fmtDiff(d: Difference, lang: Lang, t: T): string {
  const v = (x: number | string | null) => {
    if (x === null) return t('noData');
    switch (d.metric) {
      case 'minVisibilityM': return fmtVisibility(x as number);
      case 'minApparentC': return fmtTemp(x as number);
      case 'maxGustKmh': return fmtWind(x as number);
      case 'meanPm25': return `${x} µg/m³`;
      case 'breakStart': return fmtTime(x as string, lang);
      default: return String(x);
    }
  };
  return t(`diff_${d.metric}` as MsgKey, { from: v(d.from), to: v(d.to) });
}

export function explanationText(opt: OptimizerResult, t: T, durationHours: number): string {
  const e = opt.explanation;
  switch (e.code) {
    case 'shift_later':
    case 'shift_earlier':
      return t(e.code === 'shift_later' ? 'expLater' : 'expEarlier', { h: e.hours, dur: durationHours, n: e.avoidedHigh, lv: e.avoidedLowVis });
    default:
      return t(`exp_${e.code}` as MsgKey, { dur: durationHours });
  }
}

/** The most important improvement, stated first. Never a percentage or an accident claim. */
export function leadText(original: CandidateResult, shown: CandidateResult, t: T): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  const dHigh = original.highConcernHours - shown.highConcernHours;
  const dLow = original.lowVisibilityHours - shown.lowVisibilityHours;
  const dScore = Math.round((original.conditionScore - shown.conditionScore) * 10) / 10;
  if (dHigh > 0) return { text: t('sumLeadHigh', { n: dHigh }), tone: 'good' };
  if (dHigh < 0) return { text: t('sumLeadWorse'), tone: 'bad' };
  if (dLow > 0) return { text: t('sumLeadLowVis', { n: dLow }), tone: 'good' };
  if (dLow < 0 || dScore <= -MIN_SCORE_IMPROVEMENT) return { text: t('sumLeadWorse'), tone: 'bad' };
  if (dScore >= MIN_SCORE_IMPROVEMENT) return { text: t('sumLeadScore', { from: original.conditionScore, to: shown.conditionScore }), tone: 'good' };
  return { text: t('sumLeadNoDiff'), tone: 'neutral' };
}

function Delta({ from, to, t }: { from: number | string; to: number | string; t: T }) {
  if (from === to) return <>{to}</>;
  return <>{from} <span aria-hidden>→</span><span className="sr-only"> {t('sumTo')} </span> <b>{to}</b></>;
}

export function Compare({ p }: { p: Planner }) {
  const { t, lang, derived, data, now } = p;

  const head = (
    <div className="page-head">
      <h1 className="page-title" tabIndex={-1}>{t('compareTitle')}</h1>
      <p className="page-sub">{t('compareSub')}</p>
    </div>
  );

  if (!derived || !data) {
    return (
      <div className="screen">
        {head}
        <section className="state-card">
          <p className="muted">{p.loading ? t('loading') : t('compareUnavailable')}</p>
          {!p.loading && <a className="btn btn-quiet" href={hrefFor('overview')}>{t('navOverview')}</a>}
        </section>
      </div>
    );
  }

  const opt = derived.opt;
  const offset = derived.offset;
  const o = opt.original;
  const rec = opt.recommended;
  const selected = opt.candidates.find((c) => c.offsetHours === offset) ?? o;
  const recMoves = rec.offsetHours !== 0;
  // What the numbers describe: the rider's own pick, else the suggestion.
  const shown = offset === 0 ? rec : selected;
  const shownIsRec = shown.offsetHours === rec.offsetHours && recMoves;
  const shownTitle = offset === 0 ? (recMoves ? t('suggested') : t('suggestedSame')) : shownIsRec ? t('suggested') : t('yourChoice');
  const diffs = offset === 0 ? opt.differences : diffCandidates(o, selected);
  const dur = o.shift.durationHours;
  const lead = shown.offsetHours === 0 ? null : leadText(o, shown, t);
  const missing = shiftSlots(shown.shift).filter((h) => (shown.cellLevels[h] ?? 'na') === 'na').length;
  const unavailable = opt.candidates.filter((c) => !c.isOriginal && !c.eligible);
  const canSave = !!p.chosenBreak && !p.loading && (selected.isOriginal || selected.eligible);
  const brkEnd = (c: CandidateResult) => c.breakSuggestion.start ? fmtTime(c.breakSuggestion.start, lang) : '—';
  const simulated = data.data.source === 'simulated';

  const saveBtn = (
    <button className={`btn btn-primary btn-lg ${p.isCurrentSaved ? 'is-done' : ''}`} onClick={p.onSave}
      disabled={p.saving || p.isCurrentSaved || !canSave}>
      {p.isCurrentSaved ? <><Check size={18} aria-hidden /> {t('savedOk')}</> : p.saving ? t('saving') : t('savePlan')}
    </button>
  );

  return (
    <div className="screen compare">
      <div className="page-head with-tag">
        <div>
          <h1 className="page-title" tabIndex={-1}>{t('compareTitle')}</h1>
          <p className="page-sub">{t('compareSub')}</p>
        </div>
        {simulated && <span className="tag">{t('simulatedTag')}</span>}
      </div>

      <section className="cmp-lead-block" aria-live="polite">
        {lead ? (
          <>
            <p className={`cmp-lead tone-${lead.tone}`}>{lead.text}</p>
            <p className="cmp-lead-sub">{lead.tone === 'good' ? t('cmpSameDuration') : offsetText(shown.offsetHours, t, shown, lang)}</p>
          </>
        ) : (
          <>
            <p className="cmp-lead tone-neutral">{t(opt.explanation.code === 'fixed_shift' ? 'cmpFixedTitle' : opt.explanation.code === 'shift_underway' ? 'cmpUnderwayTitle' : 'cmpKeepTitle')}</p>
            <p className="cmp-lead-sub">{explanationText(opt, t, dur)}</p>
          </>
        )}
      </section>

      <section className="panel sw-panel" aria-labelledby="sw-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="sw-title">{t('swTitle')}</h2>
            <p className="section-sub">{t('swSub')}</p>
          </div>
          <div className="flex-pick" role="group" aria-label={t('flexTitle')}>
            {([0, 1, 2, 3] as FlexHours[]).map((f) => (
              <button key={f} type="button" aria-pressed={p.flex === f} onClick={() => p.setFlex(f)}>
                {f === 0 ? t('flexFixed') : t('flexPlusMinus', { n: f })}
              </button>
            ))}
          </div>
        </div>

        <ShiftWindow opt={opt} offset={offset} setOffset={p.setOffset} breakStart={selected.breakSuggestion.start}
          breakMinutes={p.breakMin} now={now} t={t} lang={lang} />

        <div className="sw-rows">
          <div className="sw-row">
            <i className="sw-key orig" aria-hidden />
            <span className="sw-row-label">{t('original')}</span>
            <span className="sw-row-time tnum">{fmtTime(o.start, lang)} – {fmtTime(o.end, lang)}</span>
          </div>
          {recMoves && (
            <div className="sw-row">
              <i className="sw-key rec" aria-hidden />
              <span className="sw-row-label">{t('suggested')}</span>
              <span className="sw-row-time tnum">{fmtTime(rec.start, lang)} – {fmtTime(rec.end, lang)}</span>
            </div>
          )}
          <div className="sw-row is-selected">
            <i className="sw-key sel" aria-hidden />
            <span className="sw-row-label">{t('selectedShift')}</span>
            <span className="sw-row-time tnum">{fmtTime(selected.start, lang)} – {fmtTime(selected.end, lang)}</span>
          </div>
        </div>
        {unavailable.length > 0 && opt.flexHours > 0 && (
          <p className="small muted">{t('sliderUnavailable', { list: unavailable.map((c) => fmtTime(c.start, lang)).join(', ') })}</p>
        )}
      </section>

      <section className="panel cmp-numbers" aria-labelledby="num-title">
        <h2 className="section-title" id="num-title">{t('cmpNumbersTitle', { which: shownTitle })}</h2>
        <dl className="cmp-metrics">
          <div><dt>{t('sumHigh')}</dt><dd className="tnum"><Delta from={o.highConcernHours} to={shown.highConcernHours} t={t} /></dd></div>
          <div><dt>{t('sumLowVis')}</dt><dd className="tnum"><Delta from={o.lowVisibilityHours} to={shown.lowVisibilityHours} t={t} /></dd></div>
          <div><dt>{t('sumDuration')}</dt><dd className="tnum">{t('hoursShort', { n: dur })} <span aria-hidden>→</span><span className="sr-only"> {t('sumTo')} </span> {t('hoursShort', { n: shown.shift.durationHours })}</dd></div>
          <div><dt>{t('statBreak')}</dt><dd className="tnum"><Delta from={brkEnd(o)} to={brkEnd(shown)} t={t} /></dd></div>
        </dl>
        {missing > 0 && <p className="small warn-text">{t('sumMissing', { n: missing })}</p>}
        <p className="small muted">{opt.flexHours > 0 ? t('sumBasis', { n: opt.flexHours, dur }) : t('sumBasisFixed')}</p>
      </section>

      <div className="actions cmp-actions">
        {offset === 0 && recMoves && !p.kept ? (
          <>
            <button className="btn btn-primary btn-lg" onClick={() => p.setOffset(rec.offsetHours)}>{t('useRecommended')}</button>
            <button className="btn btn-quiet btn-lg" onClick={p.keepOriginal}>{t('keepOriginal')}</button>
          </>
        ) : (
          <>
            {saveBtn}
            {p.isCurrentSaved
              ? <a className="btn btn-quiet btn-lg" href={hrefFor('saved')}>{t('viewSaved')}</a>
              : offset !== 0
                ? <button className="btn btn-quiet btn-lg" onClick={() => p.setOffset(0)}>{t('backToOriginal')}</button>
                : recMoves ? <button className="btn btn-quiet btn-lg" onClick={() => p.setOffset(rec.offsetHours)}>{t('useRecommended')}</button> : null}
          </>
        )}
      </div>
      <p className="cmp-status small muted" aria-live="polite">{t('nowSelected', { what: offsetText(offset, t, selected, lang) })}</p>

      <div className="disclosures">
        {opt.flexHours > 0 && (
          <details className="disclosure">
            <summary>{t('seeAllTimes')}<ChevronRight size={18} aria-hidden /></summary>
            <ShiftMap opt={opt} selectedOffset={offset} onSelect={p.setOffset} t={t} lang={lang} />
          </details>
        )}
        {diffs.length > 0 && (
          <details className="disclosure">
            <summary>{t('whatChanges')}<ChevronRight size={18} aria-hidden /></summary>
            <ul className="diffs">
              {diffs.map((d) => (
                <li key={d.metric} className={d.better === true ? 'better' : d.better === false ? 'worse' : ''}>
                  {d.better === true ? <ArrowDown size={16} aria-hidden /> : d.better === false ? <ArrowUp size={16} aria-hidden /> : <Info size={16} aria-hidden />}
                  {fmtDiff(d, lang, t)}
                </li>
              ))}
            </ul>
            <dl className="score-table">
              <div><dt>{t('statScore')}</dt><dd className="tnum">{o.conditionScore} → {shown.conditionScore}</dd></div>
            </dl>
          </details>
        )}
        <details className="disclosure">
          <summary>{t('howScored')}<ChevronRight size={18} aria-hidden /></summary>
          <ul className="limits">
            {opt.limitations.map((l) => <li key={l}>{t(`lim_${l}` as MsgKey)}</li>)}
          </ul>
          <p className="small muted">{t('sumChartNote')}</p>
        </details>
      </div>
    </div>
  );
}

/** Every start time within the flexibility, including the ones that are not available and why. */
function ShiftMap({ opt, selectedOffset, onSelect, t, lang }: {
  opt: OptimizerResult; selectedOffset: number; onSelect: (n: number) => void; t: T; lang: Lang;
}) {
  const dur = opt.original.shift.durationHours;
  const start = addMinutesLocal(opt.original.start, -opt.flexHours * 60);
  const windowHours = Array.from({ length: dur + 2 * opt.flexHours }, (_, i) => addMinutesLocal(start, i * 60));
  return (
    <div className="shift-map" role="group" aria-label={t('shiftMapLabel')}>
      <div className="map-axis" aria-hidden style={{ gridTemplateColumns: `repeat(${windowHours.length}, 1fr)` }}>
        {windowHours.map((h, i) => <span key={h}>{i % 2 === 0 ? fmtHour(Number(h.slice(11, 13)), lang) : ''}</span>)}
      </div>
      {opt.candidates.map((c) => {
        const slots = new Set(shiftSlots(c.shift));
        const isRec = c.offsetHours === opt.recommended.offsetHours && opt.recommended.offsetHours !== 0;
        const label = `${fmtTime(c.start, lang)} – ${fmtTime(c.end, lang)}`;
        const ok = c.eligible || c.isOriginal;
        const summary = ok ? t('mapRowSummary', { range: label, n: c.highConcernHours, lv: c.lowVisibilityHours })
          : `${label}: ${t(`excl_${c.excludedReason}` as MsgKey)}`;
        return (
          <button key={c.offsetHours} type="button" className={`map-row ${selectedOffset === c.offsetHours ? 'selected' : ''} ${ok ? '' : 'excluded'}`}
            aria-pressed={selectedOffset === c.offsetHours} aria-label={summary} disabled={!ok} onClick={() => onSelect(c.offsetHours)}>
            <span className="map-label">
              <span className="tnum">{label}</span>
              {c.isOriginal && <span className="mini-tag">{t('original')}</span>}
              {isRec && <span className="mini-tag rec">{t('suggested')}</span>}
              <span className="map-count tnum">{ok ? (c.highConcernHours > 0 ? t('nHigh', { n: c.highConcernHours }) : t('noneHigh')) : t(`excl_${c.excludedReason}` as MsgKey)}</span>
            </span>
            <span className="map-cells" style={{ gridTemplateColumns: `repeat(${windowHours.length}, 1fr)` }}>
              {windowHours.map((h) => {
                if (!slots.has(h)) return <span key={h} className="cell off" />;
                const isBreak = c.breakSuggestion.start?.slice(0, 13) === h.slice(0, 13);
                return <span key={h} className={`cell lv-${c.cellLevels[h] ?? 'na'} ${isBreak ? 'brk' : ''}`} />;
              })}
            </span>
          </button>
        );
      })}
    </div>
  );
}
