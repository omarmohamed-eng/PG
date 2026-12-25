// Works out which start times a client may book. Pure functions: no database, no network.
const { MIN, DAY, wallToUtc, dateIn, addDays, weekday } = require('./time');

// Remove the interval [s, e) from a list of intervals.
function cut(list, s, e) {
  const out = [];
  for (const [a, b] of list) {
    if (e <= a || s >= b) { out.push([a, b]); continue; }
    if (a < s) out.push([a, s]);
    if (e < b) out.push([e, b]);
  }
  return out;
}

function intersect(x, y) {
  const out = [];
  for (const [a, b] of x) for (const [c, d] of y) {
    const s = Math.max(a, c), e = Math.min(b, d);
    if (s < e) out.push([s, e]);
  }
  return out.sort((p, q) => p[0] - q[0]);
}

const dayHours = (host, d) => {
  if (host.overrides[d]) return host.overrides[d];
  const season = (host.seasons || []).find((s) => s.from_date <= d && d <= s.to_date);
  return (season ? season.weekly : host.weekly)[weekday(d)] || [];
};

// Working windows of a host, as instants, for every local day touching [from, to).
// The type may narrow them to its own dates and hours.
function windows(host, from, to, type = {}) {
  const out = [];
  const last = dateIn(to, host.tz);
  for (let d = dateIn(from - DAY, host.tz); d <= last; d = addDays(d, 1)) {
    if ((type.from_date && d < type.from_date) || (type.to_date && d > type.to_date)) continue;
    let hours = dayHours(host, d);
    if (type.hours) hours = intersect(hours, type.hours[weekday(d)] || []);
    for (const [a, b] of hours) out.push([wallToUtc(d, a, host.tz), wallToUtc(d, b, host.tz)]);
  }
  return out;
}

// host.bookings: [{start, end, before, after, type_id}] active bookings.
// host.external: [[start, end]] busy times from the host's own calendar.
function hostFree(host, type, start, end) {
  const before = type.buffer_before * MIN, after = type.buffer_after * MIN;
  let sameDay = 0, sameWeek = 0;
  const day = dateIn(start, host.tz), sunday = addDays(day, -weekday(day)), saturday = addDays(sunday, 6);
  for (const b of host.bookings) {
    const shared = type.kind === 'group' && b.type_id === type.id && b.start === start;
    if (!shared) {
      if (start - before < b.end && end + after > b.start) return false;
      if (start < b.end + b.after * MIN && end > b.start - b.before * MIN) return false;
    }
    if (b.type_id === type.id && b.start !== start) {
      const d = dateIn(b.start, host.tz);
      if (d === day) sameDay++;
      if (d >= sunday && d <= saturday) sameWeek++;
    }
  }
  if (type.daily_max && sameDay >= type.daily_max) return false;
  if (type.weekly_max && sameWeek >= type.weekly_max) return false;
  return !host.external.some(([a, b]) => start - before < b && end + after > a);
}

function seatsLeft(host, type, start) {
  if (type.kind !== 'group') return 1;
  return type.capacity - host.bookings.filter((b) => b.type_id === type.id && b.start === start).length;
}

// Returns a sorted list of {start, hosts: [host ids], seats}.
function openSlots(type, hosts, from, to, now) {
  if (!hosts.length) return [];
  const len = type.mins * MIN, step = (type.step || type.mins) * MIN;
  const min = Math.max(from, now + type.notice_mins * MIN);
  const max = Math.min(to, now + type.horizon_days * DAY);
  if (min >= max) return [];
  const found = new Map();
  const scan = (list, group) => {
    for (const [a, b] of list) {
      for (let s = a; s + len <= b; s += step) {
        if (s < min || s >= max) continue;
        if (!group.every((h) => hostFree(h, type, s, s + len))) continue;
        const seats = seatsLeft(group[0], type, s);
        if (seats < 1) continue;
        const slot = found.get(s) || { start: s, hosts: [], seats };
        for (const h of group) if (!slot.hosts.includes(h.id)) slot.hosts.push(h.id);
        found.set(s, slot);
      }
    }
  };
  if (type.kind === 'collective') {
    let common = windows(hosts[0], min, max, type);
    for (const h of hosts.slice(1)) common = intersect(common, windows(h, min, max, type));
    scan(common, hosts);
  } else {
    for (const h of hosts) scan(windows(h, min, max, type), [h]);
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

module.exports = { openSlots, hostFree, seatsLeft, cut, intersect, windows };
