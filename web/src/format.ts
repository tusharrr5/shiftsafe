import { fromIstLocal } from '../../core/time';
import type { Lang } from './i18n';

const locale = (lang: Lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN');

/** "7:00 am" style time for an IST wall-clock string. Always rendered in Asia/Kolkata. */
export function fmtTime(local: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  }).format(fromIstLocal(local));
}

/** Compact hour label, e.g. "6 am". */
export function fmtHour(hour: number, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { hour: 'numeric', hour12: true, timeZone: 'UTC' })
    .format(new Date(Date.UTC(2026, 0, 1, hour)));
}

export function fmtInstantTime(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export function fmtDay(local: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata',
  }).format(fromIstLocal(local));
}

/** Units stay as m / km / km/h in both languages: short, and what Indian map apps show. */
export function fmtVisibility(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  const km = m >= 10000 ? Math.round(m / 1000) : Math.round(m / 100) / 10;
  return `${km} km`;
}

export const fmtTemp = (c: number) => `${Math.round(c)} °C`;
export const fmtWind = (k: number) => `${Math.round(k)} km/h`;
export const fmtPm = (v: number) => `${Math.round(v)} µg/m³`;

export function ageMinutes(iso: string, now: Date): number {
  return Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
}
