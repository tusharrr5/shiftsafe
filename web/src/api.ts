import type { CityId, ForecastResponse, SavedPlan, Scenario, ShiftSpec } from '../../core/types';

const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN_KEY = 'shiftsafe.session';

export class ApiError extends Error {
  constructor(readonly code: 'unavailable' | 'network' | 'timeout' | 'auth' | 'bad', message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, signal: ctrl.signal });
  } catch (e) {
    throw new ApiError(ctrl.signal.aborted ? 'timeout' : 'network', String(e));
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 503) throw new ApiError('unavailable', 'Forecast unavailable');
  if (res.status === 401) throw new ApiError('auth', 'Session expired');
  if (!res.ok) throw new ApiError('bad', `HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function getForecast(p: { city: CityId; shift: ShiftSpec; scenario: Scenario; breakMin: number; flex: number }) {
  const q = new URLSearchParams({
    city: p.city, date: p.shift.date, start: String(p.shift.startHour), hours: String(p.shift.durationHours),
    scenario: p.scenario, breakMin: String(p.breakMin), flex: String(p.flex),
  });
  return request<ForecastResponse>(`/api/forecast?${q}`);
}

/** Anonymous session: a random token from the server, kept only in this browser. */
async function token(create: boolean): Promise<string | null> {
  const existing = localStorage.getItem(TOKEN_KEY);
  if (existing || !create) return existing;
  const s = await request<{ token: string }>('/api/session', { method: 'POST' });
  localStorage.setItem(TOKEN_KEY, s.token);
  return s.token;
}

async function withSession<T>(create: boolean, fn: (auth: HeadersInit) => Promise<T>): Promise<T | null> {
  const t = await token(create);
  if (!t) return null;
  try {
    return await fn({ authorization: `Bearer ${t}` });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'auth') {
      localStorage.removeItem(TOKEN_KEY);
      if (create) {
        const t2 = await token(true);
        return fn({ authorization: `Bearer ${t2}` });
      }
      return null;
    }
    throw e;
  }
}

export async function loadPlan(): Promise<SavedPlan | null> {
  const r = await withSession(false, (h) => request<{ plan: SavedPlan | null }>('/api/plan', { headers: h }));
  return r?.plan ?? null;
}

export async function savePlan(plan: Omit<SavedPlan, 'savedAt'>): Promise<SavedPlan> {
  const r = await withSession(true, (h) => request<{ plan: SavedPlan }>('/api/plan', {
    method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify(plan),
  }));
  if (!r) throw new ApiError('bad', 'No session');
  return r.plan;
}

export async function deletePlan(): Promise<void> {
  await withSession(false, (h) => request('/api/plan', { method: 'DELETE', headers: h }));
}
