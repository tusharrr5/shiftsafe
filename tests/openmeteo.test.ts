import { describe, expect, it } from 'vitest';
import { CITIES } from '../core/cities';
import { airUrl, fetchForecast, fetchJson, mergeHourly, UpstreamError, weatherUrl } from '../core/openmeteo';
import { airBody, fakeFetch, never, weatherBody } from './helpers';

describe('Open-Meteo client', () => {
  it('requests IST timestamps, city-level coordinates and no API key', () => {
    const w = new URL(weatherUrl(CITIES.delhi));
    expect(w.searchParams.get('timezone')).toBe('Asia/Kolkata');
    expect(w.searchParams.get('latitude')).toBe('28.61');
    expect(w.searchParams.get('hourly')).toContain('visibility');
    expect(w.search).not.toMatch(/apikey/i);
    expect(new URL(airUrl(CITIES.noida)).searchParams.get('hourly')).toBe('pm2_5,pm10,us_aqi');
  });

  it('merges weather and air by timestamp and keeps nulls as nulls', () => {
    const pts = mergeHourly(weatherBody((t) => (t.endsWith('T05:00') ? { visibility: null } : {})), airBody());
    expect(pts).toHaveLength(96);
    expect(pts[5]).toMatchObject({ time: '2026-12-16T05:00', visibilityM: null, usAqi: 210, temperatureC: 12 });
    const noAir = mergeHourly(weatherBody(), null);
    expect(noAir[0]!.pm25).toBeNull();
  });

  it('times out instead of hanging', async () => {
    const f = fakeFetch({ weather: never });
    await expect(fetchJson(f, weatherUrl(CITIES.delhi), 30)).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('reports HTTP errors and bad JSON distinctly', async () => {
    const http = async () => ({ ok: false, status: 429, json: async () => ({}) });
    await expect(fetchJson(http, 'x', 100)).rejects.toMatchObject({ kind: 'http' });
    const bad = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } });
    await expect(fetchJson(bad, 'x', 100)).rejects.toMatchObject({ kind: 'parse' });
  });

  it('returns partial data with a note when one side fails, throws when both fail', async () => {
    const partial = await fetchForecast(CITIES.ghaziabad, fakeFetch({ weather: () => weatherBody() }), { timeoutMs: 50 });
    expect(partial.airAvailable).toBe(false);
    expect(partial.notes).toEqual(['air_unavailable']);
    await expect(fetchForecast(CITIES.ghaziabad, fakeFetch({}), { timeoutMs: 50 })).rejects.toBeInstanceOf(UpstreamError);
  });

  it('treats a malformed body as unavailable', async () => {
    const r = await fetchForecast(CITIES.ghaziabad, fakeFetch({ weather: () => ({ oops: 1 }), air: () => airBody() }), { timeoutMs: 50 });
    expect(r.weatherAvailable).toBe(false);
    expect(r.notes).toContain('weather_unavailable');
  });
});
