import { normalizeArabic, normalizeDigits } from './duration.js';

/**
 * Reads "from–to" clock ranges out of free text such as a task comment:
 *   "من 10:03 ل 10:20 ومن 10:30 لـ 11:00", "10:30-11:15", "from 2 pm to 3:30 pm", "١٠:٠٥ - ١٠:٤٠ ص"
 * Deterministic rules only (no AI): a range is accepted when it is clearly a time — it has minutes,
 * AM/PM, or an explicit from/to — so "5-10 items" or dates like 29-11 are not mistaken for work time.
 */
export interface ClockRange { start: number; end: number; raw: string }

const T = String.raw`(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(am|pm|ص|م)?(?![\d:\u0600-\u06FFa-z])`;
const SEP = String.raw`\s*(?:-|–|—|->|→|to|till|until|الي|لحد|حتي|لغايه|لل|ل)\s*`;
const RANGE = new RegExp(String.raw`(from|من)?\s*(?<!\d)(?<!\d[:.])` + T + SEP + T, 'g');

function prepare(text: string): string {
  return normalizeArabic(normalizeDigits(text)).toLowerCase()
    .replace(/a\.m\.?/g, 'am').replace(/p\.m\.?/g, 'pm')
    .replace(/(صباحا|الصبح)/g, 'ص').replace(/(مساءا|مساء|بالليل|العصر|الضهر|الظهر|ظهرا)/g, 'م')
    .replace(/ـ/g, '').replace(/للساعه/g, ' ل ').replace(/ال?ساعه/g, ' ').replace(/\u200f|\u200e/g, '')
    // typing slips seen in real comments: "9;00", and a missing colon beside a proper time ("9:07- 910", "1235-12:46")
    .replace(/(\d{1,2});(\d{2})(?!\d)/g, '$1:$2')
    .replace(/(\d{1,2}:\d{2}\s*(?:am|pm)?\s*(?:-|–|to)\s*)(\d{1,2})([0-5]\d)(?![\d:])/g, '$1$2:$3')
    .replace(/(?<![\d:])(\d{1,2})([0-5]\d)(\s*(?:-|–|to)\s*\d{1,2}:\d{2})/g, '$1:$2$3');
}

const pm = (m: string | undefined) => m === 'pm' || m === 'م';
const withMer = (h: number, mer: string | undefined) => (h % 12) + (pm(mer) ? 12 : 0);
/** No AM/PM written: working hours are assumed (1–7 means afternoon). */
const guess = (h: number) => (h >= 1 && h <= 7 ? h + 12 : h);

function rangesIn(s: string, bareAtLineStart = false): { range: ClockRange; index: number; length: number }[] {
  const out: { range: ClockRange; index: number; length: number }[] = [];
  for (const m of s.matchAll(RANGE)) {
    const [raw, prefix, h1s, m1s, mer1, h2s, m2s, mer2] = m as unknown as [string, string | undefined, string, string | undefined, string | undefined, string, string | undefined, string | undefined];
    const h1 = Number(h1s); const h2 = Number(h2s); const min1 = m1s ? Number(m1s) : 0; const min2 = m2s ? Number(m2s) : 0;
    if (h1 > 23 || h2 > 23 || min1 > 59 || min2 > 59) continue;
    // "5-10" alone is not clearly a time; in a comment that is otherwise a time log, a line starting "8-9" is
    if (!prefix && !m1s && !m2s && !mer1 && !mer2 && !(bareAtLineStart && s.slice(0, m.index ?? 0).trim() === '')) continue;
    if ((mer1 && (h1 < 1 || h1 > 12)) || (mer2 && (h2 < 1 || h2 > 12))) continue;
    let start: number; let end: number;
    if (mer1 && mer2) {
      start = withMer(h1, mer1) * 60 + min1; end = withMer(h2, mer2) * 60 + min2;
      // "12:00 AM to 12:41 PM": a 12 hour span from one wrong AM/PM; the start is read with the end's AM/PM
      const fixed = withMer(h1, mer2) * 60 + min1;
      if (pm(mer1) !== pm(mer2) && end - start > 600 && end > fixed) start = fixed;
    }
    else if (mer2) { end = withMer(h2, mer2) * 60 + min2; start = (h1 > 12 ? h1 : withMer(h1, mer2)) * 60 + min1; if (start >= end) start -= 720; }
    else if (mer1) { start = withMer(h1, mer1) * 60 + min1; end = (h2 > 12 ? h2 : withMer(h2, mer1)) * 60 + min2; if (end <= start) end += 720; }
    else { start = guess(h1) * 60 + min1; end = guess(h2) * 60 + min2; if (end <= start && end + 720 <= 1440) end += 720; }
    if (start < 0 || end > 1440 || end <= start || end - start > 16 * 60) continue;
    out.push({ range: { start, end, raw: raw.trim() }, index: m.index ?? 0, length: raw.length });
  }
  return out;
}

/** Every from–to range in the text, whatever it describes. */
export function parseTimeRanges(text: string | null | undefined): ClockRange[] {
  if (!text) return [];
  return rangesIn(prepare(text)).map((x) => x.range);
}

export interface LogEvent { type: 'stop' | 'back'; at: number }
/** What a comment says about time on the task: spans of work, spans away from it, and stop/back notes. */
export interface WorkLog {
  work: ClockRange[];
  /** Spans the comment calls a pause or break: time away from the task. */
  pauses: ClockRange[];
  /** Spans in a meeting, waiting, lunch or prayer: some people count these in the task and some do not. */
  maybe: ClockRange[];
  events: LogEvent[];
}

// A range on a line with one of these words is time away from the task ("pending from 12:15 to 1:00 for meeting").
const PAUSE_WORDS = /\b(pending|paus(e|ed|ing)|stopp?ed|break|on hold|interrupt(ed|ion)?)\b|(وقفت|توقفت|متوقف|واقف|بريك|استراحه)/;
// Ambiguous: "Meeting with Omar: 9:00-9:10" is an item of work in one person's log and an interruption in another's.
const MAYBE_WORDS = /\b(meeting|lunch|pray(er|ing)?|wait(ed|ing)?)\b|(ميتنج|اجتماع|صلاه|غدا|مستني|استنيت|انتظار)/;
const EVENT_T = String.raw`(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(am|pm|ص|م)?(?![\d:\u0600-\u06FFa-z])`;
const STOP = new RegExp(String.raw`(?:\b(?:stopp?ed|stop|paused?)\b|وقفت|توقفت)[^\d\n]{0,12}?(?<!\d)(?<!\d[:.])` + EVENT_T, 'g');
const BACK = new RegExp(String.raw`(?:\b(?:back|resumed?|returned)\b|رجعت|كملت|استكملت)[^\d\n]{0,45}?(?<!\d)(?<!\d[:.])` + EVENT_T, 'g');

function eventsIn(s: string, re: RegExp, type: LogEvent['type']): (LogEvent & { index: number })[] {
  const out: (LogEvent & { index: number })[] = [];
  for (const m of s.matchAll(re)) {
    const [, hs, ms, mer] = m as unknown as [string, string, string | undefined, string | undefined];
    const h = Number(hs); const min = ms ? Number(ms) : 0;
    if (!ms && !mer) continue; // "stopped 3 times": not a time
    if (h > 23 || min > 59 || (mer && (h < 1 || h > 12))) continue;
    out.push({ type, at: (mer ? withMer(h, mer) : guess(h)) * 60 + min, index: m.index ?? 0 });
  }
  return out;
}

/**
 * Reads a comment line by line. A from–to range is work unless its line calls it a pause or break (or, set aside
 * as ambiguous, a meeting or waiting);
 * "stopped at 10:00" and "back at 10:16" are kept as notes that `pausesFromEvents` turns into pauses.
 */
export function parseWorkLog(text: string | null | undefined): WorkLog {
  const log: WorkLog = { work: [], pauses: [], maybe: [], events: [] };
  if (!text) return log;
  const lines = text.split(/\r?\n/).map(prepare);
  const isLog = lines.some((s) => rangesIn(s).length > 0);
  for (const s of lines) {
    const found = rangesIn(s, isLog);
    const bucket = PAUSE_WORDS.test(s) ? log.pauses : MAYBE_WORDS.test(s) ? log.maybe : log.work;
    for (const f of found) bucket.push(f.range);
    // stop/back notes are read from what is left once the ranges are taken out
    let rest = s;
    for (const f of [...found].reverse()) rest = rest.slice(0, f.index) + ' '.repeat(f.length) + rest.slice(f.index + f.length);
    log.events.push(...[...eventsIn(rest, STOP, 'stop'), ...eventsIn(rest, BACK, 'back')].sort((a, b) => a.index - b.index).map(({ type, at }) => ({ type, at })));
  }
  return log;
}

/** Each "stopped at" is closed by the next "back at"; a stop that is never followed by a back says nothing certain. */
export function pausesFromEvents(events: LogEvent[]): { start: number; end: number }[] {
  const sorted = events.map((e, i) => ({ ...e, i })).sort((a, b) => a.at - b.at || (a.type === b.type ? a.i - b.i : a.type === 'stop' ? -1 : 1));
  const out: { start: number; end: number }[] = [];
  let open: number | null = null;
  for (const e of sorted) {
    if (e.type === 'stop') { if (open === null) open = e.at; }
    else if (open !== null) { if (e.at > open) out.push({ start: open, end: e.at }); open = null; }
  }
  return out;
}

/** The ranges in order with overlapping or touching ones joined. */
export function mergeRanges(ranges: { start: number; end: number }[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end); else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/** Minutes covered by the ranges, counting overlapping minutes once. */
export function rangesTotalMinutes(ranges: { start: number; end: number }[]): number {
  return mergeRanges(ranges).reduce((n, r) => n + r.end - r.start, 0);
}
