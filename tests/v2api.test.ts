import { describe, expect, it } from 'vitest';
import { createApi, validateSnapshot, type ApiRequest } from '../core/api';
import { refreshForecasts } from '../core/refresh';
import { MemoryStore } from '../core/storage';
import { fromIstLocal } from '../core/time';
import type { ForecastResponse, SavedPlan } from '../core/types';
import { airBody, fakeFetch, weatherBody } from './helpers';

const NOW = fromIstLocal('2026-12-17T16:00');
const req = (method: string, path: string, query: Record<string, string> = {}, body?: unknown, token?: string): ApiRequest => ({
  method, path, query, headers: token ? { authorization: `Bearer ${token}` } : {},
  body: body === undefined ? null : JSON.stringify(body),
});
const q = (o: Record<string, string> = {}) => ({ city: 'ghaziabad', date: '2026-12-18', start: '6', hours: '8', ...o });
const parse = <T = ForecastResponse>(r: { body: string }) => JSON.parse(r.body) as T;

function setup() {
  const store = new MemoryStore(() => NOW);
  const fetchImpl = fakeFetch({ weather: () => weatherBody(), air: () => airBody() });
  const logs: Record<string, unknown>[] = [];
  const api = createApi({ store, fetch: fetchImpl, now: () => NOW, cacheMinutes: 20, staleHours: 6, upstreamTimeoutMs: 50,
    log: (e) => logs.push(e) });
  return { api, store, fetchImpl, logs };
}

describe('forecast endpoint v2', () => {
  it('returns optimizer results and the points around the shift', async () => {
    const { api } = setup();
    const r = parse(await api(req('GET', '/api/forecast', q({ flex: '2' }))));
    expect(r.optimizer.candidates).toHaveLength(5);
    expect(r.points[0]!.time).toBe('2026-12-18T03:00');
    expect(r.points[r.points.length - 1]!.time).toBe('2026-12-18T16:00');
  });

  it('rejects half-hour or out-of-range flexibility', async () => {
    const { api } = setup();
    for (const flex of ['0.5', '4', '-1', 'x']) {
      const r = await api(req('GET', '/api/forecast', q({ flex })));
      expect(r.status, flex).toBe(400);
      expect(parse<{ error: string }>(r).error).toBe('bad_flex');
    }
  });

  it('demo scenarios never touch the live cache or upstream, and are labelled simulated', async () => {
    const { api, store, fetchImpl } = setup();
    for (const scenario of ['normal', 'fog', 'fog_update', 'gaps', 'overnight']) {
      const r = parse(await api(req('GET', '/api/forecast', q({ scenario, flex: '2' }))));
      expect(r.data.source).toBe('simulated');
      expect(r.scenario).toBe(scenario);
    }
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await store.get('FORECAST#ghaziabad')).toBeNull();
  });

  it('logs cache and optimizer events without tokens or personal data', async () => {
    const { api, logs } = setup();
    const token = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    await api(req('GET', '/api/forecast', q({ flex: '1' })));
    await api(req('GET', '/api/forecast', q({ flex: '1' })));
    await api(req('GET', '/api/plan', {}, undefined, token));
    const events = logs.map((l) => l.event);
    expect(events).toContain('forecast_cache');
    expect(events).toContain('optimizer');
    expect(logs.map((l) => l.status)).toContain('hit');
    expect(JSON.stringify(logs)).not.toContain(token);
  });
});

describe('v2 saved plans', () => {
  async function v2Plan(api: ReturnType<typeof createApi>) {
    const f = parse(await api(req('GET', '/api/forecast', q({ scenario: 'fog', flex: '2' }))));
    const rec = f.optimizer.recommended;
    const a = f.analysis;
    return {
      version: 2, cityId: 'ghaziabad', scenario: 'fog', shift: rec.shift, originalShift: f.analysis.shift, flexHours: 2,
      breakStart: rec.breakSuggestion.start, breakMinutes: 30,
      snapshot: {
        source: 'simulated', scenario: 'fog', fetchedAt: f.data.fetchedAt, suggestedBreakStart: a.suggestion.start,
        highConcernHours: 2,
        hours: a.hours.map((h) => ({ time: h.time, visibilityM: h.point.visibilityM, apparentC: h.point.apparentC,
          gustKmh: h.point.gustKmh, pm25: h.point.pm25, usAqi: h.point.usAqi })),
      },
    };
  }

  it('saves the moved shift with its original shift, flexibility and forecast snapshot', async () => {
    const { api } = setup();
    const token = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    const body = await v2Plan(api);
    expect((await api(req('PUT', '/api/plan', {}, body, token))).status).toBe(200);
    const plan = parse<{ plan: SavedPlan }>(await api(req('GET', '/api/plan', {}, undefined, token))).plan;
    expect(plan.version).toBe(2);
    expect(plan.shift.startHour).toBe(8);
    expect(plan.originalShift).toEqual({ date: '2026-12-18', startHour: 6, durationHours: 8 });
    expect(plan.snapshot?.hours).toHaveLength(8);
  });

  it('rejects a moved shift with different worked hours or an inconsistent snapshot', async () => {
    const { api } = setup();
    const token = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    const body = await v2Plan(api);
    const longer = { ...body, originalShift: { ...body.originalShift, durationHours: 6 } };
    expect((await api(req('PUT', '/api/plan', {}, longer, token))).status).toBe(400);
    const liar = { ...body, snapshot: { ...body.snapshot, source: 'live' } };
    expect((await api(req('PUT', '/api/plan', {}, liar, token))).status).toBe(400);
    expect((await api(req('PUT', '/api/plan', {}, { ...body, flexHours: 5 }, token))).status).toBe(400);
  });

  it('validateSnapshot bounds the stored data', () => {
    expect(validateSnapshot(undefined)).toBeNull();
    expect(typeof validateSnapshot({ source: 'live', scenario: 'live', fetchedAt: 'x', hours: [], suggestedBreakStart: null, highConcernHours: 0 })).toBe('string');
    expect(typeof validateSnapshot({ source: 'live', scenario: 'live', fetchedAt: '2026-12-17T10:00:00Z',
      hours: Array.from({ length: 13 }, () => ({})), suggestedBreakStart: null, highConcernHours: 0 })).toBe('string');
  });

  it('concurrent saves from two sessions stay isolated', async () => {
    const { api } = setup();
    const [a, b] = await Promise.all([api(req('POST', '/api/session')), api(req('POST', '/api/session'))]);
    const ta = parse<{ token: string }>(a).token;
    const tb = parse<{ token: string }>(b).token;
    const body = await v2Plan(api);
    await Promise.all([
      api(req('PUT', '/api/plan', {}, body, ta)),
      api(req('PUT', '/api/plan', {}, { ...body, breakMinutes: 15 }, tb)),
    ]);
    expect(parse<{ plan: SavedPlan }>(await api(req('GET', '/api/plan', {}, undefined, ta))).plan.breakMinutes).toBe(30);
    expect(parse<{ plan: SavedPlan }>(await api(req('GET', '/api/plan', {}, undefined, tb))).plan.breakMinutes).toBe(15);
  });
});

describe('scheduled refresh', () => {
  it('refreshes every city once, then skips fresh caches on the next run', async () => {
    const store = new MemoryStore(() => NOW);
    const f = fakeFetch({ weather: () => weatherBody(), air: () => airBody() });
    const first = await refreshForecasts({ store, fetch: f, now: () => NOW, sleep: async () => {} });
    expect(first.locked).toBe(true);
    expect(first.results.every((r) => r.status === 'refreshed')).toBe(true);
    const second = await refreshForecasts({ store, fetch: f, now: () => NOW, sleep: async () => {} });
    expect(second.results.every((r) => r.status === 'skipped_fresh')).toBe(true);
  });

  it('does not run twice at once (lock), and releases the lock afterwards', async () => {
    const store = new MemoryStore(() => NOW);
    await store.putIfAbsent('LOCK#refresh', { at: 'x' }, 300);
    const f = fakeFetch({ weather: () => weatherBody(), air: () => airBody() });
    const r = await refreshForecasts({ store, fetch: f, now: () => NOW });
    expect(r.locked).toBe(false);
    expect(f.calls).toHaveLength(0);
    await store.delete('LOCK#refresh');
    await refreshForecasts({ store, fetch: f, now: () => NOW, sleep: async () => {} });
    expect(await store.get('LOCK#refresh')).toBeNull();
  });

  it('retries once and reports failure without writing anything', async () => {
    const store = new MemoryStore(() => NOW);
    const f = fakeFetch({});
    const r = await refreshForecasts({ store, fetch: f, now: () => NOW, sleep: async () => {} });
    expect(r.results.every((x) => x.status === 'failed')).toBe(true);
    expect(f.calls.length).toBe(r.results.length * 2 * 2); // weather + air, two attempts per city
    expect(await store.get('FORECAST#ghaziabad')).toBeNull();
  });
});
