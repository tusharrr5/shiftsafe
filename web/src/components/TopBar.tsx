import { Bookmark, CloudOff, Languages, MapPin } from 'lucide-react';
import type { ReactNode } from 'react';
import { CITIES } from '../../../core/cities';
import type { CityId } from '../../../core/types';
import type { T } from '../App';
import type { Lang } from '../i18n';
import { Logo } from './Logo';

export function TopBar(p: {
  lang: Lang; t: T; city: CityId; online: boolean; hasPlan: boolean; demo: ReactNode;
  onLang: () => void; onCity: () => void; onSaved: () => void;
}) {
  const { t, lang } = p;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <Logo />
          <div className="brand-text">
            <span className="brand-name">ShiftSafe</span>
            <span className="brand-tag">{t('tagline')}</span>
          </div>
        </div>
        <div className="topbar-actions">
          {!p.online && (
            <span className="chip chip-offline" role="status"><CloudOff size={16} aria-hidden /> {t('offline')}</span>
          )}
          <button className="chip" onClick={p.onCity} aria-label={t('changeCity', { city: lang === 'hi' ? CITIES[p.city].nameHi : CITIES[p.city].name })}>
            <MapPin size={16} aria-hidden />
            <span>{lang === 'hi' ? CITIES[p.city].nameHi : CITIES[p.city].name}</span>
          </button>
          {p.demo}
          <button className="icon-btn hide-mobile" onClick={p.onSaved} aria-label={t('navSaved')} title={t('navSaved')}>
            <Bookmark size={20} aria-hidden fill={p.hasPlan ? 'currentColor' : 'none'} />
          </button>
          <button className="lang-btn" onClick={p.onLang} lang={lang === 'en' ? 'hi' : 'en'}>
            <Languages size={16} aria-hidden className="hide-narrow" />
            <span>{t('langToggle')}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
