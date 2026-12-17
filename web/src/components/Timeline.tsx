import { AxisLeft } from '@visx/axis';
import { Group } from '@visx/group';
import { scaleBand, scaleLinear, scaleLog } from '@visx/scale';
import { LinePath } from '@visx/shape';
import { Coffee, Table2 } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { ceilToFiveMinutes, compareToShift, isBreakValid, shiftSlots } from '../../../core/analysis';
import { levelFor } from '../../../core/thresholds';
import { addMinutesLocal, fromIstLocal } from '../../../core/time';
import type { Factor, HourAssessment, HourPoint, ShiftAnalysis } from '../../../core/types';
import type { T } from '../App';
import { fmtHour, fmtPm, fmtTemp, fmtTime, fmtVisibility, fmtWind } from '../format';
import type { Lang, MsgKey } from '../i18n';
import { useWidth } from '../lib/hooks';

type Metric = 'visibility' | 'cold' | 'air' | 'wind';

const METRICS: { id: Metric; label: MsgKey; unit: MsgKey }[] = [
  { id: 'visibility', label: 'm_visibility', unit: 'unitVis' },
  { id: 'cold', label: 'm_cold', unit: 'unitTemp' },
  { id: 'air', label: 'm_air', unit: 'unitPm' },
  { id: 'wind', label: 'm_wind', unit: 'unitWind' },
];

const valueOf = (p: HourPoint, m: Metric): number | null =>
  m === 'visibility' ? p.visibilityM : m === 'cold' ? p.apparentC : m === 'air' ? p.pm25 : p.gustKmh;

const fmtVal = (m: Metric, v: number) =>
  m === 'visibility' ? fmtVisibility(v) : m === 'cold' ? fmtTemp(v) : m === 'air' ? fmtPm(v) : fmtWind(v);

/** Level for the dot colour. PM2.5 has no hourly threshold, so it is drawn neutral. */
const levelOf = (m: Metric, v: number) => (m === 'air' ? 0 : levelFor(m === 'cold' ? 'cold' : m, v).level);

const THRESHOLDS: Record<Metric, { v: number; label: MsgKey }[]> = {
  visibility: [{ v: 1000, label: 'th1km' }, { v: 200, label: 'th200m' }],
  cold: [{ v: 10, label: 'th10c' }, { v: 5, label: 'th5c' }],
  wind: [{ v: 30, label: 'th30' }, { v: 45, label: 'th45' }],
  air: [],
};

export function Timeline({ lang, t, now, points, analysis, chosenBreak, onPickBreak }: {
  lang: Lang; t: T; now: Date; points: HourPoint[]; analysis: ShiftAnalysis; chosenBreak: string | null;
  onPickBreak: (time: string) => void;
}) {
  const [metric, setMetric] = useState<Metric>('visibility');
  const [selected, setSelected] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const [ref, width] = useWidth<HTMLDivElement>();

  const shiftHours = analysis.hours;
  const slots = shiftSlots(analysis.shift);
  // Show one hour of context either side of the shift where data exists.
  const view = useMemo(() => {
    const first = slots[0]!;
    const last = slots[slots.length - 1]!;
    return points.filter((p) => p.time >= shiftHoursBefore(first) && p.time <= shiftHoursAfter(last));
  }, [points, slots]);

  const sel = shiftHours.find((h) => h.time === selected) ?? null;
  const height = 210;
  const margin = { top: 14, right: 12, bottom: 34, left: 52 };
  const innerW = Math.max(0, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;

  const x = scaleBand<string>({ domain: view.map((p) => p.time), range: [0, innerW], padding: 0.15 });
  const vals = view.map((p) => valueOf(p, metric)).filter((v): v is number => v !== null);
  const y = metric === 'visibility'
    ? scaleLog<number>({ domain: [30, 20000], range: [innerH, 0], clamp: true })
    : scaleLinear<number>({
      domain: metric === 'cold'
        ? [Math.min(0, ...vals) - 1, Math.max(20, ...vals) + 1]
        : metric === 'wind' ? [0, Math.max(50, ...vals) + 5] : [0, Math.max(50, ...vals) * 1.15],
      range: [innerH, 0], nice: true,
    });
  const cx = (time: string) => (x(time) ?? 0) + x.bandwidth() / 2;
  const breakX = chosenBreak ? (() => {
    const hourKey = `${chosenBreak.slice(0, 13)}:00`;
    const off = Number(chosenBreak.slice(14, 16)) / 60;
    return x(hourKey) !== undefined ? x(hourKey)! + x.bandwidth() * off : null;
  })() : null;
  const label = (time: string) => fmtHour(Number(time.slice(11, 13)), lang);
  const every = innerW / Math.max(1, view.length) < 34 ? 2 : 1;
  const metricDef = METRICS.find((m) => m.id === metric)!;

  const summary = t('chartSummary', {
    metric: t(metricDef.label),
    min: vals.length ? fmtVal(metric, Math.min(...vals)) : t('noData'),
    max: vals.length ? fmtVal(metric, Math.max(...vals)) : t('noData'),
  });

  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? shiftHours.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const h = shiftHours[Math.max(0, Math.min(shiftHours.length - 1, next))]!;
    setSelected(h.time);
    document.getElementById(`hour-${h.time}`)?.focus();
  }

  return (
    <div className="card timeline">
      <div className="tl-head">
        <div>
          <h2 className="card-title">{t('timelineTitle')}</h2>
          <p className="hint">{t('timelineHint')}</p>
        </div>
        <button className="btn btn-ghost small-btn" onClick={() => setTable(!table)} aria-pressed={table}>
          <Table2 size={16} aria-hidden /> {table ? t('showChart') : t('showTable')}
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label={t('metricTabs')}>
        {METRICS.map((m) => (
          <button key={m.id} role="tab" aria-selected={metric === m.id} className={metric === m.id ? 'active' : ''}
            onClick={() => setMetric(m.id)}>{t(m.label)}</button>
        ))}
      </div>

      {table ? (
        <div className="table-wrap">
          <table className="hour-table">
            <caption className="sr-only">{t('tableCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colTime')}</th><th scope="col">{t('m_visibility')}</th><th scope="col">{t('m_cold')}</th>
                <th scope="col">{t('m_wind')}</th><th scope="col">{t('m_air')}</th><th scope="col">US AQI</th><th scope="col">{t('colStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {shiftHours.map((h) => (
                <tr key={h.time} className={h.isPast ? 'past' : ''}>
                  <th scope="row" className="tnum">{fmtTime(h.time, lang)}</th>
                  <td className="tnum">{h.point.visibilityM === null ? '—' : fmtVisibility(h.point.visibilityM)}</td>
                  <td className="tnum">{h.point.apparentC === null ? '—' : fmtTemp(h.point.apparentC)}</td>
                  <td className="tnum">{h.point.gustKmh === null ? '—' : fmtWind(h.point.gustKmh)}</td>
                  <td className="tnum">{h.point.pm25 === null ? '—' : Math.round(h.point.pm25)}</td>
                  <td className="tnum">{h.point.usAqi === null ? '—' : Math.round(h.point.usAqi)}</td>
                  <td>{statusText(h, analysis, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="chart-wrap">
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={summary}>
              <Group left={margin.left} top={margin.top}>
                {/* selected shift */}
                <rect x={x(slots[0]!) ?? 0} y={0} height={innerH} fill="var(--ice)"
                  width={(x(slots[slots.length - 1]!) ?? 0) + x.bandwidth() - (x(slots[0]!) ?? 0)} rx={6} />
                {/* hours needing attention / missing data */}
                {view.map((p) => {
                  const h = shiftHours.find((s) => s.time === p.time);
                  const v = valueOf(p, metric);
                  const xs = x(p.time) ?? 0;
                  return (
                    <g key={p.time}>
                      {v === null && <rect x={xs} y={0} width={x.bandwidth()} height={innerH} fill="url(#hatch)" />}
                      {h && (analysis.standout[h.time] ?? 0) === 2 && (
                        <rect x={xs} y={innerH + 4} width={x.bandwidth()} height={5} rx={2} fill="var(--attn)" />
                      )}
                      {h && (analysis.standout[h.time] ?? 0) === 1 && (
                        <rect x={xs} y={innerH + 4} width={x.bandwidth()} height={5} rx={2} fill="var(--amber)" />
                      )}
                      {selected === p.time && (
                        <rect x={xs - 2} y={-4} width={x.bandwidth() + 4} height={innerH + 8} rx={6}
                          fill="none" stroke="var(--navy)" strokeWidth={1.5} />
                      )}
                    </g>
                  );
                })}
                <defs>
                  <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <line x1="0" y1="0" x2="0" y2="6" stroke="#9AA6B8" strokeWidth="2" />
                  </pattern>
                </defs>
                {THRESHOLDS[metric].map((th) => (
                  <g key={th.v}>
                    <line x1={0} x2={innerW} y1={y(th.v)} y2={y(th.v)} stroke="var(--text-2)" strokeDasharray="4 4" strokeWidth={1} />
                    <text x={innerW - 2} y={y(th.v) - 4} textAnchor="end" className="chart-note">{t(th.label)}</text>
                  </g>
                ))}
                <LinePath<HourPoint> data={view} x={(p) => cx(p.time)} y={(p) => y(valueOf(p, metric) ?? 1)}
                  defined={(p) => valueOf(p, metric) !== null} stroke="var(--navy)" strokeWidth={2.5} />
                {view.map((p) => {
                  const v = valueOf(p, metric);
                  if (v === null) return null;
                  const lvl = levelOf(metric, v);
                  return <circle key={p.time} cx={cx(p.time)} cy={y(v)} r={4.5}
                    fill={lvl === 2 ? 'var(--attn)' : lvl === 1 ? 'var(--amber)' : 'var(--surface)'} stroke="var(--navy)" strokeWidth={1.5} />;
                })}
                {breakX !== null && (
                  <g>
                    <line x1={breakX} x2={breakX} y1={-6} y2={innerH} stroke="var(--amber-dark)" strokeWidth={2.5} />
                    <text x={breakX + 4} y={4} className="chart-break">{t('breakBadge')}</text>
                  </g>
                )}
                <AxisLeft scale={y} numTicks={4} stroke="transparent" tickStroke="transparent"
                  tickValues={metric === 'visibility' ? [50, 200, 1000, 5000, 20000] : undefined}
                  tickFormat={(v) => (metric === 'visibility' ? fmtVisibility(Number(v)) : String(Math.round(Number(v))))}
                  tickLabelProps={() => ({ className: 'chart-tick', textAnchor: 'end', dx: -4, dy: 3 })} />
                {view.map((p, i) => (i % every === 0 ? (
                  <text key={p.time} x={cx(p.time)} y={innerH + 24} textAnchor="middle" className="chart-tick">{label(p.time)}</text>
                ) : null))}
              </Group>
            </svg>
          )}
          <p className="chart-unit">{t(metricDef.unit)}</p>
        </div>
      )}

      <div className="hour-strip" role="group" aria-label={t('hourStripLabel')}>
        {shiftHours.map((h, i) => {
          const v = valueOf(h.point, metric);
          const st = analysis.standout[h.time] ?? 0;
          const isBreak = chosenBreak?.slice(0, 13) === h.time.slice(0, 13);
          return (
            <button key={h.time} id={`hour-${h.time}`} type="button" aria-pressed={selected === h.time}
              className={`hour-chip st-${h.missing.length === 4 ? 'na' : st} ${h.isPast ? 'past' : ''}`}
              onClick={() => setSelected(selected === h.time ? null : h.time)} onKeyDown={(e) => onKey(e, i)}
              aria-label={`${fmtTime(h.time, lang)}, ${v === null ? t('noData') : fmtVal(metric, v)}, ${statusText(h, analysis, t)}${isBreak ? `, ${t('breakBadge')}` : ''}`}>
              <span className="hc-time">{label(h.time)}</span>
              <span className="hc-val tnum">{v === null ? '—' : fmtVal(metric, v)}</span>
              {isBreak && <Coffee size={14} aria-hidden className="hc-break" />}
            </button>
          );
        })}
      </div>

      {sel && <HourDetail h={sel} analysis={analysis} lang={lang} t={t} now={now} chosenBreak={chosenBreak} onPickBreak={onPickBreak} />}
    </div>
  );
}

const shiftHoursBefore = (first: string) => addMinutesLocal(first, -60);
const shiftHoursAfter = (last: string) => addMinutesLocal(last, 60);

function statusText(h: HourAssessment, a: ShiftAnalysis, t: T): string {
  if (h.missing.length === 4) return t('status_nodata');
  return t(`status_${a.standout[h.time] ?? 0}` as MsgKey);
}

function HourDetail({ h, analysis, lang, t, now, chosenBreak, onPickBreak }: {
  h: HourAssessment; analysis: ShiftAnalysis; lang: Lang; t: T; now: Date; chosenBreak: string | null;
  onPickBreak: (time: string) => void;
}) {
  const p = h.point;
  const cmp = compareToShift(h, analysis.hours);
  const start = fromIstLocal(h.time).getTime() < now.getTime() ? ceilToFiveMinutes(now) : h.time;
  const canBreak = isBreakValid(start, analysis.suggestion.minutes, analysis.shift, now) &&
    chosenBreak?.slice(0, 13) !== h.time.slice(0, 13);
  const v = (f: Factor, val: number) => (f === 'visibility' ? fmtVisibility(val) : f === 'cold' ? fmtTemp(val) : f === 'wind' ? fmtWind(val) : String(Math.round(val)));
  return (
    <div className="hour-detail" aria-live="polite">
      <h3 className="sub-title tnum">{fmtTime(h.time, lang)} · {statusText(h, analysis, t)}</h3>
      <dl className="detail-grid">
        <div><dt>{t('m_visibility')}</dt><dd>{p.visibilityM === null ? t('noData') : fmtVisibility(p.visibilityM)}</dd></div>
        <div><dt>{t('m_cold')}</dt><dd>{p.apparentC === null ? t('noData') : fmtTemp(p.apparentC)}</dd></div>
        <div><dt>{t('m_wind')}</dt><dd>{p.gustKmh === null ? t('noData') : fmtWind(p.gustKmh)}</dd></div>
        <div><dt>{t('m_air')}</dt><dd>{p.pm25 === null ? t('noData') : fmtPm(p.pm25)}{p.usAqi !== null && <small> · US AQI {Math.round(p.usAqi)}</small>}</dd></div>
      </dl>
      <ul className="reasons">
        {h.reasons.length === 0 && <li>{t('reasonNone')}</li>}
        {h.reasons.map((r) => (
          <li key={r.factor} className={`r-${r.level}`}>
            {t(`reason_${r.factor}_${r.level}` as MsgKey, { v: v(r.factor, r.value) })}
            {analysis.shiftWide.includes(r.factor) && <span className="mini-tag">{t('shiftWideTag')}</span>}
          </li>
        ))}
        {cmp.map((c) => (
          <li key={`c-${c.factor}`} className="cmp">
            {t(`cmp_${c.factor}` as MsgKey, {
              v: c.factor === 'air' ? fmtPm(c.hourValue) : v(c.factor, c.hourValue),
              m: c.factor === 'air' ? fmtPm(c.shiftMedian) : v(c.factor, c.shiftMedian),
            })}
          </li>
        ))}
        {h.missing.length > 0 && <li className="r-missing">{t('missingFactors', { list: h.missing.map((f) => t(`m_${f}` as MsgKey)).join(', ') })}</li>}
      </ul>
      {canBreak && (
        <button className="btn btn-secondary" onClick={() => onPickBreak(start)}>
          <Coffee size={16} aria-hidden /> {t('breakHere')}
        </button>
      )}
    </div>
  );
}
