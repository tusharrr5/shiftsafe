import { Bookmark, GitCompareArrows, House, SlidersHorizontal } from 'lucide-react';
import type { MsgKey } from '../i18n';
import { hrefFor, type Route } from '../lib/router';
import type { T } from '../lib/shared';

export const NAV_ITEMS: { id: Route; label: MsgKey; Icon: typeof House }[] = [
  { id: 'overview', label: 'navOverview', Icon: House },
  { id: 'plan', label: 'navPlan', Icon: SlidersHorizontal },
  { id: 'compare', label: 'navCompare', Icon: GitCompareArrows },
  { id: 'saved', label: 'navSaved', Icon: Bookmark },
];

/** Phone navigation: four destinations, thumb-reachable, above the home indicator. */
export function BottomNav({ t, route, hasPlan }: { t: T; route: Route; hasPlan: boolean }) {
  return (
    <nav className="bottom-nav" aria-label={t('navLabel')}>
      {NAV_ITEMS.map(({ id, label, Icon }) => (
        <a key={id} href={hrefFor(id)} aria-current={route === id ? 'page' : undefined}>
          <Icon size={22} aria-hidden fill={id === 'saved' && hasPlan ? 'currentColor' : 'none'} strokeWidth={route === id ? 2.4 : 2} />
          <span>{t(label)}</span>
        </a>
      ))}
    </nav>
  );
}
