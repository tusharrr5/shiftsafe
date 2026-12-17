import { describe, expect, it } from 'vitest';
import { createApi, hashToken, type ApiRequest } from '../core/api';
import { MemoryStore } from '../core/storage';
import { fromIstLocal } from '../core/time';
import type { ForecastResponse } from '../core/types';
import { airBody, fakeFetch, never, weatherBody } from './helpers';

class Clock {
  constructor(public t: Date) {}
  now = () => this.t;
  advance(min: number) { this.t = new Date(this.t.getTime() + min * 60_000); }
}

class SpyStore extends MemoryStore {
  keys: string[] = [];
  override async put<T>(key: string, value: T, ttl: number) {
    this.keys.push(key);
    return super.put(key, value, ttl);
  }
}

const req = (method: string, path: string, query: Record<string, string> = {}, body?: unknown, token?: string): ApiRequest => ({
  method, path, query, headers: token ? { authorization: `Bearer ${token}` } : {},
  body: body === undefined ? null : JSON.stringify(body),
});

const q = (o: Record<string, string> = {}) => ({ city: 'ghaziabad', date: '2026-12-18', start: '6', hours: '8', ...o });

function setup(fetchImpl = fakeFetch({ weather: () => weatherBody(), air: () => airBody() })) {
  const clock = new Clock(fromIstLocal('2026-12-17T16:00'));
  const store = new SpyStore(clock.now);
  const api = createApi({ store, fetch: fetchImpl, now: clock.now, cacheMinutes: 20, staleHours: 6, upstreamTimeoutMs: 50 });
  return { api, clock, store, fetchImpl };
}

const parse = <T = ForecastResponse>(r: { body: string }) => JSON.parse(r.body) as T;

describe('forecast endpoint: freshness and honesty', () => {
  it('fetches live, then serves cache, then labels stale when refresh fails, then refuses', async () => {
    let fail = false;
    const f = fakeFetch({
      weather: () => { if (fail) throw new Error('down'); return weatherBody(); },
      air: () => { if (fail) throw new Error('down'); return airBody(); },
    });
    const { api, clock } = setup(f);

    const r1 = parse(await api(req('GET', '/api/forecast', q())));
    expect(r1.data.source).toBe('live');
    expect(r1.data.fetchedAt).toBe(clock.t.toISOString());
    expect(f.calls).toHaveLength(2);

    clock.advance(10);
    const r2 = parse(await api(req('GET', '/api/forecast', q())));
    expect(r2.data.source).toBe('cache');
    expect(f.calls).toHaveLength(2); // no extra upstream calls

    clock.advance(15);
    fail = true;
    const r3 = parse(await api(req('GET', '/api/forecast', q())));
    expect(r3.data.source).toBe('stale');
    expect(r3.data.fetchedAt).toBe(r1.data.fetchedAt); // original fetch time, not "now"
    expect(r3.data.notes.some((n) => n.startsWith('refresh_failed'))).toBe(true);

    clock.advance(6 * 60);
    const r4 = await api(req('GET', '/api/forecast', q()));
    expect(r4.status).toBe(503);
    expect(parse<{ error: string }>(r4).error).toBe('forecast_unavailable');
  });

  it('returns 503 (not made-up data) when the upstream times out and nothing is cached', async () => {
    const { api } = setup(fakeFetch({ weather: never, air: never }));
    const r = await api(req('GET', '/api/forecast', q()));
    expect(r.status).toBe(503);
  });

  it('keeps weather when only air quality fails, and says so', async () => {
    const { api } = setup(fakeFetch({ weather: () => weatherBody(), air: never }));
    const r = parse(await api(req('GET', '/api/forecast', q())));
    expect(r.data.source).toBe('live');
    expect(r.data.airAvailable).toBe(false);
    expect(r.data.notes).toContain('air_unavailable');
    expect(r.analysis.hours[0]!.point.usAqi).toBeNull();
    expect(r.analysis.hours[0]!.missing).toContain('air');
  });

  it('passes through per-hour nulls from Open-Meteo as missing', async () => {
    const { api } = setup(fakeFetch({
      weather: () => weatherBody((t) => (t === '2026-12-18T09:00' ? { visibility: null } : {})),
      air: () => airBody(),
    }));
    const r = parse(await api(req('GET', '/api/forecast', q())));
    const h = r.analysis.hours.find((x) => x.time === '2026-12-18T09:00')!;
    expect(h.missing).toEqual(['visibility']);
    expect(r.analysis.missingHours).toBe(1);
  });

  it('analyses an overnight shift across two IST dates from live data', async () => {
    const { api } = setup(fakeFetch({
      weather: () => weatherBody((t) => (t === '2026-12-19T02:00' ? { visibility: 120 } : {})),
      air: () => airBody(),
    }));
    const r = parse(await api(req('GET', '/api/forecast', q({ start: '22' }))));
    expect(r.analysis.shiftStart).toBe('2026-12-18T22:00');
    expect(r.analysis.shiftEnd).toBe('2026-12-19T06:00');
    expect(r.analysis.missingHours).toBe(0);
    expect(r.analysis.suggestion.start).toBe('2026-12-19T02:00');
  });

  it('marks simulated scenarios as simulated and never calls Open-Meteo for them', async () => {
    const { api, fetchImpl } = setup();
    const fog = parse(await api(req('GET', '/api/forecast', q({ scenario: 'fog' }))));
    expect(fog.data.source).toBe('simulated');
    expect(fog.data.notes).toContain('simulated');
    expect(fog.baseline?.start).toBeTruthy();
    expect(fog.analysis.suggestion.start).not.toBe(fog.baseline?.start);
    const gaps = parse(await api(req('GET', '/api/forecast', q({ scenario: 'gaps' }))));
    expect(gaps.data.source).toBe('simulated');
    expect(gaps.analysis.suggestion.note).toBe('insufficient_data');
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it.each([
    [{ city: 'mumbai' }, 'bad_city'],
    [{ scenario: 'sunny' }, 'bad_scenario'],
    [{ date: '2026-12-25' }, 'bad_shift'],
    [{ date: '2026-02-30' }, 'bad_shift'],
    [{ start: '24' }, 'bad_shift'],
    [{ hours: '13' }, 'bad_shift'],
    [{ breakMin: '20' }, 'bad_break'],
  ])('rejects %o with %s', async (over, code) => {
    const { api } = setup();
    const r = await api(req('GET', '/api/forecast', q(over as Record<string, string>)));
    expect(r.status).toBe(400);
    expect(parse<{ error: string }>(r).error).toBe(code);
  });
});

describe('anonymous sessions and saved plans', () => {
  const plan = {
    cityId: 'noida', scenario: 'live', shift: { date: '2026-12-18', startHour: 22, durationHours: 8 },
    breakStart: '2026-12-19T02:00', breakMinutes: 30,
  };

  it('saves and reads a plan, isolated per session, storing only token hashes', async () => {
    const { api, store } = setup();
    const a = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    const b = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const put = await api(req('PUT', '/api/plan', {}, plan, a));
    expect(put.status).toBe(200);
    expect(parse<{ plan: { breakStart: string } }>(await api(req('GET', '/api/plan', {}, undefined, a))).plan.breakStart)
      .toBe('2026-12-19T02:00');
    expect(parse<{ plan: unknown }>(await api(req('GET', '/api/plan', {}, undefined, b))).plan).toBeNull();

    expect(store.keys).toContain(`PLAN#${hashToken(a)}`);
    expect(store.keys.join()).not.toContain(a);

    await api(req('DELETE', '/api/plan', {}, undefined, a));
    expect(parse<{ plan: unknown }>(await api(req('GET', '/api/plan', {}, undefined, a))).plan).toBeNull();
  });

  it('rejects missing, malformed and unknown tokens', async () => {
    const { api } = setup();
    expect((await api(req('GET', '/api/plan'))).status).toBe(401);
    expect((await api(req('GET', '/api/plan', {}, undefined, 'short'))).status).toBe(401);
    expect((await api(req('GET', '/api/plan', {}, undefined, 'A'.repeat(43)))).status).toBe(401);
  });

  it('validates the plan body (break must be inside the shift)', async () => {
    const { api } = setup();
    const t = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    const bad = await api(req('PUT', '/api/plan', {}, { ...plan, breakStart: '2026-12-19T05:45' }, t));
    expect(bad.status).toBe(400);
    expect((await api(req('PUT', '/api/plan', {}, { ...plan, breakMinutes: 90 }, t))).status).toBe(400);
    expect((await api({ ...req('PUT', '/api/plan', {}, undefined, t), body: '{not json' })).status).toBe(400);
    expect((await api({ ...req('PUT', '/api/plan', {}, undefined, t), body: 'x'.repeat(17_000) })).status).toBe(413); // limit is 16 KiB (v2 plans carry a forecast snapshot)
  });

  it('expires plans after 7 days and sessions after 30', async () => {
    const { api, clock } = setup();
    const t = parse<{ token: string }>(await api(req('POST', '/api/session'))).token;
    await api(req('PUT', '/api/plan', {}, plan, t));
    clock.advance(7 * 24 * 60 + 1);
    expect(parse<{ plan: unknown }>(await api(req('GET', '/api/plan', {}, undefined, t))).plan).toBeNull();
    clock.advance(23 * 24 * 60);
    expect((await api(req('GET', '/api/plan', {}, undefined, t))).status).toBe(401);
  });
});

describe('routing', () => {
  it('health and 404', async () => {
    const { api } = setup();
    expect((await api(req('GET', '/api/health'))).status).toBe(200);
    expect((await api(req('GET', '/api/nope'))).status).toBe(404);
    expect((await api(req('POST', '/api/forecast'))).status).toBe(404);
  });
});
