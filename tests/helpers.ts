import type { FetchLike } from '../core/openmeteo';
import { addMinutesLocal } from '../core/time';
import type { HourPoint } from '../core/types';

/** Hourly IST times from `start` for `hours` hours. */
export function times(start: string, hours: number): string[] {
  return Array.from({ length: hours }, (_, i) => addMinutesLocal(start, i * 60));
}

export function point(time: string, o: Partial<HourPoint> = {}): HourPoint {
  return {
    time, temperatureC: 15, apparentC: 14, visibilityM: 5000, windKmh: 8, gustKmh: 15,
    humidityPct: 60, pm25: 80, pm10: 120, usAqi: 120, ...o,
  };
}

/** Open-Meteo-shaped bodies covering 2026-12-16..2026-12-19 IST. */
export function weatherBody(mod: (t: string, i: number) => Partial<Record<string, number | null>> = () => ({})) {
  const time = times('2026-12-16T00:00', 96);
  const rows = time.map((t, i) => ({
    temperature_2m: 12, apparent_temperature: 11, visibility: 4000, wind_speed_10m: 6, wind_gusts_10m: 14,
    relative_humidity_2m: 70, ...mod(t, i),
  }));
  const col = (k: string) => rows.map((r) => (r as Record<string, number | null>)[k] ?? null);
  return {
    utc_offset_seconds: 19800,
    hourly: {
      time,
      temperature_2m: col('temperature_2m'),
      apparent_temperature: col('apparent_temperature'),
      visibility: col('visibility'),
      wind_speed_10m: col('wind_speed_10m'),
      wind_gusts_10m: col('wind_gusts_10m'),
      relative_humidity_2m: col('relative_humidity_2m'),
    },
  };
}

export function airBody() {
  const time = times('2026-12-16T00:00', 96);
  return { hourly: { time, pm2_5: time.map(() => 150), pm10: time.map(() => 220), us_aqi: time.map(() => 210) } };
}

export function fakeFetch(handlers: {
  weather?: () => unknown | Promise<unknown>;
  air?: () => unknown | Promise<unknown>;
}): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string, init?: { signal?: AbortSignal }) => {
    calls.push(url);
    const h = url.includes('air-quality') ? handlers.air : handlers.weather;
    if (!h) throw new TypeError('fetch failed');
    const body = await Promise.race([
      Promise.resolve().then(h),
      new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted')))),
    ]);
    return { ok: true, status: 200, json: async () => body };
  }) as FetchLike & { calls: string[] };
  f.calls = calls;
  return f;
}

export const never = () => new Promise(() => {});
