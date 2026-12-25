// The live connection: news about pages and rows, and shared editing of page bodies.
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import { atWork, S, boot, bump, dropPage, loadDb, putBot, putPage, putRow, reloadDb, toast, works } from './store.ts'
import { call } from './api.ts'
import { L } from './i18n.ts'
import { SITE, texts } from './sitecfg.ts'
import { knowPeople } from './store.ts'
import { aiAgain, takeAi } from './aistore.ts'

let sock: WebSocket | null = null
let tries = 0
let stopped = false
let ever = false
const enc = new TextEncoder(), dec = new TextDecoder()
const say = (m: any) => { if (sock?.readyState === 1) sock.send(JSON.stringify(m)) }
const frame = (id: string, kind: number, body: Uint8Array) => { const b = enc.encode(id); const o = new Uint8Array(2 + b.length + body.length); o[0] = b.length; o.set(b, 1); o[1 + b.length] = kind; o.set(body, 2 + b.length); return o }

/* ---------- shared documents ---------- */
export class Doc {
  id: string
  doc = new Y.Doc()
  aw = new Awareness(this.doc)
  synced = false
  denied = false
  refs = 0
  end: any = null
  constructor(id: string) {
    this.id = id
    this.doc.on('update', (u: Uint8Array, o: any) => { if (o !== this && this.synced) this.send(2, u) })
    this.aw.on('update', ({ added, updated, removed }: any, o: any) => { if (o !== this) this.send(3, encodeAwarenessUpdate(this.aw, [...added, ...updated, ...removed])) })
  }
  send(kind: number, b: Uint8Array) { if (sock?.readyState === 1) sock.send(frame(this.id, kind, b) as any) }
  start() { if (SITE) this.read(); else say({ t: 'join', id: this.id }) }
  /** A published page is read once, not followed. */
  async read() {
    let t = texts.get(this.id)
    if (!t) { const r = await call('site.doc', { id: this.id }).catch(() => null); if (!r) return; knowPeople(r.people); t = r.doc as string; texts.set(this.id, t) }
    Y.applyUpdate(this.doc, Uint8Array.from(atob(t), (c) => c.charCodeAt(0)), this)
    this.synced = true
    bump('doc:' + this.id)
  }
  got(kind: number, b: Uint8Array) {
    if (kind === 0) this.send(1, Y.encodeStateAsUpdate(this.doc, b))
    else if (kind === 1 || kind === 2) {
      Y.applyUpdate(this.doc, b, this)
      if (kind === 1 && !this.synced) { this.synced = true; bump('doc:' + this.id); const st = this.aw.getLocalState(); if (st) this.send(3, encodeAwarenessUpdate(this.aw, [this.doc.clientID])) }
    } else if (kind === 3) applyAwarenessUpdate(this.aw, b, this)
    else if (kind === 4 && !this.denied) { this.denied = true; bump('doc:' + this.id); toast(L('التعديل ده ما اتحفظش: الصفحة مقفولة أو صلاحيتك اتغيرت.', 'That change was not saved: the page is locked or your access changed.'), { bad: true }) }
  }
  joined() { this.send(0, Y.encodeStateVector(this.doc)) }
}
const docs = new Map<string, Doc>()
export function openDoc(id: string): Doc {
  let d = docs.get(id)
  if (d?.denied && !d.refs) { shut(d); d = undefined }
  if (!d) { d = new Doc(id); docs.set(id, d); d.start() }
  clearTimeout(d.end); d.end = null
  d.refs++
  return d
}
function shut(d: Doc) { say({ t: 'leave', id: d.id }); docs.delete(d.id); d.aw.destroy(); d.doc.destroy() }
export function closeDoc(d: Doc) {
  if (--d.refs > 0) return
  d.aw.setLocalState(null)
  // Kept for a moment, so going back to a page is instant.
  d.end = setTimeout(() => { if (d.refs <= 0 && docs.get(d.id) === d) shut(d) }, 8000)
}

/* ---------- databases being shown ---------- */
const watching = new Map<string, number>()
export function watch(db: string) { const n = watching.get(db) || 0; watching.set(db, n + 1); if (!n) say({ t: 'watch', db }) }
export function unwatch(db: string) {
  const n = (watching.get(db) || 1) - 1
  if (n > 0) { watching.set(db, n); return }
  watching.delete(db)
  setTimeout(() => { if (!watching.has(db)) { say({ t: 'unwatch', db }); const d = S.dbs.get(db); if (d) d.ready = false } }, 5000)
}

/* ---------- news ---------- */
export const news = { thread: (_m: any) => {}, notif: (_n: any) => {} }
function take(m: any) {
  switch (m.t) {
    case 'many': m.m.forEach(take); break
    case 'page': putPage(m.p); break
    case 'row': putRow(m.db, m.r); break
    case 'gone': dropPage(m.id); break
    case 'db': { const d = S.dbs.get(m.db.id); if (d) { d.db = m.db; bump('db:' + d.id) } break }
    case 'stale': reloadDb(m.db); break
    case 'views': S.views.set(m.owner, m.views); bump('views:' + m.owner); break
    case 'joined': docs.get(m.id)?.joined(); break
    case 'thread': news.thread(m); bump('threads:' + m.page); break
    case 'sugs': bump('sugs:' + m.page); break
    case 'notif': if (!m.n.ws || m.n.ws === S.ws?.id) { S.unread = m.unread; bump('inbox') } news.notif(m.n); if (S.me?.prefs.desk || S.me?.prefs.sound) import('./nudge.ts').then((x) => x.nudge(m.n)); break
    case 'unread': if (m.ws === S.ws?.id) { S.unread = m.n; bump('inbox') } break
    case 'team': boot(S.ws?.id).catch(() => {}); break
    case 'bot': putBot(m.bot, m.drop); break
    // Where it works is told to everybody on the page, and that there is news to whoever looks after it.
    case 'agent': if (m.page) works(m.page, m.id, m.thread, m.on); else bump('bot:' + m.id, 'botnews'); break
    case 'ai': case 'aiw': case 'aif': takeAi(m); break
    case 'feed': { const s = S.dbs.get(m.db)?.db.settings.sync; if (s) { s.busy = m.n; bump('db:' + m.db) } break }
    case 'job': S.jobs.set(m.j.id, m.j); bump('job:' + m.j.id); if (m.j.state === 'done' || m.j.state === 'fail') import('./import.tsx').then((x) => x.jobNews(m.j)); break
  }
}
export function connect() {
  if (SITE) return
  if (stopped || (sock && sock.readyState < 2)) return
  const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live?ws=${S.ws?.id || ''}`)
  s.binaryType = 'arraybuffer'
  sock = s
  s.onmessage = (e) => {
    if (typeof e.data !== 'string') { const b = new Uint8Array(e.data); const n = b[0]; docs.get(dec.decode(b.subarray(1, 1 + n)))?.got(b[1 + n], b.subarray(2 + n)); return }
    const m = JSON.parse(e.data)
    if (m.t !== 'hi') { take(m); return }
    tries = 0
    if (!S.online) { S.online = true; bump('online') }
    for (const d of docs.values()) d.start()
    for (const db of watching.keys()) say({ t: 'watch', db })
    // After a break, whatever changed meanwhile is fetched again.
    if (ever && S.me) { for (const p of [...atWork.keys()]) { atWork.delete(p); bump('work:' + p) } boot(S.ws?.id).catch(() => {}); for (const db of watching.keys()) { const o = [...S.views.keys()].find((k) => S.views.get(k)!.some((v) => v.db === db)) || db; loadDb(db, o, true).catch(() => {}) } bump('again'); aiAgain() }
    ever = true
  }
  s.onclose = (e) => {
    if (sock !== s) return
    sock = null
    // The sign-in ended, here or from another device.
    if (e.code === 4401) { stopped = true; location.reload(); return }
    for (const d of docs.values()) removeAwarenessStates(d.aw, [...d.aw.getStates().keys()].filter((c) => c !== d.doc.clientID), d)
    if (stopped) return
    if (tries > 1 && S.online) { S.online = false; bump('online') }
    setTimeout(connect, Math.min(15000, 400 * 2 ** tries++) + Math.random() * 300)
  }
}
export function disconnect() { stopped = true; sock?.close() }
window.addEventListener('online', () => { tries = 0; connect() })
document.addEventListener('visibilitychange', () => { if (!document.hidden && !sock) { tries = 0; connect() } })
/** True while something typed here has not reached the server. */
export const behind = () => !S.online && docs.size > 0
window.addEventListener('beforeunload', (e) => { if (behind()) e.preventDefault() })
export const presence = (id: string) => docs.get(id)
export { call }
