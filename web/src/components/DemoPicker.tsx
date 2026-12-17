import * as Dialog from '@radix-ui/react-dialog';
import { FlaskConical, X } from 'lucide-react';
import type { Scenario } from '../../../core/types';
import type { T } from '../App';
import type { MsgKey } from '../i18n';

/** Clearly labelled, deterministic SIMULATED scenarios for demonstrations. */
export const DEMOS = [
  { id: 'normal', scenario: 'normal', startHour: 6, title: 'demoNormal', body: 'demoNormalBody' },
  { id: 'fog', scenario: 'fog', startHour: 6, title: 'demoFog', body: 'demoFogBody' },
  { id: 'update', scenario: 'fog', startHour: 6, title: 'demoUpdate', body: 'demoUpdateBody' },
  { id: 'gaps', scenario: 'gaps', startHour: 6, title: 'demoGaps', body: 'demoGapsBody' },
  { id: 'overnight', scenario: 'overnight', startHour: 22, title: 'demoOvernight', body: 'demoOvernightBody' },
  // startHour is ignored: the app starts this shift two hours before the current hour.
  { id: 'active', scenario: 'active', startHour: 0, title: 'demoActive', body: 'demoActiveBody' },
] as const satisfies readonly { id: string; scenario: Scenario; startHour: number; title: MsgKey; body: MsgKey }[];

export function DemoPicker({ t, active, onPick, onLive }: {
  t: T; active: Scenario; onPick: (id: (typeof DEMOS)[number]['id']) => void; onLive: () => void;
}) {
  const sim = active !== 'live';
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className={`chip chip-demo ${sim ? 'chip-sim' : ''}`} aria-label={sim ? t('demoActiveLabel') : t('demoOpen')}
          title={sim ? t('simulatedTag') : t('demoShort')}>
          <FlaskConical size={16} aria-hidden />
          <span className="chip-label">{sim ? t('simulatedTag') : t('demoShort')}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <div className="dialog-head">
            <Dialog.Title>{t('demoTitle')}</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label={t('close')}><X size={20} aria-hidden /></Dialog.Close>
          </div>
          <Dialog.Description className="muted">{t('demoIntro')}</Dialog.Description>
          <ul className="demo-list">
            {DEMOS.map((d) => (
              <li key={d.id}>
                <Dialog.Close asChild>
                  <button className="demo-item" onClick={() => onPick(d.id)}>
                    <span className="demo-title">{t(d.title)} <span className="tag">{t('simulatedTag')}</span></span>
                    <span className="demo-body">{t(d.body)}</span>
                  </button>
                </Dialog.Close>
              </li>
            ))}
          </ul>
          <Dialog.Close asChild>
            <button className="btn btn-secondary btn-block" onClick={onLive} disabled={!sim}>{t('backToLive')}</button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
