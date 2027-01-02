// Team tools: each team's sheets, dashboards and programs in one place. The teams, the clients and the first tools come from
// teams.json in the data folder on the server, because this code is public. After that people add and change tools on the page.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const KINDS = [
  [/^docs\.google\.com\/spreadsheets\//, 'sheet'], [/^docs\.google\.com\/presentation\//, 'slides'], [/^docs\.google\.com\/document\//, 'doc'],
  [/^docs\.google\.com\/forms\//, 'form'], [/^forms\.gle\//, 'form'], [/^drive\.google\.com\//, 'folder'],
];
export const kindOf = (url) => { const u = new URL(url), at = u.hostname + u.pathname; return KINDS.find(([re]) => re.test(at))?.[1] || 'site'; };
const plain = (url) => { const u = new URL(url); return (u.host + u.pathname).replace(/\/+$/, '') + u.hash; };
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const bad = (error, status = 400) => Object.assign(new Error(error), { status, public: error });

/** A link people may save: https only, and never one that carries a password. */
function link(v) {
  let u;
  try { u = new URL(text(v, 2000)); } catch { throw bad('bad_link'); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) throw bad('bad_link');
  return u.href;
}

export function makeTeams({ db, dataDir, catalog, allowed, titlesUrl = 'https://docs.google.com' }) {
  db.exec(`CREATE TABLE IF NOT EXISTS people(email TEXT PRIMARY KEY, team TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tools(id INTEGER PRIMARY KEY, seed TEXT UNIQUE, team TEXT NOT NULL, app TEXT, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL, url TEXT NOT NULL, icon TEXT, color TEXT, parts TEXT NOT NULL DEFAULT '[]', main INTEGER NOT NULL DEFAULT 0, by_email TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, gone_at INTEGER);`);
  const none = { teams: [], clients: [], managers: [], tools: [], staff_domain: '' }, path = join(dataDir, 'teams.json'), apps = new Map(catalog.apps.map((a) => [a.id, a]));
  let c = none;
  if (existsSync(path)) {
    try {
      c = { ...none, ...JSON.parse(readFileSync(path, 'utf8')) };
      const add = db.prepare('INSERT OR IGNORE INTO tools(seed, team, app, name, about, client, kind, url, icon, color, parts, main, at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
      db.exec('BEGIN');
      // A tool from the file goes in once. Later changes on the page, a removal too, win over the file.
      for (const t of c.tools) {
        const a = t.app ? apps.get(t.app) : null;
        if (!t.key || !c.teams.some((x) => x.id === t.team) || (t.app && !a)) throw new Error(`bad tool: ${t.key}`);
        const url = link(a ? a.url : t.url);
        add.run(t.key, t.team, t.app || null, t.name || a.name, t.about ?? a?.about ?? '', t.client || '', a ? 'app' : t.kind || kindOf(url), url, t.icon || null, t.color || null, JSON.stringify((t.parts || []).map((p) => ({ name: p.name, url: link(p.url) }))), t.main ? 1 : 0, Date.now());
      }
      db.exec('COMMIT');
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      c = none;
      console.error('[teams.json] left out:', e.message);
    }
  }
  const managers = new Set(c.managers.map((x) => x.toLowerCase())), domain = c.staff_domain.toLowerCase();
  const teamFrom = (name) => c.teams.find((t) => (t.names || [t.id]).some((n) => n.toLowerCase() === String(name || '').trim().toLowerCase()))?.id;
  const teamOf = (email) => { const t = db.prepare('SELECT team FROM people WHERE email=?').get(email)?.team; return c.teams.some((x) => x.id === t) ? t : ''; };
  const isStaff = (email) => !!domain && email.endsWith(`@${domain}`);

  /** What a person may see: everyone on a team sees all teams but the locked ones, which only managers open. */
  function rights(me) {
    const manager = managers.has(me.email), team = teamOf(me.email);
    return { manager, team, full: allowed.has(me.email), teams: c.teams.filter((t) => !t.locked || manager) };
  }
  const canEdit = (r, t) => r.teams.some((x) => x.id === t.team) && (r.manager || (!!r.team && r.team === t.team));
  const live = (r) => db.prepare('SELECT * FROM tools WHERE gone_at IS NULL ORDER BY main DESC, id').all().filter((t) => r.teams.some((x) => x.id === t.team));
  const find = (r, id) => { const t = db.prepare('SELECT * FROM tools WHERE id=?').get(Number(id) || 0); if (!t || !r.teams.some((x) => x.id === t.team)) throw bad('no_tool', 404); if (!canEdit(r, t)) throw bad('not_yours', 403); return t; };

  function list(me, { cover, down }) {
    const r = rights(me);
    return {
      me: { name: me.name, email: me.email, team: r.team, manager: r.manager, full: r.full },
      teams: r.teams.map((t) => ({ id: t.id, name: t.name, icon: t.icon, color: t.color, locked: !!t.locked, edit: canEdit(r, { team: t.id }) })), clients: c.clients,
      tools: live(r).map((t) => {
        const a = t.app && apps.get(t.app);
        return { id: t.id, team: t.team, name: t.name, about: t.about, client: t.client, kind: t.kind, url: t.url, main: !!t.main, parts: JSON.parse(t.parts), by: t.by_name, icon: t.icon || a?.icon || '', color: t.color || a?.color || '', cover: a && cover(a.id) ? a.id : '', down: !!a && down(a.id) };
      }),
    };
  }
  function save(me, b) {
    const r = rights(me), old = b.id ? find(r, b.id) : null, url = link(b.url), name = text(b.name, 80), team = text(b.team, 40), client = text(b.client, 40);
    if (!name) throw bad('no_name');
    if (!canEdit(r, { team })) throw bad('not_yours', 403);
    if (client && !c.clients.some((x) => x.id === client)) throw bad('no_client');
    const twin = live(r).find((t) => t.team === team && t.id !== old?.id && t.url === url);
    if (twin) throw bad('already_there', 409);
    const app = catalog.apps.find((a) => plain(a.url) === plain(url)), same = old && old.url === url;
    const v = [team, same ? old.app : app?.id || null, name, text(b.about, 120), client, same ? old.kind : app ? 'app' : kindOf(url), url, same ? old.icon : null, same ? old.color : null, same ? old.parts : '[]'];
    let id = old?.id;
    db.exec('BEGIN');
    try {
      if (old) db.prepare('UPDATE tools SET team=?, app=?, name=?, about=?, client=?, kind=?, url=?, icon=?, color=?, parts=? WHERE id=?').run(...v, id);
      else id = Number(db.prepare('INSERT INTO tools(team, app, name, about, client, kind, url, icon, color, parts, by_email, by_name, at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...v, me.email, me.name, Date.now()).lastInsertRowid);
      if (b.main) db.prepare('UPDATE tools SET main=0 WHERE team=?').run(team);
      db.prepare('UPDATE tools SET main=? WHERE id=?').run(b.main ? 1 : 0, id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { id };
  }
  function remove(me, b) {
    const t = find(rights(me), b.id);
    db.prepare('UPDATE tools SET gone_at=?, main=CASE WHEN ? THEN 0 ELSE main END WHERE id=?').run(b.back ? null : Date.now(), b.back ? 1 : 0, t.id);
    return { ok: true };
  }
  /** The name of a Google file, when anyone with the link may open it. The address is built here, so nothing else can be reached. */
  async function look(me, b) {
    const r = rights(me);
    if (!r.manager && !r.team) throw bad('not_yours', 403);
    const url = link(b.url), app = catalog.apps.find((a) => plain(a.url) === plain(url)), kind = app ? 'app' : kindOf(url);
    if (app) return { kind, name: app.name, about: app.about };
    const m = /^https:\/\/docs\.google\.com\/(spreadsheets|presentation|document)\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(url);
    let name = '';
    if (m) try {
      const a = await fetch(`${titlesUrl}/${m[1]}/d/${m[2]}/edit`, { redirect: 'manual', signal: AbortSignal.timeout(6000) });
      if (a.status === 200) {
        let s = '';
        const d = new TextDecoder();
        for await (const x of a.body) if ((s += d.decode(x, { stream: true })).includes('</title>') || s.length > 4e5) break;
        name = text((/<title>([^<]*)<\/title>/.exec(s)?.[1] || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(n, 0x10ffff))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s-\s[^-]*Google[^-]*$/, ''), 80);
      } else await a.body?.cancel();
    } catch { /* the person types the name */ }
    return { kind, name, about: '' };
  }
  return {
    on: c.teams.length > 0, isStaff, teamFrom, teamOf, rights, list, save, remove, look,
    remember: (email, team) => db.prepare('INSERT INTO people VALUES(?,?) ON CONFLICT DO UPDATE SET team=excluded.team').run(email, team),
    forget: (email) => db.prepare('DELETE FROM people WHERE email=?').run(email),
    seesCover: (me, app) => live(rights(me)).some((t) => t.app === app),
  };
}
