import { ArrowDown, ArrowUp, Check, Info, RotateCcw, Sparkles } from 'lucide-react';
import { shiftSlots } from '../../../core/analysis';
import { diffCandidates } from '../../../core/comparison';
import { addMinutesLocal } from '../../../core/time';
import type { CandidateResult, Difference, FlexHours, OptimizerResult } from '../../../core/types';
import type { T } from '../App';
import { fmtHour, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';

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

function CandidateCard({ c, title, t, lang, accent }: { c: CandidateResult; title: string; t: T; lang: Lang; accent?: boolean }) {
  return (
    <div className={`cand-card ${accent ? 'accent' : ''}`}>
      <p className="eyebrow">{title}</p>
      <p className="cand-time tnum">{fmtTime(c.start, lang)} – {fmtTime(c.end, lang)}</p>
      <dl className="cand-stats">
        <div><dt>{t('statWorked')}</dt><dd className="tnum">{t('hoursN', { n: c.shift.durationHours })}</dd></div>
        <div><dt>{t('statHigh')}</dt><dd className={`tnum ${c.highConcernHours ? 'attn-text' : ''}`}>{c.highConcernHours}</dd></div>
        <div><dt>{t('statLowVis')}</dt><dd className="tnum">{c.lowVisibilityHours}</dd></div>
        <div><dt>{t('statMinVis')}</dt><dd className="tnum">{c.minVisibilityM === null ? t('noData') : fmtVisibility(c.minVisibilityM)}</dd></div>
        <div><dt>{t('statBreak')}</dt><dd className="tnum">{c.breakSuggestion.start ? fmtTime(c.breakSuggestion.start, lang) : '—'}</dd></div>
        <div><dt>{t('statScore')}</dt><dd className="tnum">{c.conditionScore}</dd></div>
      </dl>
    </div>
  );
}

export function Optimizer(p: {
  lang: Lang; t: T; now: Date; opt: OptimizerResult; offset: number; setOffset: (n: number) => void;
  flex: FlexHours; setFlex: (f: FlexHours) => void; simulated: boolean;
  saving: boolean; isSaved: boolean; canSave: boolean; onSave: () => void; onReset: () => void;
}) {
  const { t, lang, opt, offset } = p;
  const selected = opt.candidates.find((c) => c.offsetHours === offset) ?? opt.original;
  const rec = opt.recommended;
  const moved = rec.offsetHours !== 0;
  const dur = opt.original.shift.durationHours;

  // Hours across the whole comparison window (earliest candidate start → latest end).
  const windowStart = addMinutesLocal(opt.original.start, -opt.flexHours * 60);
  const windowHours = Array.from({ length: dur + 2 * opt.flexHours }, (_, i) => addMinutesLocal(windowStart, i * 60));

  // With the original selected, show what the suggestion changes; otherwise what the rider's pick changes.
  const shownDiffs = selected.offsetHours === 0 ? opt.differences : diffCandidates(opt.original, selected);

  return (
    <div className="card optimizer">
      <div className="opt-head">
        <div>
          <p className="eyebrow"><Sparkles size={14} aria-hidden /> {t('optEyebrow')}</p>
          <h2 className="card-title">{t('optTitle')}</h2>
        </div>
        {p.simulated && <span className="tag">{t('simulatedTag')}</span>}
      </div>

      <div className="seg seg-4 flex-seg" role="group" aria-label={t('flexTitle')}>
        {([0, 1, 2, 3] as const).map((f) => (
          <button key={f} type="button" aria-pressed={p.flex === f} onClick={() => p.setFlex(f)}>
            {f === 0 ? t('flexFixed') : t('flexPlusMinus', { n: f })}
          </button>
        ))}
      </div>

      <p className={`opt-verdict ${moved ? 'moved' : ''}`}>{explanationText(opt, t, dur)}</p>

      {opt.flexHours > 0 && (
        <>
          <ShiftMap opt={opt} windowHours={windowHours} selectedOffset={offset} onSelect={p.setOffset} t={t} lang={lang} />
          <div className="slider-row">
            <label htmlFor="whatif" className="slider-label">{t('whatIfLabel')}</label>
            <input id="whatif" type="range" min={-opt.flexHours} max={opt.flexHours} step={1} value={offset}
              onChange={(e) => p.setOffset(Number(e.target.value))}
              aria-valuetext={offsetText(offset, t, selected, lang)} />
            <div className="slider-scale" aria-hidden>
              <span>{t('earlier')}</span><span>{t('original')}</span><span>{t('later')}</span>
            </div>
            <p className="slider-value tnum" aria-live="polite">{offsetText(offset, t, selected, lang)}</p>
          </div>
        </>
      )}

      <div className="compare-grid">
        <CandidateCard c={opt.original} title={t('original')} t={t} lang={lang} />
        <CandidateCard c={selected.offsetHours === 0 ? rec : selected}
          title={selected.offsetHours === 0 ? (moved ? t('suggested') : t('suggestedSame')) : t('yourChoice')}
          t={t} lang={lang} accent />
      </div>

      {shownDiffs.length > 0 && (
        <div className="diffs">
          <h3 className="sub-title">{t('whatChanges')}</h3>
          <ul>
            {shownDiffs.map((d) => (
              <li key={d.metric} className={d.better === true ? 'better' : d.better === false ? 'worse' : ''}>
                {d.better === true ? <ArrowDown size={16} aria-hidden /> : d.better === false ? <ArrowUp size={16} aria-hidden /> : <Info size={16} aria-hidden />}
                {fmtDiff(d, lang, t)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!selected.eligible && selected.excludedReason && (
        <p className="warn-text small">{t(`excl_${selected.excludedReason}` as MsgKey)}</p>
      )}

      <div className="opt-actions">
        <button className="btn btn-secondary" onClick={() => p.setOffset(0)} aria-pressed={offset === 0}>{t('keepOriginal')}</button>
        {moved && (
          <button className="btn btn-amber" onClick={() => p.setOffset(rec.offsetHours)} aria-pressed={offset === rec.offsetHours}>
            {t('useSuggested')}
          </button>
        )}
        <button className={`btn btn-primary opt-save ${p.isSaved ? 'is-done' : ''}`} onClick={p.onSave} disabled={p.saving || p.isSaved || !p.canSave || (!selected.eligible && offset !== 0)}>
          {p.isSaved ? <><Check size={18} aria-hidden /> {t('savedOk')}</> : t('savePlan')}
        </button>
        <button className="btn btn-ghost opt-reset" onClick={p.onReset}><RotateCcw size={16} aria-hidden /> {t('reset')}</button>
      </div>

      <details className="limits">
        <summary>{t('howScored')}</summary>
        <ul>
          {opt.limitations.map((l) => <li key={l}>{t(`lim_${l}` as MsgKey)}</li>)}
        </ul>
      </details>
    </div>
  );
}

function offsetText(offset: number, t: T, c: CandidateResult, lang: Lang): string {
  const range = `${fmtTime(c.start, lang)} – ${fmtTime(c.end, lang)}`;
  if (offset === 0) return t('offsetZero', { range });
  return t(offset > 0 ? 'offsetLater' : 'offsetEarlier', { n: Math.abs(offset), range });
}

/** Rows = candidate shifts, columns = hours. Each cell shows that hour's forecast status. */
function ShiftMap({ opt, windowHours, selectedOffset, onSelect, t, lang }: {
  opt: OptimizerResult; windowHours: string[]; selectedOffset: number; onSelect: (n: number) => void; t: T; lang: Lang;
}) {
  return (
    <div className="shift-map" role="group" aria-label={t('shiftMapLabel')}>
      <div className="map-axis" aria-hidden style={{ gridTemplateColumns: `repeat(${windowHours.length}, 1fr)` }}>
        {windowHours.map((h, i) => <span key={h}>{i % 2 === 0 ? fmtHour(Number(h.slice(11, 13)), lang) : ''}</span>)}
      </div>
      {opt.candidates.map((c) => {
        const slots = new Set(shiftSlots(c.shift));
        const isRec = c.offsetHours === opt.recommended.offsetHours && opt.recommended.offsetHours !== 0;
        const label = `${fmtTime(c.start, lang)} – ${fmtTime(c.end, lang)}`;
        const summary = c.eligible || c.isOriginal
          ? t('mapRowSummary', { range: label, n: c.highConcernHours, lv: c.lowVisibilityHours })
          : `${label}: ${t(`excl_${c.excludedReason}` as MsgKey)}`;
        return (
          <button key={c.offsetHours} type="button" className={`map-row ${selectedOffset === c.offsetHours ? 'selected' : ''} ${!c.eligible && !c.isOriginal ? 'excluded' : ''}`}
            aria-pressed={selectedOffset === c.offsetHours} aria-label={summary}
            disabled={!c.eligible && !c.isOriginal} onClick={() => onSelect(c.offsetHours)}>
            <span className="map-label">
              <span className="tnum">{label}</span>
              {c.isOriginal && <span className="mini-tag">{t('original')}</span>}
              {isRec && <span className="mini-tag rec">{t('suggested')}</span>}
              <span className="map-count tnum">{c.highConcernHours > 0 ? t('nHigh', { n: c.highConcernHours }) : t('noneHigh')}</span>
            </span>
            <span className="map-cells" style={{ gridTemplateColumns: `repeat(${windowHours.length}, 1fr)` }}>
              {windowHours.map((h) => {
                if (!slots.has(h)) return <span key={h} className="cell off" />;
                const isBreak = c.breakSuggestion.start?.slice(0, 13) === h.slice(0, 13);
                const lvl = c.cellLevels[h] ?? 'na';
                return <span key={h} className={`cell lv-${lvl} ${isBreak ? 'brk' : ''}`} />;
              })}
            </span>
          </button>
        );
      })}
      <div className="map-legend" aria-hidden>
        <span><i className="cell lv-2" /> {t('legendHigh')}</span>
        <span><i className="cell lv-1" /> {t('legendWatch')}</span>
        <span><i className="cell lv-0" /> {t('legendTypical')}</span>
        <span><i className="cell lv-na" /> {t('legendNoData')}</span>
        <span><i className="cell brk lv-0" /> {t('legendBreak')}</span>
      </div>
    </div>
  );
}
