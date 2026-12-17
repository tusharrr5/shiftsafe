import { Group } from '@visx/group';
import { scaleBand } from '@visx/scale';
import { ArrowDown, ArrowUp, Check, Info, RotateCcw, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { shiftSlots } from '../../../core/analysis';
import { diffCandidates } from '../../../core/comparison';
import { MIN_SCORE_IMPROVEMENT } from '../../../core/optimizer';
import { addMinutesLocal } from '../../../core/time';
import type { CandidateResult, Difference, FlexHours, OptimizerResult } from '../../../core/types';
import type { T } from '../App';
import { fmtHour, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { useWidth } from '../lib/hooks';
import { snapOffset } from '../lib/planGuards';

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
  flex: FlexHours; setFlex: (f: FlexHours) => void; simulated: boolean; desktop: boolean;
  saving: boolean; isSaved: boolean; canSave: boolean; onSave: () => void; onReset: () => void;
}) {
  const { t, lang, opt, offset } = p;
  const selected = opt.candidates.find((c) => c.offsetHours === offset) ?? opt.original;
  const rec = opt.recommended;
  const moved = rec.offsetHours !== 0;
  const dur = opt.original.shift.durationHours;
  const [showAll, setShowAll] = useState(p.desktop);

  // Hours across the whole comparison window (earliest candidate start → latest end).
  const windowStart = addMinutesLocal(opt.original.start, -opt.flexHours * 60);
  const windowHours = Array.from({ length: dur + 2 * opt.flexHours }, (_, i) => addMinutesLocal(windowStart, i * 60));

  // The summary compares the original with what is on offer: the rider's pick, else the suggestion.
  const shown = selected.offsetHours === 0 ? rec : selected;
  const shownTitle = selected.offsetHours === 0 ? (moved ? t('suggested') : t('suggestedSame')) : t('yourChoice');
  const shownDiffs = selected.offsetHours === 0 ? opt.differences : diffCandidates(opt.original, selected);
  const unavailable = opt.candidates.filter((c) => !c.isOriginal && !c.eligible);

  return (
    <div className="card optimizer">
      <div className="opt-head">
        <div>
          <p className="eyebrow"><Sparkles size={14} aria-hidden /> {t('optEyebrow')}</p>
          <h2 className="card-title">{t('optTitle')}</h2>
        </div>
        {p.simulated && <span className="tag">{t('simulatedTag')}</span>}
      </div>

      <Summary opt={opt} shown={shown} shownTitle={shownTitle} windowHours={windowHours} t={t} lang={lang} />

      <div className="opt-actions">
        <button className="btn btn-secondary" onClick={() => p.setOffset(0)} aria-pressed={offset === 0}>{t('keepOriginal')}</button>
        {moved && (
          <button className="btn btn-amber" onClick={() => p.setOffset(rec.offsetHours)} aria-pressed={offset === rec.offsetHours}>
            {t('useSuggested')}
          </button>
        )}
        <button className={`btn btn-primary opt-save ${p.isSaved ? 'is-done' : ''}`} onClick={p.onSave}
          disabled={p.saving || p.isSaved || !p.canSave || (!selected.isOriginal && !selected.eligible)}>
          {p.isSaved ? <><Check size={18} aria-hidden /> {t('savedOk')}</> : t('savePlan')}
        </button>
        <button className="btn btn-ghost opt-reset" onClick={p.onReset}><RotateCcw size={16} aria-hidden /> {t('reset')}</button>
      </div>

      <div className="opt-flex">
        <p className="sub-title" id="flex-label">{t('flexTitle')}</p>
        <div className="seg seg-4 flex-seg" role="group" aria-labelledby="flex-label">
          {([0, 1, 2, 3] as const).map((f) => (
            <button key={f} type="button" aria-pressed={p.flex === f} onClick={() => p.setFlex(f)}>
              {f === 0 ? t('flexFixed') : t('flexPlusMinus', { n: f })}
            </button>
          ))}
        </div>
      </div>

      <details className="opt-more" open={showAll} onToggle={(e) => setShowAll((e.target as HTMLDetailsElement).open)}>
        <summary>{t('seeAllTimes')}</summary>
        {opt.flexHours > 0 && (
          <>
            <ShiftMap opt={opt} windowHours={windowHours} selectedOffset={offset} onSelect={p.setOffset} t={t} lang={lang} />
            <div className="slider-row">
              <label htmlFor="whatif" className="slider-label">{t('whatIfLabel')}</label>
              <input id="whatif" type="range" min={-opt.flexHours} max={opt.flexHours} step={1} value={offset}
                onChange={(e) => p.setOffset(snapOffset(opt, Number(e.target.value), offset))}
                aria-valuetext={offsetText(offset, t, selected, lang)} />
              <div className="slider-scale" aria-hidden>
                <span>{t('earlier')}</span><span>{t('original')}</span><span>{t('later')}</span>
              </div>
              <p className="slider-value tnum" aria-live="polite">{offsetText(offset, t, selected, lang)}</p>
              {unavailable.length > 0 && (
                <p className="small muted slider-na">
                  {t('sliderUnavailable', { list: unavailable.map((c) => fmtTime(c.start, lang)).join(', ') })}
                </p>
              )}
            </div>
          </>
        )}

        <div className="compare-grid">
          <CandidateCard c={opt.original} title={t('original')} t={t} lang={lang} />
          <CandidateCard c={shown} title={shownTitle} t={t} lang={lang} accent />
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
      </details>

      <details className="limits">
        <summary>{t('howScored')}</summary>
        <ul>
          {opt.limitations.map((l) => <li key={l}>{t(`lim_${l}` as MsgKey)}</li>)}
        </ul>
      </details>
    </div>
  );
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

function Summary({ opt, shown, shownTitle, windowHours, t, lang }: {
  opt: OptimizerResult; shown: CandidateResult; shownTitle: string; windowHours: string[]; t: T; lang: Lang;
}) {
  const o = opt.original;
  const same = shown.offsetHours === 0;
  const lead = same ? null : leadText(o, shown, t);
  const dur = o.shift.durationHours;
  const missing = shiftSlots(shown.shift).filter((h) => (shown.cellLevels[h] ?? 'na') === 'na').length;
  return (
    <section className="cmp-summary" aria-label={t('sumTitle')}>
      {lead && <p className={`cmp-lead tone-${lead.tone}`}>{lead.text}</p>}

      <div className="cmp-rows">
        <div className="cmp-row">
          <span className="cmp-label">{t('original')}</span>
          <span className="cmp-time tnum">{fmtTime(o.start, lang)} – {fmtTime(o.end, lang)}</span>
        </div>
        {!same && (
          <div className="cmp-row accent">
            <span className="cmp-label">{shownTitle}</span>
            <span className="cmp-time tnum">{fmtTime(shown.start, lang)} – {fmtTime(shown.end, lang)}</span>
          </div>
        )}
      </div>

      {opt.flexHours > 0 && (
        <BeforeAfter original={o} shown={same ? null : shown} windowHours={windowHours} t={t} lang={lang} shownTitle={shownTitle} />
      )}

      <dl className="cmp-metrics">
        <div>
          <dt>{t('sumHigh')}</dt>
          <dd className="tnum">{same ? o.highConcernHours : <>{o.highConcernHours} <span aria-hidden>→</span><span className="sr-only">{t('sumTo')}</span> <b>{shown.highConcernHours}</b></>}</dd>
        </div>
        <div>
          <dt>{t('sumLowVis')}</dt>
          <dd className="tnum">{same ? o.lowVisibilityHours : <>{o.lowVisibilityHours} <span aria-hidden>→</span><span className="sr-only">{t('sumTo')}</span> <b>{shown.lowVisibilityHours}</b></>}</dd>
        </div>
        <div>
          <dt>{t('sumDuration')}</dt>
          <dd className="tnum">{t('sumRetained', { n: dur })} <span className="cmp-same">{t('sumSame')}</span></dd>
        </div>
      </dl>
      <p className={`opt-verdict ${same ? '' : 'moved'}`}>{same ? explanationText(opt, t, dur) : shown.offsetHours === opt.recommended.offsetHours ? explanationText(opt, t, dur) : offsetText(shown.offsetHours, t, shown, lang)}</p>
      {missing > 0 && <p className="small warn-text">{t('sumMissing', { n: missing })}</p>}
      {opt.flexHours > 0 && <p className="small muted cmp-chart-note">{t('sumChartNote')}</p>}
      <p className="small muted cmp-basis">
        {opt.flexHours > 0 ? t('sumBasis', { n: opt.flexHours, dur }) : t('sumBasisFixed')}
      </p>
    </section>
  );
}

const LEVEL_FILL: Record<string, string> = { '0': '#cfe8e1', '1': '#f6c66e', '2': '#b42318' };

/** Compact before/after strip: the same hours of the day, original above, alternative below. */
function BeforeAfter({ original, shown, windowHours, t, lang, shownTitle }: {
  original: CandidateResult; shown: CandidateResult | null; windowHours: string[]; t: T; lang: Lang; shownTitle: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const rows = shown ? [original, shown] : [original];
  const rowH = 18;
  const gap = 6;
  const axisH = 16;
  const x = useMemo(() => scaleBand<string>({ domain: windowHours, range: [0, Math.max(0, width)], padding: 0.12 }), [windowHours, width]);
  const height = rows.length * (rowH + gap) + axisH;
  // Space hour labels so they never overlap on narrow screens ("10 am" needs about 38 px).
  const labelStep = Math.max(2, Math.ceil(38 / Math.max(1, x.step())));
  return (
    <div className="cmp-chart">
      <div className="cmp-chart-body">
      <div className="cmp-chart-labels" aria-hidden>
        <span>{t('original')}</span>
        {shown && <span>{shownTitle}</span>}
      </div>
      <div className="cmp-chart-svg" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img"
          aria-label={t('sumChartLabel', { which: shown ? shownTitle : t('original') })}>
          <defs>
            <pattern id="cmp-na" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#f1f4f8" />
              <rect width="3" height="6" fill="#d7dde6" />
            </pattern>
          </defs>
          {rows.map((c, r) => {
            const slots = new Set(shiftSlots(c.shift));
            return (
              <Group key={c.offsetHours} top={r * (rowH + gap)}>
                {windowHours.map((h) => {
                  if (!slots.has(h)) return null;
                  const lvl = String(c.cellLevels[h] ?? 'na');
                  return <rect key={h} x={x(h)} width={x.bandwidth()} height={rowH} rx={3}
                    fill={LEVEL_FILL[lvl] ?? 'url(#cmp-na)'} />;
                })}
              </Group>
            );
          })}
          <Group top={rows.length * (rowH + gap) + 11}>
            {windowHours.map((h, i) => (i % labelStep === 0 ? (
              <text key={h} x={(x(h) ?? 0) + x.bandwidth() / 2} textAnchor="middle" fontSize={11} fill="#475467">
                {fmtHour(Number(h.slice(11, 13)), lang)}
              </text>
            ) : null))}
          </Group>
        </svg>
      )}
      </div>
      </div>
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
