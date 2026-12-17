import { createHash, randomBytes } from 'node:crypto';
import { analyzeShift } from './analysis.js';
import { CITIES, isCityId } from './cities.js';
import { fetchForecast, UpstreamError, type FetchLike } from './openmeteo.js';
import { optimizeShift } from './optimizer.js';
import { simulateClear, simulateScenario } from './simulate.js';
import type { Store } from './storage.js';
import { addMinutesLocal, fromIstLocal, istDate, isValidDate, isValidLocal } from './time.js';
import type {
  CityId, FlexHours, ForecastBundle, ForecastResponse, ForecastSnapshot, ReplanDecision, SavedPlan, Scenario, ShiftSpec, SnapshotHour,
} from './types.js';
import { SCENARIOS } from './types.js';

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
const MAX_BODY = 16_384;
/** Points returned around the shift so the client can re-run what-if comparisons (max flexibility = 3 h). */
const WINDOW_HOURS = 3;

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

const numOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v));

/** Strict shape check for the forecast summary stored with a plan (bounded size). */
export function validateSnapshot(raw: unknown): ForecastSnapshot | null | string {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object') return 'must be an object';
  const s = raw as Record<string, unknown>;
  if (!['live', 'cache', 'stale', 'simulated'].includes(s.source as string)) return 'bad source';
  if (!SCENARIOS.includes(s.scenario as Scenario)) return 'bad scenario';
  if (typeof s.fetchedAt !== 'string' || Number.isNaN(Date.parse(s.fetchedAt))) return 'bad fetchedAt';
  if ((s.source === 'simulated') !== (s.scenario !== 'live')) return 'source and scenario disagree';
  if (!Array.isArray(s.hours) || s.hours.length > 12) return 'hours must be an array of at most 12';
  const hours: SnapshotHour[] = [];
  for (const h of s.hours as Record<string, unknown>[]) {
    if (!isValidLocal(h?.time)) return 'bad hour time';
    const keys = ['visibilityM', 'apparentC', 'gustKmh', 'pm25', 'usAqi'] as const;
    if (!keys.every((k) => numOrNull(h[k]))) return 'hour values must be numbers or null';
    hours.push({ time: h.time, visibilityM: h.visibilityM as number | null, apparentC: h.apparentC as number | null,
      gustKmh: h.gustKmh as number | null, pm25: h.pm25 as number | null, usAqi: h.usAqi as number | null });
  }
  if (s.suggestedBreakStart !== null && !isValidLocal(s.suggestedBreakStart)) return 'bad suggestedBreakStart';
  if (!Number.isInteger(s.highConcernHours) || (s.highConcernHours as number) < 0) return 'bad highConcernHours';
  return {
    source: s.source as ForecastSnapshot['source'], scenario: s.scenario as Scenario, fetchedAt: s.fetchedAt, hours,
    suggestedBreakStart: s.suggestedBreakStart as string | null, highConcernHours: s.highConcernHours as number,
  };
}

/**
 * A confirmed Replan decision. A reschedule must pause inside the shift, keep the same working
 * time, and finish no later than the original shift's end plus the rider's flexibility.
 */
export function validateReplan(
  raw: unknown, shift: ShiftSpec, originalShift: ShiftSpec, flex: number, at: Date,
): ReplanDecision | null | string {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object') return 'must be an object';
  const r = raw as Record<string, unknown>;
  // The decision time is the server's clock, not the client's.
  const decidedAt = at.toISOString();
  if (r.choice === 'adjust_break') return { decidedAt, choice: 'adjust_break' };
  if (r.choice !== 'reschedule') return 'choice must be adjust_break or reschedule';
  const start = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
  const end = addMinutesLocal(start, shift.durationHours * 60);
  const origEnd = addMinutesLocal(
    `${originalShift.date}T${String(originalShift.startHour).padStart(2, '0')}:00`, originalShift.durationHours * 60);
  const h = Number(r.pauseHours);
  if (!Number.isInteger(h) || h < 1 || h > 3 || h > flex) return 'pauseHours must be a whole number within the flexibility';
  if (!isValidLocal(r.pauseStart) || !r.pauseStart.endsWith(':00')) return 'pauseStart must be a whole hour (IST)';
  if (r.pauseStart <= start || r.pauseStart >= end) return 'pauseStart must be inside the shift, after it started';
  // The client (core/replan.ts) only offers pauses from the next full hour. The server does not
  // reject a pause that is now in the past, because a later re-save of the same plan (accepting a
  // forecast update) must keep the decision the rider already made.
  const resumeAt = addMinutesLocal(r.pauseStart, h * 60);
  const newEnd = addMinutesLocal(end, h * 60);
  if (r.resumeAt !== resumeAt || r.newEnd !== newEnd) return 'resumeAt/newEnd must keep the same working time';
  if (newEnd > addMinutesLocal(origEnd, flex * 60)) return 'finish is later than the flexibility allows';
  return { decidedAt, choice: 'reschedule', pauseStart: r.pauseStart, pauseHours: h, resumeAt, newEnd };
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function parseShift(q: Record<string, string | undefined>, now: Date, maxDayOffset = 1): ShiftSpec | string {
  const date = q.date;
  const startHour = Number(q.start);
  const durationHours = Number(q.hours);
  if (!isValidDate(date)) return 'date must be YYYY-MM-DD';
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) return 'start must be an hour 0-23';
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 12) return 'hours must be 1-12';
  // The forecast covers yesterday..today+2 (IST); allow shifts starting yesterday, today or tomorrow.
  const today = istDate(now);
  const offsets = Array.from({ length: maxDayOffset + 2 }, (_, i) => i - 1);
  const allowed = offsets.map((d) => istDate(new Date(fromIstLocal(`${today}T12:00`).getTime() + d * 86_400_000)));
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
    const ageMin = Number.isFinite(age) ? Math.round(age / 60000) : null;
    if (cached && age < cacheMs) {
      log({ event: 'forecast_cache', city: cityId, status: 'hit', ageMin });
      return { ...cached.value, source: 'cache' };
    }
    try {
      const fresh = await fetchForecast(CITIES[cityId], deps.fetch, { timeoutMs: deps.upstreamTimeoutMs, now });
      await deps.store.put(key, fresh, staleS);
      log({ event: 'forecast_cache', city: cityId, status: 'miss_fetched', previousAgeMin: ageMin, notes: fresh.notes });
      return fresh;
    } catch (e) {
      const kind = e instanceof UpstreamError ? e.kind : 'network';
      log({ event: 'upstream_failed', city: cityId, kind });
      if (cached) {
        log({ event: 'forecast_cache', city: cityId, status: 'stale_served', ageMin });
        return { ...cached.value, source: 'stale', notes: [...cached.value.notes, `refresh_failed_${kind}`] };
      }
      throw e;
    }
  }

  async function forecast(req: ApiRequest): Promise<ApiResponse> {
    const { city, scenario = 'live' } = req.query;
    if (!isCityId(city)) return error(400, 'bad_city', 'city must be ghaziabad, noida or delhi');
    if (!SCENARIOS.includes(scenario as Scenario)) return error(400, 'bad_scenario', `scenario must be one of ${SCENARIOS.join(', ')}`);
    // Saved plans may hold a shift moved past midnight into the day after tomorrow (forecast covers it).
    const shift = parseShift(req.query, now(), 2);
    if (typeof shift === 'string') return error(400, 'bad_shift', shift);
    const breakMinutes = Number(req.query.breakMin ?? 30);
    if (!BREAK_MINUTES.includes(breakMinutes)) return error(400, 'bad_break', 'breakMin must be 15, 30, 45 or 60');
    const flex = Number(req.query.flex ?? 0);
    if (![0, 1, 2, 3].includes(flex)) return error(400, 'bad_flex', 'flex must be 0, 1, 2 or 3 (whole hours)');

    const opts = { now: now(), breakMinutes };
    let bundle: ForecastBundle;
    let baseline: ForecastResponse['baseline'];
    const simulated = (points: ForecastBundle['points'], airAvailable: boolean, notes: string[]): ForecastBundle => ({
      cityId: city, points, fetchedAt: now().toISOString(), source: 'simulated',
      weatherAvailable: true, airAvailable, notes: ['simulated', ...notes],
    });

    if (scenario === 'fog' || scenario === 'fog_update') {
      // "Without fog" comparison: the same shift on the simulated normal morning.
      baseline = analyzeShift(simulateClear(shift, city), shift, opts).suggestion;
      bundle = simulated(simulateScenario(scenario, shift, city), true, scenario === 'fog_update' ? ['forecast_revision'] : []);
    } else if (scenario === 'gaps') {
      bundle = simulated(simulateScenario('gaps', shift, city), false, ['air_unavailable', 'visibility_gaps']);
    } else if (scenario === 'normal' || scenario === 'overnight' || scenario === 'active') {
      bundle = simulated(simulateScenario(scenario, shift, city), true, []);
    } else {
      try {
        bundle = await liveBundle(city);
      } catch {
        return error(503, 'forecast_unavailable',
          'Could not reach Open-Meteo and no recent forecast is stored. Nothing is shown rather than guessing.');
      }
    }

    const { points, ...data } = bundle;
    const t0 = Date.now();
    const optimizer = optimizeShift(points, shift, { ...opts, flexHours: flex as FlexHours });
    log({ event: 'optimizer', city, scenario, flex, candidates: optimizer.candidates.length,
      eligible: optimizer.candidates.filter((c) => c.eligible).length, result: optimizer.explanation.code,
      offset: optimizer.recommended.offsetHours, ms: Date.now() - t0 });
    const start = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
    const from = addMinutesLocal(start, -WINDOW_HOURS * 60);
    const to = addMinutesLocal(start, (shift.durationHours + WINDOW_HOURS) * 60);
    const body: ForecastResponse = {
      city: { id: city, name: CITIES[city].name, nameHi: CITIES[city].nameHi },
      scenario: scenario as Scenario,
      data,
      analysis: analyzeShift(points, shift, opts),
      ...(baseline ? { baseline } : {}),
      points: points.filter((p) => p.time >= from && p.time < to),
      optimizer,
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
    // A shift moved by the optimizer may start up to 3 h past midnight on the day after tomorrow.
    const shift = parseShift({ date: s?.date as string, start: String(s?.startHour), hours: String(s?.durationHours) }, now(), 2);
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
    const plan: SavedPlan = {
      cityId: b.cityId, scenario: b.scenario as Scenario, shift, breakStart: b.breakStart,
      breakMinutes: Number(b.breakMinutes), savedAt: now().toISOString(),
    };
    if (b.version === undefined) return plan; // v1 client: keep the v1 shape
    if (b.version !== 2) return 'version must be 2';
    const o = b.originalShift as Record<string, unknown> | undefined;
    const originalShift = o
      ? parseShift({ date: o.date as string, start: String(o.startHour), hours: String(o.durationHours) }, now())
      : shift;
    if (typeof originalShift === 'string') return `originalShift: ${originalShift}`;
    if (originalShift.durationHours !== shift.durationHours) return 'a moved shift must keep the same length';
    const flex = Number(b.flexHours ?? 0);
    if (![0, 1, 2, 3].includes(flex)) return 'flexHours must be 0-3';
    const snapshot = validateSnapshot(b.snapshot);
    if (typeof snapshot === 'string') return `snapshot: ${snapshot}`;
    const replan = validateReplan(b.replan, shift, originalShift, flex, now());
    if (typeof replan === 'string') return `replan: ${replan}`;
    return {
      ...plan, version: 2, originalShift, flexHours: flex as FlexHours,
      ...(snapshot ? { snapshot } : {}), ...(replan ? { replan } : {}),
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
