// The database file, its tables, and short helpers around node:sqlite.
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const DATA = path.resolve(process.env.DATA_DIR || 'data')
export const FILES = path.join(DATA, 'files')
fs.mkdirSync(FILES, { recursive: true })
export const sql = new DatabaseSync(path.join(DATA, 'docs.db'))
sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=OFF')

const MIGRATIONS = [`
CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, avatar TEXT, color TEXT, pass TEXT, prefs TEXT NOT NULL DEFAULT '{}', ct INTEGER, seen INTEGER, off INTEGER DEFAULT 0);
CREATE TABLE sessions(id TEXT PRIMARY KEY, user TEXT NOT NULL, ct INTEGER, seen INTEGER, ua TEXT, ip TEXT);
CREATE TABLE ws(id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, settings TEXT NOT NULL DEFAULT '{}', ct INTEGER);
CREATE TABLE members(ws TEXT, user TEXT, role TEXT NOT NULL, ct INTEGER, PRIMARY KEY(ws, user));
CREATE TABLE invites(id TEXT PRIMARY KEY, ws TEXT, email TEXT, role TEXT, page TEXT, level TEXT, by TEXT, ct INTEGER, until INTEGER, used INTEGER);
CREATE TABLE groups(id TEXT PRIMARY KEY, ws TEXT, name TEXT, icon TEXT, users TEXT NOT NULL DEFAULT '[]');
CREATE TABLE spaces(id TEXT PRIMARY KEY, ws TEXT, name TEXT, icon TEXT, descr TEXT, kind TEXT, pos TEXT, settings TEXT NOT NULL DEFAULT '{}', members TEXT NOT NULL DEFAULT '[]', arch INTEGER, ct INTEGER);
CREATE TABLE pages(id TEXT PRIMARY KEY, ws TEXT NOT NULL, kind TEXT NOT NULL, parent TEXT, space TEXT, owner TEXT, title TEXT NOT NULL DEFAULT '', icon TEXT, cover TEXT, pos TEXT, opt TEXT NOT NULL DEFAULT '{}', props TEXT NOT NULL DEFAULT '{}',
  tpl INTEGER DEFAULT 0, num INTEGER, ct INTEGER, cb TEXT, et INTEGER, eb TEXT, trashed INTEGER, tby TEXT, verify TEXT, pub TEXT, restricted INTEGER DEFAULT 0, img TEXT, empty INTEGER DEFAULT 1);
CREATE INDEX pages_parent ON pages(parent);
CREATE TABLE docs(id TEXT PRIMARY KEY, state BLOB, json TEXT, txt TEXT, et INTEGER);
CREATE TABLE doc_log(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, upd BLOB NOT NULL);
CREATE INDEX doc_log_id ON doc_log(id);
CREATE TABLE dbs(id TEXT PRIMARY KEY, props TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', next INTEGER NOT NULL DEFAULT 1);
CREATE TABLE views(id TEXT PRIMARY KEY, owner TEXT NOT NULL, db TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', type TEXT NOT NULL, icon TEXT, cfg TEXT NOT NULL DEFAULT '{}', pos TEXT, by TEXT, dash TEXT);
CREATE TABLE grants(page TEXT, kind TEXT, sid TEXT, level TEXT, until INTEGER, ct INTEGER, by TEXT, PRIMARY KEY(page, kind, sid));
CREATE TABLE threads(id TEXT PRIMARY KEY, page TEXT NOT NULL, block TEXT, quote TEXT, prop TEXT, done INTEGER, dby TEXT, by TEXT, ct INTEGER);
CREATE INDEX threads_page ON threads(page);
CREATE TABLE comments(id TEXT PRIMARY KEY, thread TEXT NOT NULL, by TEXT, ct INTEGER, et INTEGER, body TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]', reacts TEXT NOT NULL DEFAULT '{}');
CREATE INDEX comments_thread ON comments(thread);
CREATE TABLE notifs(id TEXT PRIMARY KEY, user TEXT NOT NULL, ws TEXT, kind TEXT, page TEXT, by TEXT, data TEXT NOT NULL DEFAULT '{}', ct INTEGER, read INTEGER, arch INTEGER);
CREATE INDEX notifs_user ON notifs(user, ct);
CREATE TABLE reminders(id TEXT PRIMARY KEY, page TEXT, src TEXT, user TEXT, at INTEGER, text TEXT, done INTEGER);
CREATE INDEX reminders_at ON reminders(done, at);
CREATE TABLE favs(user TEXT, page TEXT, pos TEXT, PRIMARY KEY(user, page));
CREATE TABLE recents(user TEXT, page TEXT, at INTEGER, PRIMARY KEY(user, page));
CREATE TABLE follows(user TEXT, page TEXT, lvl TEXT, PRIMARY KEY(user, page));
CREATE TABLE snaps(id TEXT PRIMARY KEY, page TEXT NOT NULL, ct INTEGER, by TEXT, title TEXT, data BLOB, note TEXT);
CREATE INDEX snaps_page ON snaps(page, ct);
CREATE TABLE files(id TEXT PRIMARY KEY, ws TEXT, page TEXT, name TEXT, mime TEXT, size INTEGER, by TEXT, ct INTEGER, open INTEGER DEFAULT 0, sha TEXT);
CREATE TABLE autos(id TEXT PRIMARY KEY, db TEXT NOT NULL, name TEXT, active INTEGER, any TEXT, triggers TEXT, view TEXT, actions TEXT, by TEXT, last INTEGER, err TEXT, next INTEGER);
CREATE TABLE auto_runs(id TEXT PRIMARY KEY, auto TEXT, page TEXT, ct INTEGER, ok INTEGER, msg TEXT);
CREATE INDEX auto_runs_auto ON auto_runs(auto, ct);
CREATE TABLE tokens(id TEXT PRIMARY KEY, user TEXT, ws TEXT, name TEXT, hash TEXT UNIQUE, scope TEXT, ct INTEGER, used INTEGER);
CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT, ws TEXT, user TEXT, kind TEXT, page TEXT, data TEXT, ip TEXT, ct INTEGER);
CREATE INDEX audit_ws ON audit(ws, ct);
CREATE INDEX audit_page ON audit(page, ct);
CREATE TABLE visits(page TEXT, user TEXT, day TEXT, n INTEGER, at INTEGER, PRIMARY KEY(page, user, day));
CREATE TABLE links(src TEXT, dst TEXT, kind TEXT, block TEXT, txt TEXT);
CREATE INDEX links_src ON links(src);
CREATE INDEX links_dst ON links(dst);
CREATE TABLE emojis(id TEXT PRIMARY KEY, ws TEXT, name TEXT, src TEXT, by TEXT, ct INTEGER);
CREATE TABLE jobs(id TEXT PRIMARY KEY, ws TEXT, user TEXT, kind TEXT, state TEXT, data TEXT, ct INTEGER, et INTEGER);
CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT);
CREATE VIRTUAL TABLE fts USING fts5(id UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2');
`, `
ALTER TABLE tokens ADD COLUMN client TEXT;
CREATE TABLE apps(id TEXT PRIMARY KEY, name TEXT, uris TEXT NOT NULL, site TEXT, logo TEXT, ct INTEGER, used INTEGER);
CREATE TABLE app_keys(hash TEXT PRIMARY KEY, token TEXT NOT NULL, kind TEXT NOT NULL, until INTEGER NOT NULL, spent INTEGER, ct INTEGER);
CREATE INDEX app_keys_token ON app_keys(token);
ALTER TABLE audit ADD COLUMN via TEXT;
`, `
CREATE TABLE ai_chats(id TEXT PRIMARY KEY, ws TEXT NOT NULL, user TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', page TEXT, model TEXT, setup TEXT, free TEXT NOT NULL DEFAULT '[]', size INTEGER DEFAULT 0, box TEXT, ct INTEGER, et INTEGER);
CREATE INDEX ai_chats_user ON ai_chats(user, ws, et);
CREATE TABLE ai_turns(id TEXT PRIMARY KEY, chat TEXT NOT NULL, n INTEGER NOT NULL, role TEXT NOT NULL, parts TEXT NOT NULL DEFAULT '[]', api TEXT NOT NULL DEFAULT '[]', undo TEXT NOT NULL DEFAULT '{}', live INTEGER, skip INTEGER, ct INTEGER);
CREATE INDEX ai_turns_chat ON ai_turns(chat, n);
CREATE TABLE ai_setups(hash TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE ai_use(id INTEGER PRIMARY KEY AUTOINCREMENT, ws TEXT, user TEXT, kind TEXT, model TEXT, tin INTEGER, tout INTEGER, tread INTEGER, twrite INTEGER, web INTEGER, usd REAL, ct INTEGER);
CREATE INDEX ai_use_ws ON ai_use(ws, ct);
`, `
CREATE TABLE feeds(id TEXT PRIMARY KEY, db TEXT NOT NULL UNIQUE, ws TEXT NOT NULL, kind TEXT NOT NULL, conf TEXT NOT NULL DEFAULT '{}', secret TEXT, by TEXT, every INTEGER NOT NULL, next INTEGER, last INTEGER, whole INTEGER, err TEXT, detail TEXT, fails INTEGER NOT NULL DEFAULT 0, map TEXT NOT NULL DEFAULT '{}', mark TEXT, log TEXT NOT NULL DEFAULT '[]', ct INTEGER, et INTEGER);
CREATE INDEX feeds_next ON feeds(next);
CREATE TABLE feed_rows(feed TEXT NOT NULL, key TEXT NOT NULL, page TEXT NOT NULL, n INTEGER, sig TEXT, cells TEXT, at INTEGER, gone INTEGER, PRIMARY KEY(feed, key));
CREATE INDEX feed_rows_page ON feed_rows(page);
`, `
CREATE TABLE pass_links(id TEXT PRIMARY KEY, user TEXT NOT NULL, by TEXT, ct INTEGER, until INTEGER);
`, `
CREATE TABLE hooks(id TEXT PRIMARY KEY, page TEXT NOT NULL, by TEXT, ct INTEGER, data TEXT);
`, `
CREATE TABLE seek(n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE);
INSERT OR IGNORE INTO seek(n,id) SELECT rowid,id FROM fts;
DELETE FROM fts WHERE rowid NOT IN (SELECT n FROM seek);
CREATE INDEX links_block ON links(block);
CREATE INDEX reminders_page ON reminders(page);
CREATE INDEX notifs_page ON notifs(page);
CREATE INDEX follows_page ON follows(page);
CREATE INDEX favs_page ON favs(page);
CREATE INDEX recents_page ON recents(page);
CREATE INDEX autos_db ON autos(db);
CREATE INDEX files_page ON files(page);
CREATE INDEX sessions_user ON sessions(user);
ALTER TABLE jobs ADD COLUMN undo TEXT;
`, `
CREATE TABLE cals(id TEXT PRIMARY KEY, ws TEXT NOT NULL, view TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, mine INTEGER, ct INTEGER, seen INTEGER, UNIQUE(by, ws, view));
CREATE INDEX cals_view ON cals(view);
`, `
CREATE TABLE agents(id TEXT PRIMARY KEY, ws TEXT NOT NULL, name TEXT NOT NULL, icon TEXT, by TEXT NOT NULL, active INTEGER, conf TEXT NOT NULL DEFAULT '{}', ct INTEGER, et INTEGER, last INTEGER, err TEXT, gone INTEGER, wait TEXT);
CREATE INDEX agents_ws ON agents(ws);
CREATE TABLE agent_olds(id TEXT PRIMARY KEY, agent TEXT NOT NULL, by TEXT, ct INTEGER, data TEXT NOT NULL);
CREATE INDEX agent_olds_agent ON agent_olds(agent, ct);
ALTER TABLE ai_chats ADD COLUMN agent TEXT;
ALTER TABLE ai_chats ADD COLUMN cause TEXT;
ALTER TABLE ai_chats ADD COLUMN done TEXT;
ALTER TABLE ai_chats ADD COLUMN usd REAL NOT NULL DEFAULT 0;
CREATE INDEX ai_chats_agent ON ai_chats(agent, ct);
CREATE INDEX ai_use_user ON ai_use(user, ct);
`,
// 10: suggested edits. The page itself holds them; this is who has heard of them and what became of each.
`
CREATE TABLE sugs(page TEXT NOT NULL, by TEXT NOT NULL, id TEXT NOT NULL, at INTEGER, kind TEXT, was TEXT, now TEXT, block TEXT, seen INTEGER, told INTEGER, gone INTEGER, done INTEGER, ok INTEGER, dby TEXT, heard INTEGER, PRIMARY KEY(page, by, id)) WITHOUT ROWID;
ALTER TABLE threads ADD COLUMN sug TEXT;
`]
const ver = () => (sql.prepare('PRAGMA user_version').get() as any).user_version as number
for (let v = ver(); v < MIGRATIONS.length; v++) {
  sql.exec('BEGIN')
  sql.exec(MIGRATIONS[v])
  sql.exec(`PRAGMA user_version=${v + 1}`)
  sql.exec('COMMIT')
}

const cache = new Map<string, StatementSync>()
const st = (q: string) => { let s = cache.get(q); if (!s) cache.set(q, (s = sql.prepare(q))); return s }
type Arg = string | number | bigint | null | Uint8Array
const fix = (a: any[]): Arg[] => a.map((x) => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x))
export const run = (q: string, ...a: any[]) => st(q).run(...fix(a))
export const all = <T = any>(q: string, ...a: any[]): T[] => st(q).all(...fix(a)) as T[]
export const get = <T = any>(q: string, ...a: any[]): T | undefined => st(q).get(...fix(a)) as T | undefined

let depth = 0
/** All or nothing. Can be nested. */
export function tx<T>(f: () => T): T {
  if (depth) return f()
  depth++
  sql.exec('BEGIN IMMEDIATE')
  try { const r = f(); sql.exec('COMMIT'); return r } catch (e) { sql.exec('ROLLBACK'); throw e } finally { depth-- }
}

const ABC = '0123456789abcdefghijklmnopqrstuvwxyz'
export function newId(n = 16): string {
  let s = ''
  while (s.length < n) for (const b of randomBytes(n)) if (b < 252 && s.length < n) s += ABC[b % 36]
  return s
}
export const js = (s: any, d: any = null) => { if (s == null) return d; try { return JSON.parse(s) } catch { return d } }
export const kvGet = (k: string) => get('SELECT v FROM kv WHERE k=?', k)?.v as string | undefined
export const kvSet = (k: string, v: string | null) => (v == null ? run('DELETE FROM kv WHERE k=?', k) : run('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v))
