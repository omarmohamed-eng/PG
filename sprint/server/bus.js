// Events inside the server, and live updates to open pages (SSE).
import { afterCommit, get } from './db.js';
const listeners = [];
export const on = (fn) => listeners.push(fn);
/** Something happened. Automation, notifications and live pages listen. */
export const emit = (e) =>
  afterCommit(() => {
    for (const fn of listeners) fn(e);
  });

const clients = new Set();
/** A page that wants to hear what changes, for as long as the sign-in that opened it counts. */
export function subscribe(res, userId, alive = () => true) {
  const c = { res, userId, alive };
  clients.add(c);
  res.write('retry: 3000\n\n: hi\n\n');
  const t = setInterval(() => (alive() ? res.write(': ping\n\n') : out(c)), 25000);
  res.on('close', () => {
    clearInterval(t);
    clients.delete(c);
  });
}
const send = (c, d) => c.res.write(`data: ${JSON.stringify(d)}\n\n`);
/** The sign-in of an open page is over. The page hears it, and then nothing more. */
const out = (c) => {
  send(c, { kind: 'out' });
  c.res.end();
};
let batch = null;
/** Tell open pages which items changed. Ids only: each page asks for what its person may see. */
export function touched(ids) {
  afterCommit(() => {
    if (!batch) {
      batch = new Set();
      setTimeout(() => {
        const b = [...batch];
        batch = null;
        for (const c of clients) send(c, { kind: 'items', ids: b });
      }, 60).unref();
    }
    for (const id of ids) batch.add(id);
  });
}
export const metaChanged = (projectId = null) =>
  afterCommit(() => {
    for (const c of clients) send(c, { kind: 'meta', projectId });
  });
/** Something for these people, on every page they have open. */
export const tell = (userIds, d) =>
  afterCommit(() => {
    const to = new Set(userIds);
    for (const c of clients) if (to.has(c.userId)) send(c, d);
  });
export const poke = (userId, d = { kind: 'inbox' }) => tell([userId], d);
export const online = () => [...new Set([...clients].map((c) => c.userId))];
/** Someone was signed out: their open pages go to the sign-in at once. */
export const sweep = () =>
  afterCommit(() => {
    for (const c of clients) if (!c.alive()) out(c);
  });
export const closeAll = () => {
  for (const c of clients) c.res.end();
};
export const userName = (id) => (id ? get('SELECT name FROM users WHERE id=?', id)?.name || '' : '');
