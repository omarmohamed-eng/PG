// A search as a private address. Google Sheets and Excel read it again and again, without anyone signing in.
import { isAdmin } from './access.js';
import { cells, csvOf, isColumn } from './admin.js';
import { audit } from './audit.js';
import { all, get, insert, J, run, setting, update, val } from './db.js';
import * as items from './items.js';
import { compile } from './jql.js';
import { bad, clockOf, denied, line, missing, now, round, token, uniq } from './util.js';

const out = (l) => ({
  id: l.id,
  token: l.token,
  name: l.name,
  jql: l.jql,
  filterId: l.filter_id,
  cols: J(l.cols, []),
  hits: l.hits,
  lastAt: l.last_at,
  createdAt: l.created_at,
});
export const mine = (u) => all('SELECT * FROM live WHERE user_id=? ORDER BY id DESC', u.id).map(out);
/** For admins: which links there are and whose, without the addresses themselves. */
export function everyone(u) {
  if (!isAdmin(u)) throw denied();
  return all('SELECT * FROM live ORDER BY id DESC').map((l) => {
    const { token: _, ...x } = out(l);
    return { ...x, userId: l.user_id };
  });
}
const filterOf = (u, id) => (id ? get('SELECT * FROM filters WHERE id=? AND (owner_id=? OR shared=1)', Number(id), u.id) : null);
function clean(u, b, old) {
  const row = {};
  if (b.name !== undefined || !old) row.name = line(b.name, 80) || 'Items';
  if (b.filterId !== undefined || b.jql !== undefined || !old) {
    const f = filterOf(u, b.filterId);
    row.filter_id = f?.id ?? null;
    row.jql = String(f ? f.jql : (b.jql ?? ''));
    compile(row.jql, u);
  }
  if (b.cols !== undefined || !old) {
    row.cols = (b.cols || [])
      .filter(([id]) => isColumn(String(id)))
      .slice(0, 60)
      .map(([id, head]) => [String(id), line(head, 80) || String(id)]);
    if (!row.cols.length) throw bad('no_columns');
  }
  return row;
}
export function make(ctx, b) {
  if (ctx.user.role === 'guest') throw denied();
  if (!setting('live', true)) throw bad('live_off');
  if (val('SELECT count(*) FROM live WHERE user_id=?', ctx.user.id) >= 50) throw bad('too_many_links');
  const row = clean(ctx.user, b),
    id = insert('live', { ...row, user_id: ctx.user.id, token: token(24), created_at: now() });
  audit(ctx, 'security', 'live link made', row.name, row.jql);
  return out(get('SELECT * FROM live WHERE id=?', id));
}
export function change(ctx, id, b) {
  const l = get('SELECT * FROM live WHERE id=? AND user_id=?', Number(id), ctx.user.id);
  if (!l) throw missing();
  update('live', l.id, clean(ctx.user, b, l));
  return out(get('SELECT * FROM live WHERE id=?', l.id));
}
export function drop(ctx, id) {
  const l = get('SELECT * FROM live WHERE id=?', Number(id));
  if (!l || (l.user_id !== ctx.user.id && !isAdmin(ctx.user))) throw missing();
  run('DELETE FROM live WHERE id=?', l.id);
  audit(ctx, 'security', 'live link turned off', l.name, l.jql);
}

const hours = (n) => (n == null ? '' : round(n / 60, 2)),
  when = (iso) => (iso ? clockOf(iso) : '');
/** Columns that a sheet can count with: time in hours, and moments in the company's time. */
const SAID = {
  estimate: (i) => hours(i.estimate),
  spent: (i) => hours(i.spent),
  remaining: (i) => hours(i.remaining),
  created: (i) => when(i.createdAt),
  updated: (i) => when(i.updatedAt),
  resolved: (i) => when(i.resolvedAt),
};
/** The titles of the items above these, where everyone who sees the project may read them. */
const above = (u, list) =>
  new Map(
    items
      .byIds(u, uniq(list.map((i) => i.parentId).filter(Boolean)))
      .filter((i) => !i.securityId)
      .map((i) => [i.id, i.summary]),
  );
/** What the address gives: the search as its maker may see it now, without items that only some people may see. */
export function csv(key) {
  const l = get('SELECT * FROM live WHERE token=?', String(key)),
    u = l && get("SELECT * FROM users WHERE id=? AND active=1 AND role<>'guest'", l.user_id);
  if (!u || !setting('live', true)) throw missing();
  const jql = filterOf(u, l.filter_id)?.jql ?? l.jql,
    cols = J(l.cols, []);
  update('live', l.id, { jql, hits: l.hits + 1, last_at: now() });
  try {
    const found = items.search(u, jql, { limit: 5000, open: true }).items,
      up = above(u, found);
    return csvOf([
      cols.map((c) => c[1]),
      ...cells(
        found,
        cols.map((c) => c[0]),
        { ...SAID, parent: (i) => up.get(i.parentId) ?? '' },
      ),
    ]);
  } catch (e) {
    // Something the search names is gone. The sheet says so, where an error would only show #N/A.
    if (e.code === 'bad_query') return csvOf([[`The search of this link does not work any more. ${e.extra.message}`]]);
    throw e;
  }
}
