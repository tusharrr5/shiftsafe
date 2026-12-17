import { shiftSlots } from './analysis.js';
import { addMinutesLocal, fromIstLocal } from './time.js';
import type { CityId, HourPoint, ShiftSpec } from './types.js';

/**
 * SIMULATED data for demos and tests. Deterministic (no randomness) so the demo is reliable.
 * Never returned with source "live": the API marks it source = "simulated".
 * The shape loosely follows a Delhi NCR winter day (cold early morning, hazy air) but the
 * numbers are invented and must not be read as a forecast.
 */
const CITY_OFFSET: Record<CityId, number> = { ghaziabad: 0, noida: 0.3, delhi: 0.6 };

function hourOf(local: string): number {
  return Number(local.slice(11, 13));
}

/** Smooth daily curve: minimum near 06:00, maximum near 14:00–15:00. */
function diurnal(hour: number): number {
  return (1 - Math.cos(((hour - 6 + 24) % 24) / 24 * 2 * Math.PI)) / 2;
}

function clearPoint(time: string, city: CityId): HourPoint {
  const h = hourOf(time);
  const d = diurnal(h);
  const off = CITY_OFFSET[city];
  const temp = Math.round((8 + 12 * d + off) * 10) / 10;
  const gust = Math.round(10 + 10 * d);
  return {
    time,
    temperatureC: temp,
    apparentC: Math.round((temp - 1.5) * 10) / 10,
    visibilityM: Math.round(2500 + 2500 * d),
    windKmh: Math.round(gust * 0.5),
    gustKmh: gust,
    humidityPct: Math.round(90 - 45 * d),
    pm25: Math.round(170 - 70 * d),
    pm10: Math.round(260 - 90 * d),
    usAqi: 228,
  };
}

function range(shift: ShiftSpec): string[] {
  const start = `${shift.date}T00:00`;
  const from = addMinutesLocal(start, -24 * 60);
  return Array.from({ length: 24 * 4 }, (_, i) => addMinutesLocal(from, i * 60));
}

export function simulateClear(shift: ShiftSpec, city: CityId): HourPoint[] {
  return range(shift).map((t) => clearPoint(t, city));
}

/**
 * Visibility (m) around the fog peak, by offset from the peak hour. Only the peak hour is in
 * the IMD dense-fog range (< 200 m); the shoulders are moderate fog, so the peak is unambiguous.
 */
const FOG_PROFILE: Record<number, number> = { [-2]: 800, [-1]: 350, 0: 60, 1: 300, 2: 700 };

/**
 * Pick the fog peak: 07:00 IST if it is a mid-shift hour (fog in NCR typically peaks
 * around sunrise), otherwise the hour a third of the way into the shift. It always avoids
 * `avoid` (the clear-weather suggestion) so the demo reliably shows the advice changing.
 */
export function fogPeak(shift: ShiftSpec, avoid: string | null): string | null {
  const slots = shiftSlots(shift);
  if (slots.length < 3) return slots[0] ?? null;
  const mids = slots.slice(1, -1);
  const preferred = [
    ...mids.filter((s) => hourOf(s) === 7),
    mids[Math.min(mids.length - 1, Math.max(0, Math.floor(slots.length / 3) - 1))]!,
    ...mids,
  ];
  return preferred.find((s) => s.slice(0, 13) !== avoid?.slice(0, 13)) ?? mids[0]!;
}

export function simulateFog(shift: ShiftSpec, city: CityId, avoid: string | null): HourPoint[] {
  const peak = fogPeak(shift, avoid);
  return simulateClear(shift, city).map((p) => {
    if (!peak) return p;
    for (const [k, vis] of Object.entries(FOG_PROFILE)) {
      if (p.time === addMinutesLocal(peak, Number(k) * 60)) {
        const dense = vis < 200;
        return {
          ...p,
          visibilityM: vis,
          humidityPct: 98,
          apparentC: p.apparentC === null ? null : Math.round((p.apparentC - (dense ? 1.5 : 0.5)) * 10) / 10,
          pm25: p.pm25 === null ? null : Math.round(p.pm25 * (dense ? 1.35 : 1.15)),
        };
      }
    }
    return p;
  });
}

/** Missing-data scenario: air quality unavailable and visibility missing after the first two shift hours. */
export function simulateGaps(shift: ShiftSpec, city: CityId): HourPoint[] {
  const slots = new Set(shiftSlots(shift).slice(2));
  return simulateClear(shift, city).map((p) => ({
    ...p,
    pm25: null,
    pm10: null,
    usAqi: null,
    visibilityM: slots.has(p.time) ? null : p.visibilityM,
  }));
}

/* ------------------------------------------------------------------------------------------
 * v2 demo scenarios. Unlike simulateFog above (kept for compatibility), these are defined by
 * IST clock time, not by the selected shift, so every candidate shift the optimizer compares
 * sees the SAME simulated weather. All are deterministic and always labelled "simulated".
 * ---------------------------------------------------------------------------------------- */

export type DemoScenario = 'normal' | 'fog' | 'fog_update' | 'gaps' | 'overnight' | 'active';

/** Visibility (m) by IST hour for each foggy scenario. Hours not listed use the normal profile. */
const FOG_BY_HOUR: Record<'fog' | 'fog_update' | 'overnight', Record<number, number>> = {
  // Dense fog (< 200 m) 6–9 am, peaking at 8 am.
  fog: { 4: 900, 5: 450, 6: 160, 7: 70, 8: 60, 9: 150, 10: 500, 11: 950 },
  // A later "revision" of the same forecast: the fog lingers about an hour longer.
  fog_update: { 5: 600, 6: 300, 7: 150, 8: 70, 9: 60, 10: 120, 11: 400, 12: 900 },
  // Fog building after midnight, densest 3–6 am.
  overnight: { 1: 700, 2: 350, 3: 150, 4: 80, 5: 60, 6: 90, 7: 400, 8: 900 },
};

/**
 * "Shift already underway" demo: the app starts the shift 2 hours before the current hour, so
 * fog is defined relative to the SHIFT START (hours after start → visibility). Dense fog arrives
 * in the shift's 4th and 5th hours, i.e. about one to two hours after "now".
 */
const ACTIVE_BY_OFFSET: Record<number, number> = { 2: 900, 3: 150, 4: 60, 5: 300, 6: 900 };

export function simulateScenario(id: DemoScenario, shift: ShiftSpec, city: CityId): HourPoint[] {
  const base = simulateClear(shift, city);
  if (id === 'normal') return base;
  if (id === 'active') {
    const first = `${shift.date}T${String(shift.startHour).padStart(2, '0')}:00`;
    return base.map((p) => {
      const k = Math.round((fromIstLocal(p.time).getTime() - fromIstLocal(first).getTime()) / 3_600_000);
      const vis = ACTIVE_BY_OFFSET[k];
      if (vis === undefined) return p;
      return { ...p, visibilityM: Math.min(vis, p.visibilityM ?? vis), humidityPct: vis < 200 ? 98 : 94,
        pm25: p.pm25 === null ? null : Math.round(p.pm25 * (vis < 200 ? 1.3 : 1.1)) };
    });
  }
  if (id === 'gaps') {
    // Visibility missing 7 am – 1 pm every day, and the air-quality feed entirely unavailable.
    return base.map((p) => {
      const h = hourOf(p.time);
      return { ...p, pm25: null, pm10: null, usAqi: null, visibilityM: h >= 7 && h <= 13 ? null : p.visibilityM };
    });
  }
  const profile = FOG_BY_HOUR[id];
  return base.map((p) => {
    const vis = profile[hourOf(p.time)];
    if (vis === undefined) return p;
    const dense = vis < 200;
    return {
      ...p,
      visibilityM: Math.min(vis, p.visibilityM ?? vis),
      humidityPct: dense ? 98 : 94,
      // Fog traps pollution near the ground.
      pm25: p.pm25 === null ? null : Math.round(p.pm25 * (dense ? 1.3 : 1.1)),
    };
  });
}
