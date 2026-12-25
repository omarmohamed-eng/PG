// Time zone arithmetic built on Intl, so daylight saving follows the system's zone data.
const MIN = 60_000, DAY = 86_400_000;
const formatters = new Map();

function formatter(tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return false;
  try { formatter(tz); return true; } catch { return false; }
}

// Offset of the zone from UTC, in ms, at the instant `ts`.
function offsetAt(ts, tz) {
  const p = {};
  for (const { type, value } of formatter(tz).formatToParts(ts)) p[type] = +value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}

// Instant at which the zone's wall clock shows `date` plus `minutes` after midnight.
function wallToUtc(date, minutes, tz) {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * MIN;
  let ts = wall - offsetAt(wall, tz);
  ts = wall - offsetAt(ts, tz);
  return ts;
}

const dateIn = (ts, tz) => new Date(ts + offsetAt(ts, tz)).toISOString().slice(0, 10);
const minutesIn = (ts, tz) => { const d = new Date(ts + offsetAt(ts, tz)); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

module.exports = { MIN, DAY, validTz, offsetAt, wallToUtc, dateIn, minutesIn, addDays, weekday, validDate };
