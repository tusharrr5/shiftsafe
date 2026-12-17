import { createHash, randomBytes } from 'node:crypto';
import { analyzeShift } from './analysis.js';
import { CITIES, isCityId } from './cities.js';
import { fetchForecast, UpstreamError, type FetchLike } from './openmeteo.js';
import { simulateClear, simulateFog, simulateGaps } from './simulate.js';
import type { Store } from './storage.js';
import { addMinutesLocal, fromIstLocal, istDate, isValidDate, isValidLocal } from './time.js';
import type { CityId, ForecastBundle, ForecastResponse, SavedPlan, Scenario, ShiftSpec } from './types.js';

/** Transport-neutral request/response, adapted from API Gateway (Lambda) or node:http (local). */
export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  /** Lower-cased header names. */
  headers: Record<string, string | undefined>;
  body: string | null;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface ApiDeps {
  store: Store;
  fetch: FetchLike;
  now?: () => Date;
  /** A cached forecast younger than this is reused without calling Open-Meteo. */
  cacheMinutes?: number;
  /** A cached forecast older than this is never shown, even as stale. */
  staleHours?: number;
  upstreamTimeoutMs?: number;
  storageName?: string;
  log?: (entry: Record<string, unknown>) => void;
}

const SESSION_TTL_S = 30 * 24 * 3600;
const PLAN_TTL_S = 7 * 24 * 3600;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const BREAK_MINUTES = [15, 30, 45, 60];
const SCENARIOS: Scenario[] = ['live', 'fog', 'gaps'];
const MAX_BODY = 4096;

const json = (status: number, body: unknown): ApiResponse => ({
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  },
  body: JSON.stringify(body),
});

const error = (status: number, code: string, message: string) => json(status, { error: code, message });

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function parseShift(q: Record<string, string | undefined>, now: Date): ShiftSpec | string {
  const date = q.date;
  const startHour = Number(q.start);
  const durationHours = Number(q.hours);
  if (!isValidDate(date)) return 'date must be YYYY-MM-DD';
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) return 'start must be an hour 0-23';
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 12) return 'hours must be 1-12';
  // The forecast covers yesterday..today+2 (IST); allow shifts starting yesterday, today or tomorrow.
  const today = istDate(now);
  const allowed = [-1, 0, 1].map((d) => istDate(new Date(fromIstLocal(`${today}T12:00`).getTime() + d * 86_400_000)));
  if (!allowed.includes(date)) return `date must be one of ${allowed.join(', ')}`;
  return { date, startHour, durationHours };
}

function bearer(req: ApiRequest): string | null {
  const h = req.headers.authorization ?? '';
  const m = /^Bearer (.+)$/.exec(h);
  return m && TOKEN_RE.test(m[1]!) ? m[1]! : null;
}

export function createApi(deps: ApiDeps) {
  const now = deps.now ?? (() => new Date());
  const cacheMs = (deps.cacheMinutes ?? 20) * 60_000;
  const staleS = (deps.staleHours ?? 6) * 3600;
  const log = deps.log ?? (() => {});

  async function liveBundle(cityId: CityId): Promise<ForecastBundle> {
    const key = `FORECAST#${cityId}`;
    const cached = await deps.store.get<ForecastBundle>(key);
    const age = cached ? now().getTime() - new Date(cached.value.fetchedAt).getTime() : Infinity;
    if (cached && age < cacheMs) return { ...cached.value, source: 'cache' };
    try {
      const fresh = await fetchForecast(CITIES[cityId], deps.fetch, { timeoutMs: deps.upstreamTimeoutMs, now });
      await deps.store.put(key, fresh, staleS);
      return fresh;
    } catch (e) {
      const kind = e instanceof UpstreamError ? e.kind : 'network';
      log({ event: 'upstream_failed', city: cityId, kind });
      if (cached) {
        return { ...cached.value, source: 'stale', notes: [...cached.value.notes, `refresh_failed_${kind}`] };
      }
      throw e;
    }
  }

  async function forecast(req: ApiRequest): Promise<ApiResponse> {
    const { city, scenario = 'live' } = req.query;
    if (!isCityId(city)) return error(400, 'bad_city', 'city must be ghaziabad, noida or delhi');
    if (!SCENARIOS.includes(scenario as Scenario)) return error(400, 'bad_scenario', 'scenario must be live, fog or gaps');
    const shift = parseShift(req.query, now());
    if (typeof shift === 'string') return error(400, 'bad_shift', shift);
    const breakMinutes = Number(req.query.breakMin ?? 30);
    if (!BREAK_MINUTES.includes(breakMinutes)) return error(400, 'bad_break', 'breakMin must be 15, 30, 45 or 60');

    const opts = { now: now(), breakMinutes };
    let bundle: ForecastBundle;
    let baseline: ForecastResponse['baseline'];
    const simulated = (points: ForecastBundle['points'], airAvailable: boolean, notes: string[]): ForecastBundle => ({
      cityId: city, points, fetchedAt: now().toISOString(), source: 'simulated',
      weatherAvailable: true, airAvailable, notes: ['simulated', ...notes],
    });

    if (scenario === 'fog') {
      const clear = analyzeShift(simulateClear(shift, city), shift, opts);
      baseline = clear.suggestion;
      bundle = simulated(simulateFog(shift, city, clear.suggestion.start), true, []);
    } else if (scenario === 'gaps') {
      bundle = simulated(simulateGaps(shift, city), false, ['air_unavailable', 'visibility_gaps']);
    } else {
      try {
        bundle = await liveBundle(city);
      } catch {
        return error(503, 'forecast_unavailable',
          'Could not reach Open-Meteo and no recent forecast is stored. Nothing is shown rather than guessing.');
      }
    }

    const { points, ...data } = bundle;
    const body: ForecastResponse = {
      city: { id: city, name: CITIES[city].name, nameHi: CITIES[city].nameHi },
      scenario: scenario as Scenario,
      data,
      analysis: analyzeShift(points, shift, opts),
      ...(baseline ? { baseline } : {}),
      generatedAt: now().toISOString(),
    };
    return json(200, body);
  }

  async function createSession(): Promise<ApiResponse> {
    const token = randomBytes(32).toString('base64url');
    await deps.store.put(`SESSION#${hashToken(token)}`, { createdAt: now().toISOString() }, SESSION_TTL_S);
    return json(201, { token, expiresInDays: SESSION_TTL_S / 86400 });
  }

  async function sessionKey(req: ApiRequest): Promise<string | null> {
    const token = bearer(req);
    if (!token) return null;
    const h = hashToken(token);
    return (await deps.store.get(`SESSION#${h}`)) ? h : null;
  }

  function validatePlan(raw: unknown): SavedPlan | string {
    if (!raw || typeof raw !== 'object') return 'body must be a JSON object';
    const b = raw as Record<string, unknown>;
    if (!isCityId(b.cityId)) return 'bad cityId';
    if (!SCENARIOS.includes(b.scenario as Scenario)) return 'bad scenario';
    const s = b.shift as Record<string, unknown> | undefined;
    const shift = parseShift({ date: s?.date as string, start: String(s?.startHour), hours: String(s?.durationHours) }, now());
    if (typeof shift === 'string') return shift;
    if (!isValidLocal(b.breakStart)) return 'breakStart must be YYYY-MM-DDTHH:MM (IST)';
    if (!BREAK_MINUTES.includes(Number(b.breakMinutes))) return 'breakMinutes must be 15, 30, 45 or 60';
    const shiftStart = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
    const shiftEnd = addMinutesLocal(shiftStart, shift.durationHours * 60);
    const bs = fromIstLocal(b.breakStart).getTime();
    const be = bs + Number(b.breakMinutes) * 60_000;
    if (bs < fromIstLocal(shiftStart).getTime() || be > fromIstLocal(shiftEnd).getTime()) {
      return 'break must be inside the shift';
    }
    return {
      cityId: b.cityId, scenario: b.scenario as Scenario, shift, breakStart: b.breakStart,
      breakMinutes: Number(b.breakMinutes), savedAt: now().toISOString(),
    };
  }

  async function plan(req: ApiRequest): Promise<ApiResponse> {
    const key = await sessionKey(req);
    if (!key) return error(401, 'no_session', 'Missing or unknown anonymous session token');
    const planKey = `PLAN#${key}`;
    if (req.method === 'GET') {
      const item = await deps.store.get<SavedPlan>(planKey);
      return json(200, { plan: item?.value ?? null });
    }
    if (req.method === 'DELETE') {
      await deps.store.delete(planKey);
      return json(200, { plan: null });
    }
    if ((req.body?.length ?? 0) > MAX_BODY) return error(413, 'too_large', 'Body too large');
    let raw: unknown;
    try {
      raw = JSON.parse(req.body ?? '');
    } catch {
      return error(400, 'bad_json', 'Body must be JSON');
    }
    const p = validatePlan(raw);
    if (typeof p === 'string') return error(400, 'bad_plan', p);
    await deps.store.put(planKey, p, PLAN_TTL_S);
    return json(200, { plan: p });
  }

  async function route(req: ApiRequest): Promise<ApiResponse> {
    const path = req.path.replace(/\/+$/, '');
    const m = req.method.toUpperCase();
    if (path === '/api/health' && m === 'GET') {
      return json(200, { ok: true, storage: deps.storageName ?? 'unknown', time: now().toISOString() });
    }
    if (path === '/api/forecast' && m === 'GET') return forecast(req);
    if (path === '/api/session' && m === 'POST') return createSession();
    if (path === '/api/plan' && ['GET', 'PUT', 'DELETE'].includes(m)) return plan({ ...req, method: m });
    return error(404, 'not_found', 'Route not found');
  }

  return async function handle(req: ApiRequest): Promise<ApiResponse> {
    const started = Date.now();
    let res: ApiResponse;
    try {
      res = await route(req);
    } catch (e) {
      log({ event: 'error', message: e instanceof Error ? e.message : String(e) });
      res = error(500, 'internal', 'Unexpected error');
    }
    // Never log tokens, bodies or IPs.
    log({ event: 'request', method: req.method, path: req.path, status: res.status, ms: Date.now() - started,
      city: req.query.city, scenario: req.query.scenario });
    return res;
  };
}
