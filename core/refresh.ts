/**
 * Scheduled forecast refresh (optional; EventBridge Scheduler → Lambda in AWS).
 * Refreshes each city's shared forecast cache so riders hit a warm cache instead of each
 * triggering upstream calls. Bounded: one lock per run, one retry per city, request timeouts,
 * and cities refreshed recently are skipped.
 */
import { CITIES } from './cities.js';
import { fetchForecast, UpstreamError, type FetchLike } from './openmeteo.js';
import type { Store } from './storage.js';
import type { CityId, ForecastBundle } from './types.js';

export interface RefreshDeps {
  store: Store;
  fetch: FetchLike;
  now?: () => Date;
  timeoutMs?: number;
  /** Skip a city whose cached forecast is younger than this. */
  minAgeMinutes?: number;
  /** How long a cached forecast may be served as "stale" (must match the API). */
  staleHours?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (e: Record<string, unknown>) => void;
}

export type CityRefresh = { city: CityId; status: 'refreshed' | 'skipped_fresh' | 'failed'; ageMin?: number; error?: string };

export async function refreshForecasts(deps: RefreshDeps): Promise<{ locked: boolean; results: CityRefresh[] }> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => {});
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const minAgeMs = (deps.minAgeMinutes ?? 10) * 60_000;
  const staleS = (deps.staleHours ?? 6) * 3600;

  // Prevent overlapping runs (e.g. a retried or duplicated schedule invocation).
  const gotLock = await deps.store.putIfAbsent('LOCK#refresh', { at: now().toISOString() }, 5 * 60);
  if (!gotLock) {
    log({ event: 'refresh_skipped', reason: 'another_run_in_progress' });
    return { locked: false, results: [] };
  }
  const results: CityRefresh[] = [];
  try {
    for (const city of Object.values(CITIES)) {
      const key = `FORECAST#${city.id}`;
      const cached = await deps.store.get<ForecastBundle>(key);
      const ageMs = cached ? now().getTime() - Date.parse(cached.value.fetchedAt) : Infinity;
      if (ageMs < minAgeMs) {
        results.push({ city: city.id, status: 'skipped_fresh', ageMin: Math.round(ageMs / 60000) });
        continue;
      }
      let lastErr = '';
      let done = false;
      for (let attempt = 1; attempt <= 2 && !done; attempt++) {
        try {
          const fresh = await fetchForecast(city, deps.fetch, { timeoutMs: deps.timeoutMs ?? 8000, now });
          await deps.store.put(key, fresh, staleS);
          results.push({ city: city.id, status: 'refreshed' });
          done = true;
        } catch (e) {
          lastErr = e instanceof UpstreamError ? e.kind : 'error';
          if (attempt === 1) await sleep(1000);
        }
      }
      if (!done) results.push({ city: city.id, status: 'failed', error: lastErr });
    }
  } finally {
    await deps.store.delete('LOCK#refresh');
  }
  for (const r of results) log({ event: 'forecast_refresh', ...r });
  return { locked: true, results };
}
