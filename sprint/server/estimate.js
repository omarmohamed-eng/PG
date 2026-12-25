// Estimating together: everyone picks a card for the same item, and nobody sees a card before they are all turned over.
import { all, get, insert, J, run, tx, update } from './db.js';
import { can, need, project, roleIn, seeItem } from './access.js';
import { metaChanged, online, tell } from './bus.js';
import { byIds, change } from './items.js';
import { overlap } from './reports.js';
import { bad, denied, minutes, now, round, uniq } from './util.js';

export const CARDS = { points: [0, 0.5, 1, 2, 3, 5, 8, 13, 21], time: [30, 60, 120, 240, 480, 960, 1440, 2400] };
/** Cards that are no size: "I cannot tell" and "I need a break". */
const SPECIAL = ['?', 'break'];
const MOST = 60, // items at one time
  AWAY = 1e5, // someone whose page has been silent this long has left; a page in the background speaks once a minute
  OVER = 12 * 36e5; // a session everybody left ends by itself

// ---- who is at the table. Only in memory: every open page says "I am here" again and again. One person may have it open twice.
const seats = new Map();
const present = (s) => {
  const here = seats.get(s.id);
  if (!here) return [];
  for (const [k, x] of here) if (Date.now() - x.at > AWAY) here.delete(k);
  return uniq([...here.values()].map((x) => x.id));
};
const sit = (s, id, page = '', at = Date.now()) => {
  const was = present(s).includes(id);
  if (!seats.has(s.id)) seats.set(s.id, new Map());
  seats.get(s.id).set(`${id} ${page}`, { id, at });
  return !was;
};
const rise = (s, id, page = '') => {
  seats.get(s.id)?.delete(`${id} ${page}`);
  return !present(s).includes(id);
};

const read = (r) =>
  r && { ...r, items: J(r.items, []), votes: J(r.votes, {}), watching: J(r.watching, []), results: J(r.results, {}), shown: !!r.shown };
const running = (projectId) =>
  read(get('SELECT * FROM estimations WHERE project_id=? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', projectId));
const keep = (s, patch) => {
  Object.assign(s, patch, { rev: s.rev + 1, updated_at: now() });
  update('estimations', s.id, {
    ...Object.fromEntries(
      Object.entries(patch).map(([k, v]) => [k, typeof v === 'boolean' ? Number(v) : v && typeof v === 'object' ? JSON.stringify(v) : v]),
    ),
    rev: s.rev,
    updated_at: s.updated_at,
  });
  return s;
};
const person = (id) => get('SELECT * FROM users WHERE id=? AND active=1', id);
const say = (s) => tell(present(s), { kind: 'estimate', projectId: s.project_id });
/** Whoever began it leads. A project admin may take that over, and so may anyone who chooses cards once the leader has left. */
const mayLead = (u, p, s) => s.lead_id !== u.id && can(u, p, 'edit') && (roleIn(u, p) === 'admin' || !present(s).includes(s.lead_id));

/** What the cards say: how far apart they are, and the card to agree on. */
export function summary(votes, cards) {
  const given = Object.values(votes),
    n = given.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!n.length) return { low: null, high: null, average: null, same: false, value: null };
  const average = n.reduce((a, b) => a + b, 0) / n.length,
    [top, times] = cards.map((c) => [c, n.filter((x) => x === c).length]).sort((a, b) => b[1] - a[1])[0];
  return {
    low: n[0],
    high: n.at(-1),
    average: round(average, 1),
    same: given.length > 1 && n.length === given.length && n[0] === n.at(-1),
    value: times * 2 > n.length ? top : cards.reduce((a, b) => (Math.abs(b - average) <= Math.abs(a - average) ? b : a)), // between two cards, the bigger one
  };
}
const inOrder = (u, ids) => {
  const order = new Map(ids.map((id, n) => [id, n]));
  return byIds(u, ids).sort((a, b) => order.get(a.id) - order.get(b.id));
};
/** Those of the items this person may see, in the order of the session, with what was agreed on. */
const listed = (u, s) =>
  inOrder(u, s.items)
    .filter((i) => !i.archivedAt)
    .map((i) => ({ ...i, agreed: s.results[i.id]?.value }));
/** Items to compare with: from the same epic or with the same words, in different sizes where there are such. */
function similar(s) {
  const item = get('SELECT * FROM items WHERE id=?', s.item_id),
    col = s.unit === 'time' ? 'estimate' : 'points';
  if (!item) return [];
  const rows = all(
      `SELECT i.id, i.summary, i.parent_id, i.type_id, i.${col} AS size, s.cat FROM items i JOIN statuses s ON s.id=i.status_id JOIN types t ON t.id=i.type_id
      WHERE i.project_id=? AND i.id<>? AND i.archived_at IS NULL AND i.${col}>0 AND t.level=0 ORDER BY i.updated_at DESC LIMIT 500`,
      s.project_id,
      item.id,
    )
      .map((r) => ({
        ...r,
        score:
          overlap(item.summary, r.summary) * 3 +
          (item.parent_id && r.parent_id === item.parent_id ? 1 : 0) +
          (r.type_id === item.type_id ? 0.4 : 0) +
          (r.cat === 'done' ? 0.3 : 0),
      }))
      .filter((r) => r.score >= 1)
      .sort((a, b) => b.score - a.score),
    sizes = new Set(),
    first = rows.filter((r) => !sizes.has(r.size) && sizes.add(r.size));
  return [...first, ...rows.filter((r) => !first.includes(r))].slice(0, 8);
}
const nearby = new Map(); // session id -> what is like its item, so that every card played does not look for it again
function compare(u, s) {
  if (nearby.get(s.id)?.item !== s.item_id)
    nearby.set(s.id, {
      item: s.item_id,
      ids: similar(s).map((r) => r.id),
    });
  return inOrder(u, nearby.get(s.id).ids)
    .slice(0, 3)
    .sort((a, b) => (s.unit === 'time' ? a.estimate - b.estimate : a.points - b.points));
}
/** Nothing is running. The people who were just at it still get to see what they agreed on. */
function closed(u, p) {
  const r = read(
    get(
      'SELECT * FROM estimations WHERE project_id=? AND ended_at>? ORDER BY ended_at DESC LIMIT 1',
      p.id,
      new Date(Date.now() - 9e5).toISOString(),
    ),
  );
  return { on: false, last: r ? { id: r.id, unit: r.unit, items: listed(u, r) } : null };
}
function table(u, p, s) {
  if (!s || s.ended_at) return closed(u, p);
  const here = present(s),
    items = listed(u, s),
    at = items.find((i) => i.id === s.item_id);
  const people = uniq([...here, ...Object.keys(s.votes).map(Number)])
    .map(person)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((x) => ({
      id: x.id,
      here: here.includes(x.id),
      chooses: can(x, p, 'edit') && !s.watching.includes(x.id),
      chose: s.votes[x.id] !== undefined,
      card: s.shown ? s.votes[x.id] : undefined,
    }));
  return {
    on: true,
    id: s.id,
    rev: s.rev,
    leadId: s.lead_id,
    lead: s.lead_id === u.id,
    mayLead: mayLead(u, p, s),
    can: can(u, p, 'edit'),
    watching: s.watching.includes(u.id),
    unit: s.unit,
    cards: [...CARDS[s.unit], ...SPECIAL],
    items,
    hidden: s.items.length - items.length,
    at: at?.id ?? null,
    shown: s.shown,
    people,
    mine: s.votes[u.id],
    sum: s.shown ? summary(s.votes, CARDS[s.unit]) : null,
    near: at ? compare(u, s) : [],
  };
}
export function open(u, projectId) {
  const p = need(u, projectId, 'view');
  return table(u, p, running(p.id));
}
/** The next item without an answer, from the current one on. */
const after = (s) => {
  const at = s.items.indexOf(s.item_id),
    turn = [...s.items.slice(at + 1), ...s.items.slice(0, at + 1)],
    live = new Set(
      all(`SELECT id FROM items WHERE archived_at IS NULL AND id IN (${s.items.map(Number).join(',') || 0})`).map((r) => r.id),
    );
  return turn.find((id) => !s.results[id] && live.has(id)) ?? null;
};

/** Begins with these items, or adds them to what the project is already estimating. */
export const start = (ctx, projectId, { items: ids, page }) =>
  tx(() => {
    const p = need(ctx.user, projectId, 'edit'),
      want = uniq((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger)),
      fit = new Set(
        byIds(ctx.user, want)
          .filter(
            (i) =>
              i.projectId === p.id &&
              !i.archivedAt &&
              get('SELECT 1 FROM types t, statuses s WHERE t.id=? AND t.level=0 AND s.id=? AND s.cat<>?', i.typeId, i.statusId, 'done'),
          )
          .map((i) => i.id),
      ),
      list = want.filter((id) => fit.has(id));
    if (!list.length) throw bad('nothing_to_estimate');
    let s = running(p.id);
    if (s) {
      keep(s, { items: uniq([...s.items, ...list]).slice(0, MOST) });
    } else {
      const at = now(),
        items = list.slice(0, MOST);
      insert('estimations', {
        project_id: p.id,
        lead_id: ctx.user.id,
        unit: p.estimate === 'time' ? 'time' : 'points',
        items: JSON.stringify(items),
        item_id: items[0],
        created_at: at,
        updated_at: at,
      });
      s = running(p.id);
      const team = all(
        "SELECT user_id id FROM project_members WHERE project_id=? UNION SELECT i.assignee_id FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.project_id=? AND s.cat<>'done' AND i.assignee_id IS NOT NULL",
        p.id,
        p.id,
      ).map((r) => person(r.id));
      tell(
        team.filter((u) => u && u.id !== ctx.user.id && can(u, p, 'edit')).map((u) => u.id),
        { kind: 'estimate', projectId: p.id, by: ctx.user.id },
      );
    }
    sit(s, ctx.user.id, page);
    metaChanged(p.id);
    say(s);
    play(s);
    return table(ctx.user, p, s);
  });

/** Every step at the table: what it needs, and what it does. A step that comes too late changes nothing and gives back the table as it is now. */
const step =
  (action, f, lead = false) =>
  (ctx, projectId, body) =>
    tx(() => {
      const p = need(ctx.user, projectId, action),
        s = running(p.id);
      if (!s) return closed(ctx.user, p);
      if (lead && s.lead_id !== ctx.user.id) throw denied('not_leading');
      if (f(s, body, ctx, p) !== false) say(s);
      return table(ctx.user, p, s);
    });
export const steps = {
  here: step('view', (s, { on = true, page }, ctx) => (on === false ? rise : sit)(s, ctx.user.id, page)),
  vote: step('edit', (s, { item, card = null, page }, ctx) => {
    if (s.item_id !== item || s.shown) return false;
    seeItem(ctx.user, item);
    if (card !== null && ![...CARDS[s.unit], ...SPECIAL].includes(card)) throw bad('bad_card');
    sit(s, ctx.user.id, page);
    const votes = { ...s.votes };
    if (card === null) delete votes[ctx.user.id];
    else votes[ctx.user.id] = card;
    return keep(s, { votes, watching: s.watching.filter((x) => x !== ctx.user.id) });
  }),
  watch: step('edit', (s, { on }, ctx) => {
    const votes = { ...s.votes },
      watching = s.watching.filter((x) => x !== ctx.user.id);
    if (on) {
      watching.push(ctx.user.id);
      if (!s.shown) delete votes[ctx.user.id];
    }
    return keep(s, { votes, watching });
  }),
  lead: step('edit', (s, body, ctx, p) => {
    if (s.lead_id === ctx.user.id) return false;
    if (!mayLead(ctx.user, p, s)) throw denied('not_leading');
    return keep(s, { lead_id: ctx.user.id });
  }),
  show: step(
    'edit',
    (s, { item }) => {
      if (s.item_id !== item || s.shown) return false;
      if (!Object.keys(s.votes).length) throw bad('no_cards');
      return keep(s, { shown: true });
    },
    true,
  ),
  again: step(
    'edit',
    (s, { item }) => {
      if (s.item_id !== item || !s.shown) return false;
      const { value } = summary(s.votes, CARDS[s.unit]);
      keep(s, { votes: {}, shown: false });
      return play(s, value);
    },
    true,
  ),
  /** The number they agreed on goes to the item, and the next one comes up. After the last one it is over. */
  save: step(
    'edit',
    (s, { item, value }, ctx) => {
      if (s.item_id !== item) return false;
      const v = s.unit === 'time' ? minutes(value) : Number(value);
      if (v === null || value === '' || value === null || !Number.isFinite(v) || v < 0 || v > 1e5) throw bad('bad_number');
      change({ ...ctx, via: 'estimate' }, item, s.unit === 'time' ? { estimate: v } : { points: v });
      keep(s, { results: { ...s.results, [item]: { value: v, votes: s.votes } } });
      const next = after(s);
      if (next === null) {
        finish(s);
        return false;
      }
      keep(s, { item_id: next, votes: {}, shown: false });
      return play(s);
    },
    true,
  ),
  go: step(
    'edit',
    (s, { item }) => {
      if (!s.items.includes(item) || s.item_id === item) return false;
      keep(s, { item_id: item, votes: {}, shown: false });
      return play(s);
    },
    true,
  ),
};
export const end = (ctx, projectId) =>
  tx(() => {
    const p = need(ctx.user, projectId, 'edit'),
      s = running(p.id);
    if (s) {
      if (s.lead_id !== ctx.user.id && !mayLead(ctx.user, p, s)) throw denied('not_leading');
      finish(s);
    }
    return closed(ctx.user, p);
  });
function finish(s) {
  s.ended_at = now();
  update('estimations', s.id, { ended_at: s.ended_at });
  say(s);
  seats.delete(s.id);
  nearby.delete(s.id);
  metaChanged(s.project_id);
}
/** Ends what everybody left long ago, so that its line does not stay on the project's pages. */
export function tidy() {
  for (const r of all('SELECT * FROM estimations WHERE ended_at IS NULL AND updated_at<?', new Date(Date.now() - OVER).toISOString()))
    if (!present(r).length) finish(r);
  run('DELETE FROM estimations WHERE ended_at<?', new Date(Date.now() - 90 * 864e5).toISOString());
}

/** On the try-out site the rest of the team is played by the program, so that one visitor can see it live. */
function play(s, agreed = null) {
  if (process.env.DEMO !== '1' || !s.item_id) return true;
  const p = project(s.project_id),
    item = s.item_id,
    cards = CARDS[s.unit],
    really = new Set(online()),
    team = all(
      "SELECT u.*, count(*) n FROM items i JOIN users u ON u.id=i.assignee_id JOIN statuses t ON t.id=i.status_id WHERE i.project_id=? AND u.active=1 AND t.cat<>'done' GROUP BY u.id ORDER BY n DESC, u.id",
      s.project_id,
    )
      .filter((u) => u.id !== s.lead_id && !really.has(u.id) && can(u, p, 'edit'))
      .slice(0, 4);
  const known = similar(s)
      .slice(0, 3)
      .sort((a, b) => a.size - b.size),
    near = (v) => cards.reduce((a, b, k) => (Math.abs(b - v) < Math.abs(cards[a] - v) ? k : a), 0),
    middle = known.length ? near(known[known.length >> 1].size) : 3 + (item % 3);
  team.forEach((u, n) => {
    const spread = [0, 1, 0, -1][(item + n) % 4],
      card = agreed == null ? cards[Math.max(1, Math.min(cards.length - 1, middle + spread))] : agreed;
    setTimeout(
      () => {
        const x = running(p.id);
        if (x?.id !== s.id) return;
        sit(x, u.id, 'played', Date.now() + 36e5);
        if (x.item_id === item && !x.shown && x.votes[u.id] === undefined) keep(x, { votes: { ...x.votes, [u.id]: card } });
        say(x);
      },
      1400 + n * 1300 + ((item * 7 + n * 5) % 9) * 160,
    ).unref();
  });
  return true;
}
