import crypto from 'node:crypto';
import { promisify } from 'node:util';
import sanitize from 'sanitize-html';
import { setting } from './db.js';
import { addDays, daysBetween, dow, isDay, range } from '../shared/dates.js';
export { addDays, daysBetween, dow, isDay, range };

export class Oops extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const bad = (code, extra) => new Oops(400, code, extra);
export const denied = (code = 'no_permission') => new Oops(403, code);
export const missing = (code = 'not_found') => new Oops(404, code);

export const now = () => new Date().toISOString();
export const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = promisify(crypto.scrypt);
// Same format as DigiTell Ops and DigiTell Tasks: scrypt$<salt>$<key>
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scrypt(pw, salt, 64)).toString('base64')}`;
}
export async function checkPassword(pw, stored) {
  const [alg, s, k] = (stored || 'scrypt$AAAA$AAAA').split('$');
  const want = Buffer.from(k || '', 'base64');
  const got = await scrypt(String(pw), Buffer.from(s || '', 'base64'), want.length || 1);
  return alg === 'scrypt' && !!stored && got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---- text
const AR = [
  [/[\u064B-\u0652\u0670\u0640]/g, ''],
  [/[أإآٱ]/g, 'ا'],
  [/ى/g, 'ي'],
  [/ة/g, 'ه'],
  [/ؤ/g, 'و'],
  [/ئ/g, 'ي'],
  [/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)],
];
/** Case, Arabic letter forms and digits do not matter when searching. */
export const norm = (s) =>
  AR.reduce((x, [a, b]) => x.replace(a, b), String(s ?? '').toLowerCase())
    .replace(/\s+/g, ' ')
    .trim();
export const plain = (html) =>
  sanitize(
    String(html ?? '')
      .replace(/<li\b[^>]*data-checked="(true|false)"[^>]*>/gi, (m, on) => `${m}[${on === 'true' ? 'x' : ' '}] `)
      .replace(/<\/p>(?:\s*<\/div>)?\s*<\/li>/gi, '\n')
      .replace(/<(\/p|br|\/li|\/h\d|\/tr)[^>]*>/gi, '\n'),
    { allowedTags: [], allowedAttributes: {} },
  )
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const cleanHtml = (html) => {
  const out = sanitize(String(html ?? '').slice(0, 400000), {
    allowedTags: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'code',
      'pre',
      'blockquote',
      'h1',
      'h2',
      'h3',
      'h4',
      'ul',
      'ol',
      'li',
      'a',
      'img',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'colgroup',
      'col',
      'span',
      'label',
      'input',
      'div',
      'mark',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width'],
      span: ['data-type', 'data-id', 'data-label', 'class'],
      ul: ['data-type'],
      ol: ['start'],
      li: ['data-type', 'data-checked'],
      input: ['type', 'checked', 'disabled'],
      code: ['class'],
      th: ['colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
      '*': ['dir'],
    },
    allowedClasses: { span: ['mention'], code: ['language-*'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    exclusiveFilter: (f) => f.tag === 'input' && f.attribs.type !== 'checkbox',
    transformTags: {
      a: (t, a) => ({ tagName: 'a', attribs: { ...a, target: '_blank', rel: 'noopener noreferrer' } }),
      img: (t, a) =>
        /^\/api\/files\/\d+/.test(a.src || '') || /^https:\/\//.test(a.src || '')
          ? { tagName: t, attribs: a }
          : { tagName: 'span', attribs: {} },
    },
  });
  return out === '<p></p>' ? '' : out;
};
const BOX = /^\s*(?:[-*•]\s*)?\[([ xX]?)\]\s+(\S.*)$/;
/** A list of boxes as the editor writes it, from [ticked, text as HTML]. */
export const boxList = (list) =>
  `<ul data-type="taskList">${list
    .map(
      ([on, x]) =>
        `<li data-checked="${on}" data-type="taskItem"><label><input type="checkbox"${on ? ' checked="checked"' : ''}><span></span></label><div><p>${x}</p></div></li>`,
    )
    .join('')}</ul>`;
/** Plain text as HTML. Lines that start with [ ] or [x] become boxes to tick. */
export const textHtml = (s) => {
  const out = [];
  for (const p of String(s ?? '')
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)) {
    let last = null; // what the lines before this one were: true for boxes
    for (const l of p.split('\n')) {
      const m = BOX.exec(l);
      if (last !== !!m) out.push(m ? [] : '');
      if (m) out.at(-1).push([m[1].toLowerCase() === 'x', esc(m[2].trim())]);
      else out[out.length - 1] += `${last === false ? '<br>' : ''}${esc(l)}`;
      last = !!m;
    }
  }
  return out.map((x) => (typeof x === 'string' ? `<p>${x}</p>` : boxList(x))).join('');
};
export const mentions = (html) =>
  [...String(html).matchAll(/data-type="mention"[^>]*data-id="(\d+)"|data-id="(\d+)"[^>]*data-type="mention"/g)].map((m) =>
    Number(m[1] || m[2]),
  );

// ---- boxes to tick in a text
const EACH = /<li\b[^>]*\bdata-checked="(true|false)"[^>]*>([\s\S]*?)(?=<li\b|<\/li>)/g;
/** The boxes of a text in their order: what each says, and whether it is ticked. */
export const boxes = (html) =>
  [...String(html ?? '').matchAll(EACH)].map((m) => ({ on: m[1] === 'true', text: line(plain(m[2].split(/<[uo]l\b/)[0]), 500) }));
/** What an item keeps about its boxes, so that cards and searches need not read the text. */
export const counted = (html) => {
  const l = boxes(html);
  return { boxes: l.length, ticked: l.filter((b) => b.on).length };
};
/** The text with every box set by `is(number, box)`. */
export const setBoxes = (html, is) => {
  const l = boxes(html);
  let n = -1;
  return String(html ?? '').replace(EACH, (m) => {
    const on = !!is(++n, l[n]);
    return m
      .replace(/data-checked="(true|false)"/, `data-checked="${on}"`)
      .replace(/<input\b[^>]*>/, on ? '<input type="checkbox" checked="checked" />' : '<input type="checkbox" />');
  });
};
/** Ticks boxes by their place and words. The words win when the text has moved since the page was read. */
export function tick(html, ticks) {
  const l = boxes(html),
    want = new Map();
  for (const x of ticks) {
    const same = l.map((b, n) => n).filter((n) => !want.has(n) && (x.text === undefined || l[n].text === line(x.text, 500)));
    const n = x.n === undefined ? same[0] : same.sort((a, b) => Math.abs(a - x.n) - Math.abs(b - x.n))[0];
    if (n === undefined || (x.text === undefined && n !== x.n)) throw bad('no_box', { text: x.text });
    want.set(n, x.on !== false);
  }
  return setBoxes(html, (n, b) => want.get(n) ?? b.on);
}

/** One line of text as it is kept: no line breaks, and none of the marks the page puts around names. */
export const line = (v, max) =>
  String(v ?? '')
    .replace(/[\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// ---- numbers and time
export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad('bad_number');
  return n;
};
// The Arabic words for time as norm() leaves them: the unit, one of it, its other forms, and the start of "two of it".
const TIME = [
  ['w', 'اسبوع', 'ا|اسبوعا|اسابيع', 'اسبوع'],
  ['d', 'يوم', 'ي|يوما|ايام', 'يوم'],
  ['h', 'ساعه', 'س|ساعات', 'ساعت'],
  ['m', 'دقيقه', 'د|دقايق', 'دقيقت'],
].map(([u, one, more, two]) => [
  u,
  new RegExp(
    `(?<![ء-ي])(?:(\\d+(?:\\.\\d+)?|نصف?|ربع|ثلث)\\s*)?(?:(${two}(?:ين|ان))|(${one})|(?:${more}))(?:\\s*و\\s*(نصف?|ربع|ثلث))?(?![ء-ي])`,
    'g',
  ),
]);
const PART = { نص: 0.5, نصف: 0.5, ربع: 0.25, ثلث: 1 / 3 };
/** "ساعتين و20 دقيقة" as "2h 20m". A plural or a letter without a number is left as it is, so it is refused. */
function timeInEnglish(s) {
  let x = s.replace(/(^|\s)و\s*(?=\d)/g, '$1');
  for (const [u, re] of TIME)
    x = x.replace(re, (all, n, two, one, part) =>
      two || one || n !== undefined ? ` ${(two ? 2 : n === undefined ? 1 : (PART[n] ?? Number(n))) + (PART[part] || 0)}${u} ` : all,
    );
  return x.replace(/\sو(?=\s)/g, ' ');
}
/** "1d 4h", "90m", "2.5h", "1w" to minutes, also in Arabic: "1ي 4س", "ساعة ونصف". A day is 8 hours and a week 5 days. */
export function minutes(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Math.round(v);
  const s = norm(v);
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0,
    rest = timeInEnglish(s);
  rest = rest.replace(/(\d+(?:\.\d+)?)\s*(w|d|h|m)[a-z]*/g, (_, n, u) => {
    total += n * { w: 2400, d: 480, h: 60, m: 1 }[u];
    return '';
  });
  if (rest.trim() || !total) throw bad('bad_duration');
  return Math.round(total);
}
export const day = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!isDay(s)) throw bad('bad_date');
  return s;
};
export const tz = () => setting('tz', process.env.TZ_NAME || 'Africa/Cairo');
export const weekStart = () => setting('week_start', 0); // 0 = Sunday
export const weekend = () => setting('weekend', [5, 6]); // Friday and Saturday
const dtf = new Map();
/** The calendar day of a moment, where the company is. */
export function dayOf(iso, zone = tz()) {
  let f = dtf.get(zone);
  if (!f) dtf.set(zone, (f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })));
  return f.format(new Date(iso));
}
export const today = () => dayOf(Date.now());
/** A moment as 2026-12-25 17:08, where the company is. */
export const clockOf = (iso) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: tz(), dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
export const isWorkday = (d) => !weekend().includes(dow(d));
/** The moment a calendar day starts, as a UTC ISO string. */
export function startOf(d, zone = tz()) {
  const guess = Date.parse(`${d}T00:00:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(guess)
      .map((p) => [p.type, Number(p.value)]),
  );
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - guess;
  return new Date(guess - offset).toISOString();
}
export const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const pct = (a, p) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
export const round = (n, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);
export const uniq = (a) => [...new Set(a)];
export const csvCell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
