import * as Dialog from '@radix-ui/react-dialog';
import { Clock3, CloudFog, CloudOff, FlaskConical, Moon, RefreshCcw, Sunrise, X } from 'lucide-react';
import type { Scenario } from '../../../core/types';
import type { MsgKey } from '../i18n';
import type { T } from '../lib/shared';

/** Clearly labelled, deterministic SIMULATED scenarios for demonstrations. */
export const DEMOS = [
  { id: 'normal', scenario: 'normal', startHour: 6, title: 'demoNormal', body: 'demoNormalBody', Icon: Sunrise },
  { id: 'fog', scenario: 'fog', startHour: 6, title: 'demoFog', body: 'demoFogBody', Icon: CloudFog },
  { id: 'update', scenario: 'fog', startHour: 6, title: 'demoUpdate', body: 'demoUpdateBody', Icon: RefreshCcw },
  // startHour is ignored: the app starts this shift two hours before the current hour.
  { id: 'active', scenario: 'active', startHour: 0, title: 'demoActive', body: 'demoActiveBody', Icon: Clock3 },
  { id: 'overnight', scenario: 'overnight', startHour: 22, title: 'demoOvernight', body: 'demoOvernightBody', Icon: Moon },
  { id: 'gaps', scenario: 'gaps', startHour: 6, title: 'demoGaps', body: 'demoGapsBody', Icon: CloudOff },
] as const satisfies readonly { id: string; scenario: Scenario; startHour: number; title: MsgKey; body: MsgKey; Icon: unknown }[];

export function DemoPicker({ t, active, onPick, onLive }: {
  t: T; active: Scenario; onPick: (id: (typeof DEMOS)[number]['id']) => void; onLive: () => void;
}) {
  const sim = active !== 'live';
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className={`hbtn hbtn-demo ${sim ? 'is-sim' : ''}`} aria-label={sim ? t('demoActiveLabel') : t('demoOpen')}>
          <FlaskConical size={17} aria-hidden />
          <span className="hbtn-text demo-text">{sim ? t('simulatedTag') : t('demoShort')}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog sheet">
          <div className="dialog-head">
            <Dialog.Title>{t('demoTitle')}</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label={t('close')}><X size={20} aria-hidden /></Dialog.Close>
          </div>
          <Dialog.Description className="muted small">{t('demoIntro')}</Dialog.Description>
          <ul className="demo-list">
            {DEMOS.map(({ id, title, body, Icon }) => (
              <li key={id}>
                <Dialog.Close asChild>
                  <button className="demo-item" onClick={() => onPick(id)}>
                    <span className="demo-icon" aria-hidden><Icon size={20} /></span>
                    <span className="demo-text-wrap">
                      <span className="demo-title">{t(title)}</span>
                      <span className="demo-body">{t(body)}</span>
                    </span>
                  </button>
                </Dialog.Close>
              </li>
            ))}
          </ul>
          <Dialog.Close asChild>
            <button className="btn btn-quiet btn-block" onClick={onLive} disabled={!sim}>{t('backToLive')}</button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
