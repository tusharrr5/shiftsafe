/**
 * Offline copies, kept in this browser's localStorage only (never in the shared service-worker
 * cache): the last forecast viewed for a given input, and the rider's own saved plan.
 */
import type { ForecastResponse, SavedPlan } from '../../../core/types';

const FORECAST_KEY = 'shiftsafe.lastForecast';
const PLAN_KEY = 'shiftsafe.savedPlanCopy';

/** Beyond this age (same rule as the API's stale limit) weather recommendations are withheld. */
export const MAX_FORECAST_AGE_MS = 6 * 3600_000;

export function rememberForecast(key: string, data: ForecastResponse): void {
  try {
    localStorage.setItem(FORECAST_KEY, JSON.stringify({ key, data }));
  } catch {
    /* storage full or blocked: offline copy is best-effort */
  }
}

export function recallForecast(key: string): ForecastResponse | null {
  try {
    const raw = JSON.parse(localStorage.getItem(FORECAST_KEY) ?? 'null') as { key: string; data: ForecastResponse } | null;
    return raw && raw.key === key ? raw.data : null;
  } catch {
    return null;
  }
}

export function rememberPlan(plan: SavedPlan | null): void {
  try {
    if (plan) localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
    else localStorage.removeItem(PLAN_KEY);
  } catch {
    /* best-effort */
  }
}

export function recallPlan(): SavedPlan | null {
  try {
    return JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as SavedPlan | null;
  } catch {
    return null;
  }
}

export function forecastAgeMs(data: ForecastResponse, now: Date): number {
  return now.getTime() - Date.parse(data.data.fetchedAt);
}
