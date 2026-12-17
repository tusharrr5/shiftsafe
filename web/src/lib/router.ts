/**
 * Hash-based routes (#/, #/plan, #/compare, #/saved). Works on static hosting such as Amplify
 * without rewrite rules, keeps browser back/forward, and never reloads the page.
 */
import { useCallback, useEffect, useState } from 'react';

export const ROUTES = ['overview', 'plan', 'compare', 'saved'] as const;
export type Route = (typeof ROUTES)[number];

export function parseRoute(hash: string): Route {
  const seg = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return (ROUTES as readonly string[]).includes(seg) ? (seg as Route) : 'overview';
}

export const hrefFor = (r: Route) => (r === 'overview' ? '#/' : `#/${r}`);

export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(() => (typeof location === 'undefined' ? 'overview' : parseRoute(location.hash)));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((r: Route) => {
    if (parseRoute(location.hash) === r) {
      window.scrollTo({ top: 0 });
      return;
    }
    location.hash = hrefFor(r); // pushes a history entry; hashchange updates state
  }, []);
  // On every screen change: start at the top and move focus to the screen heading.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    const h = document.querySelector<HTMLElement>('main h1');
    h?.focus({ preventScroll: true });
  }, [route]);
  return [route, go];
}
