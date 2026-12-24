'use strict';
const crypto = require('crypto');

const COUNTRIES = {
  'السعودية': { tz: 'Asia/Riyadh', off: [5, 6] },
  'الإمارات': { tz: 'Asia/Dubai', off: [6, 0] },
  'الكويت': { tz: 'Asia/Kuwait', off: [5, 6] },
  'قطر': { tz: 'Asia/Qatar', off: [5, 6] },
  'البحرين': { tz: 'Asia/Bahrain', off: [5, 6] },
  'عمان': { tz: 'Asia/Muscat', off: [5, 6] },
  'مصر': { tz: 'Africa/Cairo', off: [5, 6] },
};
const TZ = 'Africa/Cairo';

const mainCountry = (s) => {
  const t = String(s || '');
  let best = null, at = 1e9;
  for (const n of Object.keys(COUNTRIES)) { const i = t.indexOf(n); if (i >= 0 && i < at) { at = i; best = n; } }
  return best;
};

function parts(d, tz = TZ) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d)) p[x.type] = x.value;
  return p;
}
const day = (d = new Date(), tz = TZ) => { const p = parts(d, tz); return `${p.year}-${p.month}-${p.day}`; };
const clock = (d = new Date(), tz = TZ) => { const p = parts(d, tz); return `${p.hour}:${p.minute}`; };

/** Wall-clock date and time in a zone -> Date. The second pass settles daylight-saving edges. */
function at(date, time = '10:00', tz = TZ) {
  const want = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(want)) throw bad('ميعاد غير صحيح');
  let t = want;
  for (let i = 0; i < 2; i++) t += want - Date.parse(`${day(new Date(t), tz)}T${clock(new Date(t), tz)}:00Z`);
  return new Date(t);
}
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekday = (date) => new Date(date + 'T12:00:00Z').getUTCDay();
const isOff = (date, country) => (COUNTRIES[mainCountry(country)] || COUNTRIES['السعودية']).off.includes(weekday(date));
/** n days later, moved forward until the client's country is working. */
function workday(date, n, country) {
  let d = addDays(date, n);
  while (isOff(d, country)) d = addDays(d, 1);
  return d;
}

const bad = (msg, code = 400) => Object.assign(new Error(msg), { status: code });
const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function hash(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${crypto.scryptSync(pw, salt, 64).toString('base64')}`;
}
function verify(pw, stored) {
  const [k, s, h] = String(stored || '').split('$');
  if (k !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  return crypto.timingSafeEqual(want, crypto.scryptSync(pw, Buffer.from(s, 'base64'), want.length));
}

const splitPhones = (s) => {
  const out = [];
  for (const p of String(s || '').split(/[\/،,]/)) {
    let q = p.replace(/[^\d+]/g, '');
    if (/^9200\d{5}$/.test(q)) q = '+966' + q; // Saudi unified numbers are often printed without the country code
    if (q.length >= 8 && !out.includes(q)) out.push(q);
  }
  return out;
};
/** WhatsApp needs a mobile number. Landlines and 9200 / 800 numbers are left out. */
const MOBILE = [/^\+?9665\d{8}$/, /^\+?9715\d{8}$/, /^\+?965[569]\d{7}$/, /^\+?974[3567]\d{7}$/, /^\+?973[36]\d{7}$/, /^\+?968[79]\d{7}$/, /^\+?201\d{9}$/];
const isMobile = (p) => MOBILE.some((r) => r.test(p));
/** 800 numbers only work inside their own country, so a team in Egypt cannot dial them. */
const localOnly = (p) => /^(\+?(966|971|965|974|973|968))?0?800\d{4,}$/.test(p);

function domainOf(u) {
  const d = String(u || '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '');
  return /^[^\s]+\.[^\s]{2,}$/.test(d) ? d : '';
}
const SHARED = new Set(['instagram.com', 'facebook.com', 'm.facebook.com', 'linktr.ee', 'twitter.com', 'x.com', 'wa.me', 'api.whatsapp.com', 'sites.google.com', 'goo.gl', 'maps.app.goo.gl', 'bit.ly', 'salla.sa', 'youtube.com', 'snapchat.com', 'tiktok.com', 'marriott.com', 'business.site']);
const nameKey = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const GENERIC = new Set('the and for company group شركة مؤسسة مجموعة clinic clinics medical center centre gym fitness restaurant cafe pharmacy trading مطعم صيدلية عيادة عيادات مركز مجمع'.split(' '));
const words = (s) => new Set((String(s || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !GENERIC.has(w)));

function parseCSV(text) {
  // Cuts whole cells out of the text. Building them letter by letter ran out of memory on a 19 MB file.
  const rows = []; let row = [], i = 0;
  text = text.replace(/^\uFEFF/, '');
  const stop = /[,\n]/g;
  const until = (from) => { stop.lastIndex = from; const m = stop.exec(text); return m ? m.index : text.length; };
  while (i < text.length) {
    let cell = '', end;
    if (text[i] === '"') {
      let from = i + 1, close = text.indexOf('"', from);
      while (close >= 0 && text[close + 1] === '"') close = text.indexOf('"', close + 2);
      if (close < 0) close = text.length;
      end = until(close + 1);
      cell = text.slice(from, close).replace(/""/g, '"') + text.slice(close + 1, end).replace(/\r$/, '');
    } else { end = until(i); cell = text.slice(i, end); if (text[end] !== ',') cell = cell.replace(/\r$/, ''); }
    row.push(cell);
    if (text[end] !== ',') { rows.push(row); row = []; }
    else if (end + 1 === text.length) row.push('');
    i = end + 1;
  }
  if (row.length) rows.push(row);
  const head = (rows.shift() || []).map((h) => h.trim());
  return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
/** Cells starting with = + - @ run as formulas in Excel, so they get a leading apostrophe. Phone numbers are safe. */
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+?[\d\s/+]+$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

module.exports = { COUNTRIES, TZ, mainCountry, day, clock, at, addDays, weekday, isOff, workday, bad, token, sha, hash, verify, splitPhones, isMobile, localOnly, domainOf, SHARED, nameKey, words, parseCSV, cell };
