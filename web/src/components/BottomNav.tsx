import { Bookmark, CalendarClock, GitCompareArrows, SlidersHorizontal } from 'lucide-react';
import type { T } from '../App';

export type Tab = 'shift' | 'plan' | 'compare' | 'saved';

export function BottomNav({ t, tab, setTab, hasPlan }: { t: T; tab: Tab; setTab: (t: Tab) => void; hasPlan: boolean }) {
  const items: { id: Tab; label: string; icon: JSX.Element }[] = [
    { id: 'shift', label: t('navShift'), icon: <CalendarClock size={22} aria-hidden /> },
    { id: 'plan', label: t('navPlan'), icon: <SlidersHorizontal size={22} aria-hidden /> },
    { id: 'compare', label: t('navCompare'), icon: <GitCompareArrows size={22} aria-hidden /> },
    { id: 'saved', label: t('navSaved'), icon: <Bookmark size={22} aria-hidden fill={hasPlan ? 'currentColor' : 'none'} /> },
  ];
  return (
    <nav className="bottom-nav" aria-label={t('navLabel')}>
      {items.map((i) => (
        <button key={i.id} className={tab === i.id ? 'active' : ''} aria-current={tab === i.id ? 'page' : undefined}
          onClick={() => { setTab(i.id); window.scrollTo({ top: 0 }); }}>
          {i.icon}
          <span>{i.label}</span>
        </button>
      ))}
    </nav>
  );
}
