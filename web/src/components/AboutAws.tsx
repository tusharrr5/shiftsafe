import * as Dialog from '@radix-ui/react-dialog';
import { CalendarClock, CloudSun, Database, Globe, Network, ScrollText, Smartphone, Zap, X } from 'lucide-react';
import type { MsgKey } from '../i18n';
import type { T } from '../lib/shared';

const FLOW: { Icon: typeof Globe; title: MsgKey; body: MsgKey }[] = [
  { Icon: Smartphone, title: 'awsPhone', body: 'awsPhoneBody' },
  { Icon: Globe, title: 'awsAmplify', body: 'awsAmplifyBody' },
  { Icon: Network, title: 'awsApi', body: 'awsApiBody' },
  { Icon: Zap, title: 'awsLambda', body: 'awsLambdaBody' },
  { Icon: Database, title: 'awsDynamo', body: 'awsDynamoBody' },
  { Icon: CloudSun, title: 'awsMeteo', body: 'awsMeteoBody' },
];

/** How ShiftSafe runs on AWS: what each service does, stated as built (region ap-south-1). */
export function AboutAws({ open, onOpenChange, t }: { open: boolean; onOpenChange: (o: boolean) => void; t: T }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog sheet about">
          <div className="dialog-head">
            <Dialog.Title>{t('aboutAws')}</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label={t('close')}><X size={20} aria-hidden /></Dialog.Close>
          </div>
          <Dialog.Description className="muted small">{t('awsIntro')}</Dialog.Description>
          <ol className="aws-flow">
            {FLOW.map(({ Icon, title, body }) => (
              <li key={title}>
                <span className="aws-icon" aria-hidden><Icon size={18} /></span>
                <span><strong>{t(title)}</strong><span className="small muted">{t(body)}</span></span>
              </li>
            ))}
          </ol>
          <ul className="aws-side">
            <li><CalendarClock size={16} aria-hidden /> {t('awsScheduler')}</li>
            <li><ScrollText size={16} aria-hidden /> {t('awsLogs')}</li>
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
