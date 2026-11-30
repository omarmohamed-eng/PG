import { normalizeArabic, normalizeDigits } from './duration.js';

/** Time-of-day and timezone helpers built on Intl (no external tz dependency). */

export interface TimeOfDay {
  minutes: number; date: string | null;
  /** False when only "4:15" was typed: no AM/PM and not a 24-hour time, so morning or afternoon is not stated. */
  explicit: boolean;
  /** Set when the value names its own time zone ("10:00 am KSA time"); otherwise the schedule's zone applies. */
  zone?: string;
}

const ZONES: [RegExp, string][] = [
  [/\s*(?:\(?\s*(?:ksa|saudi|riyadh)(?:\s*time)?\s*\)?|بتوقيت السعوديه|السعوديه)\s*$/, 'Asia/Riyadh'],
  [/\s*(?:\(?\s*(?:egypt|cairo)(?:\s*time)?\s*\)?|بتوقيت مصر|مصر)\s*$/, 'Africa/Cairo'],
];
export type TimeParse =
  | { status: 'blank' }
  | { status: 'invalid'; raw: string }
  | { status: 'ok'; raw: string; value: TimeOfDay };

/**
 * Parses Asana Start/End text such as "3:55 PM", "15:55", "3 pm", "٣:٥٥ م", "3:55 مساءً",
 * or a full ISO datetime (in which case the local date is returned too, using tz).
 */
export function parseTimeOfDay(raw: string | null | undefined, tz = 'Asia/Riyadh'): TimeParse {
  if (raw === null || raw === undefined || raw.trim() === '') return { status: 'blank' };
  const s0 = normalizeArabic(normalizeDigits(raw)).trim().toLowerCase();

  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(s0)) {
    const ms = Date.parse(raw.trim());
    if (Number.isNaN(ms)) return { status: 'invalid', raw };
    return { status: 'ok', raw, value: { minutes: localMinutesOf(ms, tz), date: localDateOf(ms, tz), explicit: true } };
  }

  // typing slips seen in real values: "12 :30", "10 : 10 AM", "12;53", "9:7", "10:00 am ksa time"
  let s1 = s0.replace(/\s*([:.;])\s*(?=\d)/g, (_, c: string) => (c === ';' ? ':' : c)).replace(/\s+/g, ' ');
  let zone: string | undefined;
  for (const [re, z] of ZONES) if (re.test(s1)) { zone = z; s1 = s1.replace(re, '').trim(); break; }
  const m = /^(\d{1,2})(?::(\d{1,2})|\.(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|مساء|مساءا|الصبح|بالليل|ظهرا|العصر)?$/.exec(s1);
  if (!m) return { status: 'invalid', raw };
  let h = Number(m[1]);
  const min = m[2] ?? m[3] ? Number(m[2] ?? m[3]) : 0;
  const mer = m[4];
  if (min > 59) return { status: 'invalid', raw };
  if (mer) {
    if (h < 1 || h > 12) return { status: 'invalid', raw };
    const noon = mer === 'ظهرا';
    const pm = ['pm', 'p.m.', 'م', 'مساء', 'مساءا', 'بالليل', 'العصر'].includes(mer) || (noon && h <= 6);
    if (h === 12) h = pm || noon ? 12 : 0;
    else if (pm) h += 12;
  } else if (h > 23) {
    return { status: 'invalid', raw };
  }
  return { status: 'ok', raw, value: { minutes: h * 60 + min, date: null, explicit: !!mer || h >= 13 || h === 0, ...(zone ? { zone } : {}) } };
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

function partsOf(ms: number, tz: string) {
  const p: Record<string, number> = {};
  for (const part of dtf(tz).formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year as number, mo: p.month as number, d: p.day as number, h: (p.hour as number) % 24, mi: p.minute as number, s: p.second as number };
}

export function tzOffsetMs(ms: number, tz: string): number {
  const p = partsOf(ms, tz);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - (ms - (((ms % 1000) + 1000) % 1000));
}

export function isValidTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Local wall-clock (date + minutes since midnight) in tz -> UTC epoch ms. */
export function zonedToUtc(date: string, minutesOfDay: number, tz: string): number {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, mo - 1, d, 0, minutesOfDay);
  let utc = guess - tzOffsetMs(guess, tz);
  utc = guess - tzOffsetMs(utc, tz);
  return utc;
}

export function localDateOf(ms: number, tz: string): string {
  const p = partsOf(ms, tz);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function localMinutesOf(ms: number, tz: string): number {
  const p = partsOf(ms, tz);
  return p.h * 60 + p.mi;
}

export function formatLocalTime(ms: number | null | undefined, tz: string): string {
  if (ms === null || ms === undefined) return '—';
  return formatClock(localMinutesOf(ms, tz));
}

/** Minutes of the day on the 12-hour clock: 1000 -> "4:40 PM". The team reads times this way, never as 16:40. */
export function formatClock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440; const h = Math.floor(m / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function formatLocalDateTime(ms: number | null | undefined, tz: string): string {
  if (ms === null || ms === undefined) return '—';
  return `${localDateOf(ms, tz)} ${formatLocalTime(ms, tz)}`;
}

export function parseHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

export function isDateString(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 0 = Sunday ... 6 = Saturday, for a calendar date string. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Sunday that starts the week containing date. */
export function weekStart(date: string): string {
  return addDays(date, -weekdayOf(date));
}
