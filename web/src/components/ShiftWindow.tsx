import { scaleBand } from '@visx/scale';
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { addMinutesLocal, fromIstLocal } from '../../../core/time';
import type { CandidateResult, Level, OptimizerResult } from '../../../core/types';
import { fmtHour, fmtTime } from '../format';
import type { Lang } from '../i18n';
import { useWidth } from '../lib/hooks';
import { snapOffset } from '../lib/planGuards';
import type { T } from '../lib/shared';

const CELL_TOP = 26;
const CELL_H = 56;
const HEIGHT = CELL_TOP + CELL_H + 44;

export function offsetText(offset: number, t: T, c: CandidateResult, lang: Lang): string {
  const range = `${fmtTime(c.start, lang)} – ${fmtTime(c.end, lang)}`;
  if (offset === 0) return t('offsetZero', { range });
  return t(offset > 0 ? 'offsetLater' : 'offsetEarlier', { n: Math.abs(offset), range });
}

/**
 * The Shift Window: ShiftSafe's signature view. One strip of forecast hours, coloured by the same
 * hour cues the optimizer uses, with the rider's working hours as a frame that slides along it.
 * Drag, tap or use the arrow keys; it only ever stops on start times the optimizer allows.
 * Hours with no data are hatched grey and never drawn as easy.
 */
export function ShiftWindow({ opt, offset, setOffset, breakStart, breakMinutes, now, t, lang }: {
  opt: OptimizerResult; offset: number; setOffset: (n: number) => void; breakStart: string | null; breakMinutes: number;
  now: Date; t: T; lang: Lang;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const drag = useRef<{ x: number; offset: number; moved: boolean } | null>(null);
  const dur = opt.original.shift.durationHours;
  const flex = opt.flexHours;
  const selected = opt.candidates.find((c) => c.offsetHours === offset) ?? opt.original;
  const movable = flex > 0 && opt.candidates.some((c) => !c.isOriginal && c.eligible);

  const hours = useMemo(() => {
    const first = addMinutesLocal(opt.original.start, -flex * 60);
    return Array.from({ length: dur + 2 * flex }, (_, i) => addMinutesLocal(first, i * 60));
  }, [opt.original.start, flex, dur]);
  const levels = useMemo(() => {
    const m: Record<string, Level | 'na'> = {};
    for (const c of opt.candidates) Object.assign(m, c.cellLevels);
    return m;
  }, [opt.candidates]);

  const x = useMemo(() => scaleBand<string>({ domain: hours, range: [0, Math.max(0, width)], paddingInner: 0.1, paddingOuter: 0 }), [hours, width]);
  const step = x.step();
  const bw = x.bandwidth();
  const frameX = (o: number) => (flex + o) * step - 4;
  const frameW = dur * step - (step - bw) + 8;
  const origX = frameX(0) + 4;
  const labelStep = Math.max(1, Math.ceil(40 / Math.max(1, step)));
  const inSelected = new Set(Array.from({ length: dur }, (_, i) => addMinutesLocal(selected.start, i * 60)));

  const firstMs = fromIstLocal(hours[0]!).getTime();
  const nowFrac = (now.getTime() - firstMs) / 3_600_000;
  const nowX = nowFrac >= 0 && nowFrac <= hours.length ? Math.min(hours.length * step - 1, nowFrac * step) : null;

  const brk = breakStart ? (() => {
    const key = `${breakStart.slice(0, 13)}:00`;
    const hx = x(key);
    if (hx === undefined) return null;
    return { x: hx + (bw * Number(breakStart.slice(14, 16))) / 60, w: Math.max(6, (bw * breakMinutes) / 60) };
  })() : null;

  const move = (wanted: number) => {
    const next = snapOffset(opt, Math.max(-flex, Math.min(flex, wanted)), offset);
    if (next !== offset) setOffset(next);
  };

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!movable) return;
    const k = e.key;
    let wanted: number | null = null;
    if (k === 'ArrowRight' || k === 'ArrowUp' || k === 'PageUp') wanted = offset + 1;
    if (k === 'ArrowLeft' || k === 'ArrowDown' || k === 'PageDown') wanted = offset - 1;
    if (k === 'Home') wanted = -flex;
    if (k === 'End') wanted = flex;
    if (wanted === null) return;
    e.preventDefault();
    if (k === 'Home' || k === 'End') {
      const ok = opt.candidates.filter((c) => c.isOriginal || c.eligible).map((c) => c.offsetHours);
      setOffset(k === 'Home' ? Math.min(...ok) : Math.max(...ok));
    } else move(wanted);
  }

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (!movable || width === 0) return;
    drag.current = { x: e.clientX, offset, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const delta = Math.round((e.clientX - d.x) / step);
    if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
    if (d.moved) move(d.offset + delta);
  }
  function onUp(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    // A tap outside the frame moves the window to reach that hour.
    const rect = e.currentTarget.getBoundingClientRect();
    const idx = Math.floor((e.clientX - rect.left) / step);
    const startIdx = flex + offset;
    if (idx < startIdx) move(idx - flex);
    else if (idx >= startIdx + dur) move(idx - dur + 1 - flex);
  }

  const valueText = offsetText(offset, t, selected, lang);
  return (
    <div className={`sw ${movable ? 'is-movable' : ''}`}>
      <div ref={ref} className="sw-plot" role="slider" tabIndex={movable ? 0 : -1}
        aria-label={t('swLabel')} aria-valuemin={-flex} aria-valuemax={flex} aria-valuenow={offset}
        aria-valuetext={valueText} aria-disabled={!movable || undefined}
        onKeyDown={onKey} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        onPointerCancel={() => { drag.current = null; }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true" focusable="false">
            <defs>
              <pattern id="sw-na" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="7" height="7" fill="var(--na-bg)" />
                <rect width="3" height="7" fill="var(--na-fg)" />
              </pattern>
            </defs>

            {/* original shift: dashed bracket above the strip */}
            {flex > 0 && (
              <g className="sw-orig">
                <path d={`M${origX} 18 V12 H${origX + dur * step - (step - bw)} V18`} fill="none" />
                <text x={origX} y={8} className="sw-orig-label">{t('original')}</text>
              </g>
            )}

            {hours.map((h) => {
              const lvl = levels[h] ?? 'na';
              return (
                <rect key={h} x={x(h)} y={CELL_TOP} width={bw} height={CELL_H} rx={6}
                  className={`sw-cell lv-${lvl} ${inSelected.has(h) ? 'in' : 'out'}`}
                  fill={lvl === 'na' ? 'url(#sw-na)' : undefined} />
              );
            })}

            {brk && <rect x={brk.x} y={CELL_TOP + CELL_H - 12} width={brk.w} height={8} rx={4} className="sw-break" />}

            {nowX !== null && (
              <g className="sw-now">
                <line x1={nowX} x2={nowX} y1={CELL_TOP - 6} y2={CELL_TOP + CELL_H + 4} />
                <circle cx={nowX} cy={CELL_TOP - 6} r={3} />
              </g>
            )}

            {/* the window itself */}
            <g className="sw-frame" style={{ transform: `translateX(${frameX(offset)}px)` }}>
              <rect x={0} y={CELL_TOP - 4} width={frameW} height={CELL_H + 8} rx={10} />
              {movable && <>
                <rect className="sw-grip" x={-3} y={CELL_TOP + CELL_H / 2 - 12} width={6} height={24} rx={3} />
                <rect className="sw-grip" x={frameW - 3} y={CELL_TOP + CELL_H / 2 - 12} width={6} height={24} rx={3} />
              </>}
            </g>

            {/* the suggested start, when it differs from the original: amber bracket below the strip */}
            {opt.recommended.offsetHours !== 0 && (() => {
              const rx = frameX(opt.recommended.offsetHours) + 4;
              const y = CELL_TOP + CELL_H + 10;
              return <path className="sw-rec" d={`M${rx} ${y - 4} V${y} H${rx + dur * step - (step - bw)} V${y - 4}`} fill="none" />;
            })()}

            {hours.map((h, i) => (i % labelStep === 0 ? (
              <text key={h} x={(x(h) ?? 0) + bw / 2} y={CELL_TOP + CELL_H + 34} textAnchor="middle" className="sw-tick">
                {fmtHour(Number(h.slice(11, 13)), lang)}
              </text>
            ) : null))}
          </svg>
        )}
      </div>
      <ul className="sw-legend" aria-hidden="true">
        <li><i className="lv-2" />{t('legendHigh')}</li>
        <li><i className="lv-1" />{t('legendWatch')}</li>
        <li><i className="lv-0" />{t('legendTypical')}</li>
        <li><i className="lv-na" />{t('legendNoData')}</li>
        {brk && <li><i className="brk" />{t('legendBreak')}</li>}
        {nowX !== null && <li><i className="now" />{t('legendNow')}</li>}
      </ul>
      {movable && <p className="sw-hint">{t('swHint')}</p>}
    </div>
  );
}
