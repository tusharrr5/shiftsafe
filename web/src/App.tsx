import { lazy, Suspense, useState } from 'react';
import { Toaster } from 'sonner';
import { AboutAws } from './components/AboutAws';
import { BottomNav } from './components/BottomNav';
import { DemoPicker } from './components/DemoPicker';
import { Header } from './components/Header';
import { useMediaQuery } from './lib/hooks';
import { useRoute } from './lib/router';
import { useTheme } from './lib/theme';
import { Overview } from './screens/Overview';
import { PlanShift } from './screens/PlanShift';
import { Saved } from './screens/Saved';
import { usePlanner } from './state/usePlanner';

export type { PlanState, T } from './lib/shared';
export { dates } from './lib/shared';
export { sameShift } from './lib/planGuards';

// The Shift Window and its chart code load only when Compare is opened.
const Compare = lazy(() => import('./screens/Compare').then((m) => ({ default: m.Compare })));

/**
 * App shell: four focused screens behind URL-backed navigation (#/, #/plan, #/compare, #/saved).
 * State lives in usePlanner, so switching screens never refetches or loses a selection.
 */
export default function App() {
  const [route, go] = useRoute();
  const p = usePlanner(go);
  const [theme, setTheme] = useTheme();
  const [about, setAbout] = useState(false);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const { t, lang } = p;

  return (
    <div className="app">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLElement>('main h1')?.focus(); }}>{t('skip')}</a>
      <Header t={t} lang={lang} route={route} city={p.city} online={p.online} theme={theme} onTheme={setTheme}
        onLang={() => p.setLang(lang === 'en' ? 'hi' : 'en')} onCity={p.setCity} onAbout={() => setAbout(true)}
        demo={<DemoPicker t={t} active={p.scenario} onPick={p.applyDemo} onLive={() => p.setScenario('live')} />} />

      <main id="main" className="main" data-route={route}>
        {route === 'overview' && <Overview p={p} />}
        {route === 'plan' && <PlanShift p={p} go={go} />}
        {route === 'compare' && (
          <Suspense fallback={<div className="screen"><p className="muted">{t('loading')}</p></div>}>
            <Compare p={p} />
          </Suspense>
        )}
        {route === 'saved' && <Saved p={p} />}
      </main>

      <footer className="footer">
        <p className="disclaimer">{t('disclaimer')}</p>
        <p>{t('privacy')}</p>
        <p>
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{t('attributionWeather')}</a>
          {' · '}
          <a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noreferrer">{t('attributionAir')}</a>
          {' · '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">{t('licence')}</a>
        </p>
      </footer>

      <BottomNav t={t} route={route} hasPlan={!!p.savedPlan} />
      <AboutAws open={about} onOpenChange={setAbout} t={t} />
      <Toaster position={desktop ? 'bottom-right' : 'top-center'} closeButton
        toastOptions={{ className: 'toast' }} offset={desktop ? 24 : 72} />
    </div>
  );
}
