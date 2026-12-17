import { addMinutesLocal, toIstLocal } from '../../../core/time';
import type { ShiftSpec } from '../../../core/types';
import type { T } from '../App';
import { fmtTime } from '../format';
import type { Lang } from '../i18n';

export type SetupMode = 'fixed' | 'flexible' | 'working';

/** Start times for "Already working": the current hour back to the start of a shift this long. */
export function startedAtOptions(now: Date, durationHours: number): string[] {
  const hour = `${toIstLocal(now).slice(0, 13)}:00`;
  return Array.from({ length: Math.max(1, durationHours) }, (_, k) => addMinutesLocal(hour, -k * 60));
}

/**
 * One optional question instead of onboarding. Each answer just sets fields that stay editable
 * in Plan: Fixed → no flexibility; Flexible → ±2 h; Already working → a shift that started today.
 */
export function QuickSetup({ t, lang, now, mode, shift, onPick }: {
  t: T; lang: Lang; now: Date; mode: SetupMode; shift: ShiftSpec; onPick: (m: SetupMode, startedAt?: string) => void;
}) {
  const options = startedAtOptions(now, shift.durationHours);
  const currentStart = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
  const items: { id: SetupMode; title: 'qsFixed' | 'qsFlexible' | 'qsWorking'; body: 'qsFixedBody' | 'qsFlexibleBody' | 'qsWorkingBody' }[] = [
    { id: 'fixed', title: 'qsFixed', body: 'qsFixedBody' },
    { id: 'flexible', title: 'qsFlexible', body: 'qsFlexibleBody' },
    { id: 'working', title: 'qsWorking', body: 'qsWorkingBody' },
  ];
  const active = items.find((i) => i.id === mode)!;
  return (
    <div className="quick-setup" role="group" aria-labelledby="qs-title">
      <p className="qs-title" id="qs-title">{t('qsTitle')}</p>
      <div className="qs-options">
        {items.map((i) => (
          <button key={i.id} type="button" className="qs-option" aria-pressed={mode === i.id}
            aria-describedby={mode === i.id ? 'qs-body' : undefined}
            onClick={() => onPick(i.id, i.id === 'working' ? (options[1] ?? options[0]) : undefined)}>
            {t(i.title)}
          </button>
        ))}
      </div>
      {mode === 'working' ? (
        <label className="qs-started">
          <span>{t('qsStartedAt')}</span>
          <select value={options.includes(currentStart) ? currentStart : ''} onChange={(e) => onPick('working', e.target.value)}>
            {!options.includes(currentStart) && <option value="">—</option>}
            {options.map((o) => <option key={o} value={o}>{fmtTime(o, lang)}</option>)}
          </select>
        </label>
      ) : (
        <p className="qs-body" id="qs-body">{t(active.body)} · {t('qsHint')}</p>
      )}
    </div>
  );
}
