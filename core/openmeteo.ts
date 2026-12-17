import type { City } from './cities.js';
import type { ForecastBundle, HourPoint } from './types.js';

/**
 * Open-Meteo clients (free, no API key; non-commercial use; CC BY 4.0).
 * Weather: https://open-meteo.com/en/docs   Air quality (CAMS): https://open-meteo.com/en/docs/air-quality-api
 */
export const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
export const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export class UpstreamError extends Error {
  constructor(message: string, readonly kind: 'timeout' | 'http' | 'parse' | 'network') {
    super(message);
  }
}

export function weatherUrl(city: City): string {
  const p = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    hourly: 'temperature_2m,apparent_temperature,visibility,wind_speed_10m,wind_gusts_10m,relative_humidity_2m',
    timezone: 'Asia/Kolkata',
    past_days: '1',
    forecast_days: '3',
  });
  return `${WEATHER_URL}?${p}`;
}

export function airUrl(city: City): string {
  const p = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    hourly: 'pm2_5,pm10,us_aqi',
    timezone: 'Asia/Kolkata',
    past_days: '1',
    forecast_days: '3',
  });
  return `${AIR_URL}?${p}`;
}

export async function fetchJson(fetchImpl: FetchLike, url: string, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new UpstreamError(`HTTP ${res.status}`, 'http');
    try {
      return await res.json();
    } catch {
      throw new UpstreamError('Invalid JSON', 'parse');
    }
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    if (timedOut) throw new UpstreamError(`Timed out after ${timeoutMs} ms`, 'timeout');
    throw new UpstreamError(e instanceof Error ? e.message : 'Network error', 'network');
  } finally {
    clearTimeout(timer);
  }
}

type Series = Record<string, (number | null)[] | undefined> & { time?: string[] };

function hourlyOf(body: unknown): Series {
  const h = (body as { hourly?: unknown })?.hourly;
  if (!h || typeof h !== 'object' || !Array.isArray((h as Series).time)) {
    throw new UpstreamError('Response has no hourly.time array', 'parse');
  }
  return h as Series;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Merge weather + air series by IST timestamp. Either side may be absent (null). */
export function mergeHourly(weatherBody: unknown | null, airBody: unknown | null): HourPoint[] {
  const byTime = new Map<string, HourPoint>();
  const blank = (time: string): HourPoint => ({
    time, temperatureC: null, apparentC: null, visibilityM: null, windKmh: null, gustKmh: null,
    humidityPct: null, pm25: null, pm10: null, usAqi: null,
  });
  const get = (t: string) => {
    let p = byTime.get(t);
    if (!p) byTime.set(t, (p = blank(t)));
    return p;
  };
  if (weatherBody) {
    const h = hourlyOf(weatherBody);
    h.time!.forEach((t, i) => {
      const p = get(t);
      p.temperatureC = num(h.temperature_2m?.[i]);
      p.apparentC = num(h.apparent_temperature?.[i]);
      p.visibilityM = num(h.visibility?.[i]);
      p.windKmh = num(h.wind_speed_10m?.[i]);
      p.gustKmh = num(h.wind_gusts_10m?.[i]);
      p.humidityPct = num(h.relative_humidity_2m?.[i]);
    });
  }
  if (airBody) {
    const h = hourlyOf(airBody);
    h.time!.forEach((t, i) => {
      const p = get(t);
      p.pm25 = num(h.pm2_5?.[i]);
      p.pm10 = num(h.pm10?.[i]);
      p.usAqi = num(h.us_aqi?.[i]);
    });
  }
  return [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * Fetch weather and air quality in parallel. Partial success is returned honestly
 * (with a note); total failure throws so the caller can fall back to a labelled stale cache.
 */
export async function fetchForecast(
  city: City,
  fetchImpl: FetchLike,
  opts: { timeoutMs?: number; now?: () => Date } = {},
): Promise<ForecastBundle> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const now = opts.now ?? (() => new Date());
  const [w, a] = await Promise.allSettled([
    fetchJson(fetchImpl, weatherUrl(city), timeoutMs),
    fetchJson(fetchImpl, airUrl(city), timeoutMs),
  ]);
  if (w.status === 'rejected' && a.status === 'rejected') {
    throw w.reason instanceof UpstreamError ? w.reason : new UpstreamError('Both upstream calls failed', 'network');
  }
  const notes: string[] = [];
  let weatherBody: unknown | null = w.status === 'fulfilled' ? w.value : null;
  let airBody: unknown | null = a.status === 'fulfilled' ? a.value : null;
  // Validate shapes; a malformed side is treated as unavailable.
  try { if (weatherBody) hourlyOf(weatherBody); } catch { weatherBody = null; }
  try { if (airBody) hourlyOf(airBody); } catch { airBody = null; }
  if (!weatherBody && !airBody) throw new UpstreamError('No usable data from upstream', 'parse');
  if (!weatherBody) notes.push('weather_unavailable');
  if (!airBody) notes.push('air_unavailable');
  return {
    cityId: city.id,
    points: mergeHourly(weatherBody, airBody),
    fetchedAt: now().toISOString(),
    source: 'live',
    weatherAvailable: !!weatherBody,
    airAvailable: !!airBody,
    notes,
  };
}
