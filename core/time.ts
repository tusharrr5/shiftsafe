/**
 * IST helpers. India has no DST, so IST is always UTC+05:30. Local times are handled as
 * "YYYY-MM-DDTHH:MM" strings (the format Open-Meteo returns with timezone=Asia/Kolkata).
 */
export const IST_OFFSET_MIN = 330;

const pad = (n: number) => String(n).padStart(2, '0');

/** Wall-clock IST string for an instant. */
export function toIstLocal(d: Date): string {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** Instant for an IST wall-clock string. */
export function fromIstLocal(local: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Bad IST local time: ${local}`);
  const utc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!) - IST_OFFSET_MIN * 60_000;
  return new Date(utc);
}

export function addMinutesLocal(local: string, minutes: number): string {
  return toIstLocal(new Date(fromIstLocal(local).getTime() + minutes * 60_000));
}

export function istDate(d: Date): string {
  return toIstLocal(d).slice(0, 10);
}

/** "YYYY-MM-DDTHH:00" for the hour containing the instant. */
export function istHourStart(d: Date): string {
  return `${toIstLocal(d).slice(0, 13)}:00`;
}

export function isValidDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidLocal(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return false;
  try {
    return toIstLocal(fromIstLocal(s)) === s;
  } catch {
    return false;
  }
}
