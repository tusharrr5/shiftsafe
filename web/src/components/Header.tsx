import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, CloudOff, Languages, MapPin, Monitor, Moon, MoreHorizontal, Server, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { CITIES } from '../../../core/cities';
import type { CityId } from '../../../core/types';
import type { Lang } from '../i18n';
import { hrefFor, type Route } from '../lib/router';
import type { T } from '../lib/shared';
import type { ThemePref } from '../lib/theme';
import { NAV_ITEMS } from './BottomNav';
import { Logo } from './Logo';

const CITY_IDS: CityId[] = ['ghaziabad', 'noida', 'delhi'];

export function Header(p: {
  t: T; lang: Lang; route: Route; city: CityId; online: boolean; demo: ReactNode; theme: ThemePref;
  onLang: () => void; onCity: (c: CityId) => void; onTheme: (t: ThemePref) => void; onAbout: () => void;
}) {
  const { t, lang } = p;
  const cityName = (c: CityId) => (lang === 'hi' ? CITIES[c].nameHi : CITIES[c].name);
  return (
    <header className="header">
      <div className="header-inner">
        <a className="brand" href={hrefFor('overview')} aria-label={t('brandHome')}>
          <Logo size={32} />
          <span className="brand-name">ShiftSafe</span>
        </a>

        <nav className="top-nav" aria-label={t('navLabel')}>
          {NAV_ITEMS.map((i) => (
            <a key={i.id} href={hrefFor(i.id)} aria-current={p.route === i.id ? 'page' : undefined}>{t(i.label)}</a>
          ))}
        </nav>

        <div className="header-actions">
          {!p.online && (
            <span className="pill pill-offline" role="status"><CloudOff size={15} aria-hidden /> <span className="pill-text">{t('offline')}</span></span>
          )}
          <Menu.Root>
            <Menu.Trigger asChild>
              <button className="hbtn" aria-label={t('changeCity', { city: cityName(p.city) })}>
                <MapPin size={17} aria-hidden /><span className="hbtn-text city-text">{cityName(p.city)}</span>
              </button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="menu" align="end" sideOffset={8}>
                <Menu.Label className="menu-label">{t('cityTitle')}</Menu.Label>
                <Menu.RadioGroup value={p.city} onValueChange={(v) => p.onCity(v as CityId)}>
                  {CITY_IDS.map((c) => (
                    <Menu.RadioItem key={c} value={c} className="menu-item">
                      {cityName(c)}
                      <Menu.ItemIndicator className="menu-check"><Check size={16} aria-hidden /></Menu.ItemIndicator>
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>

          {p.demo}

          <button className="hbtn" onClick={p.onLang} lang={lang === 'en' ? 'hi' : 'en'} aria-label={t('langSwitchLabel')}>
            <Languages size={17} aria-hidden className="hide-xs" /><span className="hbtn-text">{t('langToggle')}</span>
          </button>

          <Menu.Root>
            <Menu.Trigger asChild>
              <button className="hbtn hbtn-icon" aria-label={t('moreMenu')}><MoreHorizontal size={20} aria-hidden /></button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="menu" align="end" sideOffset={8}>
                <Menu.Label className="menu-label">{t('appearance')}</Menu.Label>
                <Menu.RadioGroup value={p.theme} onValueChange={(v) => p.onTheme(v as ThemePref)}>
                  {([['system', Monitor, 'themeSystem'], ['light', Sun, 'themeLight'], ['dark', Moon, 'themeDark']] as const).map(([v, Icon, k]) => (
                    <Menu.RadioItem key={v} value={v} className="menu-item">
                      <Icon size={16} aria-hidden /> {t(k)}
                      <Menu.ItemIndicator className="menu-check"><Check size={16} aria-hidden /></Menu.ItemIndicator>
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
                <Menu.Separator className="menu-sep" />
                <Menu.Item className="menu-item" onSelect={p.onAbout}><Server size={16} aria-hidden /> {t('aboutAws')}</Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </div>
    </header>
  );
}
