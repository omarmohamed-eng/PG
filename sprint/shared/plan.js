// Planning maths used by the Plans page: how full each team is, which dates break a dependency, dates that fit,
// and how today's dates stand against the promised ones.
import { addDays, daysBetween, dow, maxDay, minDay } from './dates.js';

export const DEFAULT_POINTS = 3; // for work nobody has estimated yet
const workday = (off) => (d) => !off.includes(dow(d));
const next = (d, ok) => {
  let x = d;
  for (let n = 0; !ok(x) && n < 30; n++) x = addDays(x, 1);
  return x;
};

/** The dates to draw for an item. soft says they are not its own: 'sprint', 'kids', 'start' or 'due'. big: it holds other items. */
export function datesIn(i, kids = [], { big, sprint } = {}) {
  if (i.start && i.due) return { start: i.start, due: i.due < i.start ? i.start : i.due };
  if (i.due) return { start: addDays(i.due, big ? -13 : -2), due: i.due, soft: 'start' };
  if (i.start) return { start: i.start, due: addDays(i.start, big ? 13 : 2), soft: 'due' };
  if (sprint?.start && sprint.end) return { start: sprint.start, due: sprint.end, soft: 'sprint' };
  const k = kids.filter(Boolean);
  return k.length ? { start: minDay(...k.map((x) => x.start)), due: maxDay(...k.map((x) => x.due)), soft: 'kids' } : null;
}
/** The dates of every item in a list, whatever is folded or filtered: Map(id → dates or null). look: { big(i), sprint(id) }. */
export function barsOf(items, look) {
  const out = new Map(),
    kids = new Map();
  for (const i of items) if (i.parentId) kids.set(i.parentId, [...(kids.get(i.parentId) || []), i]);
  const bar = (i) => {
    if (!out.has(i.id)) {
      out.set(i.id, null); // an item that ends up above itself has no dates from there
      out.set(i.id, datesIn(i, (kids.get(i.id) || []).map(bar), { big: look.big(i), sprint: i.sprintId && look.sprint(i.sprintId) }));
    }
    return out.get(i.id);
  };
  items.forEach(bar);
  return out;
}
/**
 * How things stand against a promise. was: { id: [start, due] }; now: Map(id → { due, done, dropped }), where done is the day it was
 * finished; since: the day of the promise. Returns Map(id → { state, by, was, end, open }): later, early or same by so many days,
 * none (it lost its date), out (it left the plan) or new (it was not promised). open: its day has passed and it is not finished.
 */
export function standing(was, now, { today, since }) {
  const out = new Map();
  for (const [id, [, due]] of Object.entries(was)) {
    const n = now.get(Number(id));
    if (!n || n.dropped) out.set(Number(id), { state: 'out', was: due });
    else if (!n.done && !n.due) out.set(Number(id), { state: 'none', was: due });
    else {
      const open = !n.done && n.due < today,
        end = n.done || (open ? today : n.due),
        by = daysBetween(due, end);
      out.set(Number(id), { state: by > 0 ? 'later' : by < 0 ? 'early' : 'same', by, was: due, end, ...(open && { open }) });
    }
  }
  for (const [id, n] of now)
    if (!was[id] && !n.dropped && (n.done ? n.done > since : n.due)) out.set(id, { state: 'new', end: n.done || n.due });
  return out;
}

/** Two-week (or other) blocks from a starting day. */
export function blocks(from, count, days = 14) {
  return Array.from({ length: count }, (_, n) => ({ from: addDays(from, n * days), to: addDays(from, (n + 1) * days - 1) }));
}

/** Points each team has in each block. Work is spread evenly over the working days of an item. */
export function capacity(items, teams, spans, { off = [5, 6], blockDays = 14 } = {}) {
  const ok = workday(off),
    rows = new Map(teams.map((t) => [t.id, { team: t, load: spans.map(() => 0), items: spans.map(() => []) }]));
  for (const i of items) {
    const r = rows.get(i.teamId);
    if (!r || i.done || i.level > 0 || !i.start || !i.due) continue;
    const days = [];
    for (let d = i.start; d <= i.due && days.length < 800; d = addDays(d, 1)) if (ok(d)) days.push(d);
    if (!days.length) days.push(i.start);
    const each = (i.points ?? DEFAULT_POINTS) / days.length;
    spans.forEach((s, n) => {
      const k = days.filter((d) => d >= s.from && d <= s.to).length;
      if (k) {
        r.load[n] += k * each;
        r.items[n].push(i.id);
      }
    });
  }
  return [...rows.values()].map((r) => ({
    ...r,
    load: r.load.map((x) => Math.round(x * 10) / 10),
    capacity: (r.team.capacity * blockDays) / 14,
  }));
}
/** Pairs where the blocked work starts before its blocker is finished. */
export function clashes(items) {
  const m = new Map(items.map((i) => [i.id, i])),
    out = [];
  for (const a of items)
    if (!a.done)
      for (const id of a.blocks || []) {
        const b = m.get(id);
        if (b && !b.done && a.due && b.start && b.start <= a.due) out.push({ from: a.id, to: b.id });
      }
  return out;
}

/**
 * Dates that respect dependencies, order and how much each team can take.
 * what: 'empty' fills only missing dates, 'all' moves everything not finished. Returns { id: { start, due } }.
 */
export function schedule(items, teams, { from, what = 'empty', off = [5, 6] }) {
  const ok = workday(off),
    team = new Map(teams.map((t) => [t.id, t])),
    used = new Map(),
    out = {},
    by = new Map(items.map((i) => [i.id, { ...i }]));
  const kids = new Map();
  for (const i of by.values()) if (by.has(i.parentId)) kids.set(i.parentId, [...(kids.get(i.parentId) || []), i]);
  const leaf = [...by.values()].filter((i) => !i.done && !kids.has(i.id)),
    before = new Map(leaf.map((i) => [i.id, []]));
  const leavesOf = (id) => {
    const k = kids.get(id);
    return k ? k.flatMap((x) => leavesOf(x.id)) : [id];
  };
  for (const a of by.values())
    if (!a.done)
      for (const b of a.blocks || [])
        if (by.has(b))
          for (const y of leavesOf(b)) for (const x of leavesOf(a.id)) if (before.has(y) && before.has(x) && x !== y) before.get(y).push(x);
  const cap = (id) => {
    const t = team.get(id);
    return t ? { day: t.capacity / 10, one: t.capacity / 10 / Math.max(1, t.size || 1) } : { day: Infinity, one: 1 };
  };
  const days = (id) => {
    if (!used.has(id)) used.set(id, new Map());
    return used.get(id);
  };
  const keep = (i) => i.start && i.due && what === 'empty';
  for (const i of leaf)
    if (keep(i)) {
      const l = [];
      for (let d = i.start; d <= i.due && l.length < 800; d = addDays(d, 1)) if (ok(d)) l.push(d);
      const u = days(i.teamId);
      for (const d of l) u.set(d, (u.get(d) || 0) + (i.points ?? DEFAULT_POINTS) / l.length);
    }
  const placed = new Set(),
    going = new Set();
  const place = (id) => {
    if (placed.has(id) || going.has(id)) return;
    going.add(id);
    const i = by.get(id);
    for (const b of before.get(id) || []) place(b);
    going.delete(id);
    placed.add(id);
    if (keep(i)) return;
    let d = maxDay(
      from,
      ...(before.get(id) || [])
        .map((b) => by.get(b).due)
        .filter(Boolean)
        .map((x) => addDays(x, 1)),
    );
    if (i.prog && i.start && what === 'all') d = i.start < d ? i.start : d;
    else if (what === 'empty' && i.start) d = maxDay(d, i.start);
    d = next(d, ok);
    const c = cap(i.teamId),
      u = days(i.teamId);
    let left = i.points ?? DEFAULT_POINTS,
      start = null,
      end = d;
    for (let n = 0; left > 1e-9 && n < 900; n++, d = addDays(d, 1)) {
      if (!ok(d)) continue;
      const free = Math.min(c.one, c.day - (u.get(d) || 0), left);
      if (free <= 1e-9) continue;
      start ||= d;
      end = d;
      u.set(d, (u.get(d) || 0) + free);
      left -= free;
    }
    i.start = start || d;
    i.due = end;
    out[id] = { start: i.start, due: i.due };
  };
  [...leaf].sort((a, b) => (b.prog ? 1 : 0) - (a.prog ? 1 : 0) || a.order - b.order).forEach((i) => place(i.id));
  const up = (i) => {
    const k = kids.get(i.id) || [];
    k.forEach(up);
    if (!k.length || i.done) return;
    const s = minDay(...k.map((x) => x.start)),
      e = maxDay(...k.map((x) => x.due));
    if (!s || !e || (what === 'empty' && i.start && i.due)) return;
    if (s !== i.start || e !== i.due) out[i.id] = { start: s, due: e };
    i.start = s;
    i.due = e;
  };
  for (const i of by.values()) if (!by.has(i.parentId)) up(i);
  for (const id of Object.keys(out)) {
    const o = items.find((i) => i.id === Number(id));
    if (o.start === out[id].start && o.due === out[id].due) delete out[id];
  }
  return out;
}
