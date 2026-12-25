// The welcome of a project: a few words and first steps for someone who opens it the first time. Each person ticks alone.
import { all, get, J, run } from './db.js';
import { can, need, project } from './access.js';
import { metaChanged } from './bus.js';
import { bad, cleanHtml, missing, now, plain, token } from './util.js';
import { visit } from './workspace.js';

const MOST = 10;
const PAGES = ['summary', 'timeline', 'backlog', 'board', 'calendar', 'reports', 'list', 'tests', 'releases', 'forms', 'dev', 'mine'];
/** Where a step leads: a page of the project (kept without the key, so it works in a copy too), an address, a page of the program or an item. */
function target(to, key) {
  const x = String(to ?? '').trim(),
    [, of, page] = /^(?:page:|#\/p\/([a-z0-9]+)\/)([a-z]+)$/i.exec(x) || [];
  if (!x) return null;
  if (PAGES.includes(page) && (!of || of.toUpperCase() === key.toUpperCase())) return `page:${page}`;
  if (/^#\/[\w\-./?=&%+:~]*$/.test(x)) return x;
  if (/^[a-z][a-z0-9]{1,9}-\d{1,9}$/i.test(x)) return x.toUpperCase();
  const url = /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(x) ? `https://${x}` : x;
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) return url.slice(0, 1000);
  throw bad('bad_url');
}
const stored = (pid) => {
  const w = get('SELECT * FROM welcomes WHERE project_id=?', pid);
  return w && { ...w, steps: J(w.steps, []) };
};
const mark_ = (u, pid) => {
  const m = get('SELECT * FROM welcomed WHERE user_id=? AND project_id=?', u.id, pid);
  return m && { hidden: !!m.hidden, done: J(m.done, []) };
};
const keep = (u, pid, { done = [], hidden = false }) =>
  run(
    'INSERT INTO welcomed (user_id, project_id, done, hidden, at) VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET done=excluded.done, hidden=excluded.hidden',
    u.id,
    pid,
    JSON.stringify(done),
    hidden ? 1 : 0,
    now(),
  );
const progress = (w, m, first) =>
  m.hidden ? null : { first, left: w.steps.filter((s) => !m.done.includes(s.id)).length, n: w.steps.length };

/** Someone opens a project. Says whether this is the first time, and how many steps are left; null when there is nothing to show. */
export function arrive(u, pid) {
  const p = need(u, Number(pid), 'view'),
    known = get("SELECT 1 FROM visits WHERE user_id=? AND kind='project' AND ref_id=?", u.id, p.id),
    w = stored(p.id);
  visit(u, 'project', p.id);
  if (!w?.live || p.archived_at) return null;
  const m = mark_(u, p.id);
  if (m) return progress(w, m, false);
  if (known || p.created_by === u.id) return null; // knew the project before it had a welcome, or made it
  keep(u, p.id, {});
  return progress(w, { done: [] }, true);
}
/** What is written, with this person's ticks. A welcome that is off is only for the people who run the project. */
export function page(u, pid) {
  const p = need(u, Number(pid), 'view'),
    w = stored(p.id),
    runs = can(u, p, 'manage');
  if (!w || (!w.live && !runs)) return { live: false };
  const ids = w.steps.map((s) => s.id);
  return {
    live: !!w.live,
    title: w.title,
    body: w.body,
    steps: w.steps,
    done: (mark_(u, p.id)?.done || []).filter((x) => ids.includes(x)),
    updatedAt: w.updated_at,
  };
}
/** Whether a file is a picture in the welcome of a project that this person may see. */
export const shows = (u, fileId) =>
  all('SELECT project_id id FROM welcomes WHERE live=1 AND instr(body, ?)', `/api/files/${Number(fileId)}/`).some((w) =>
    can(u, project(w.id), 'view'),
  );
export function write(ctx, pid, b) {
  const p = need(ctx.user, Number(pid), 'manage'),
    list = (b.steps || []).filter((s) => String(s.text || '').trim());
  if (list.length > MOST) throw bad('too_many_steps');
  const ids = new Set();
  const steps = list.map((s) => {
    const id = /^[\w-]{4,20}$/.test(s.id || '') && !ids.has(s.id) ? s.id : token(6);
    ids.add(id);
    return { id, text: String(s.text).trim().slice(0, 160), to: target(s.to, p.key) };
  });
  const body = cleanHtml(b.body).slice(0, 100000);
  if (b.live && !plain(body) && !/<img\b/.test(body) && !steps.length) throw bad('nothing_to_show');
  run(
    'INSERT INTO welcomes (project_id, live, title, body, steps, by_id, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET live=excluded.live, title=excluded.title, body=excluded.body, steps=excluded.steps, by_id=excluded.by_id, updated_at=excluded.updated_at',
    p.id,
    b.live ? 1 : 0,
    String(b.title || '')
      .trim()
      .slice(0, 120),
    body,
    JSON.stringify(steps),
    ctx.user.id,
    now(),
  );
  metaChanged(p.id);
}
/** One person ticks a step, or puts the welcome away. Answers like arrive(). */
export function mark(u, pid, b) {
  const p = need(u, Number(pid), 'view'),
    w = stored(p.id);
  if (!w || (!w.live && !can(u, p, 'manage'))) throw missing();
  const m = mark_(u, p.id) || { done: [], hidden: false };
  if (b.step !== undefined) {
    if (!w.steps.some((s) => s.id === b.step)) throw missing();
    m.done = b.on ? [...new Set([...m.done, b.step])] : m.done.filter((x) => x !== b.step);
  }
  if (b.hidden !== undefined) m.hidden = !!b.hidden;
  keep(u, p.id, m);
  return progress(w, m, false);
}
