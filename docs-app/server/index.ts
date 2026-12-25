// Starts the app: the web server, the live connection and the clock for reminders and automations.
import express, { type NextFunction, type Request, type Response } from 'express'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import fs from 'node:fs'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import { get } from './db.ts'
import { Deny, can, levelFor, roleIn } from './access.ts'
import { loadAll, pages, users, dbs, wss as workspaces } from './store.ts'
import { accept, firstOwners, forgot, invite, linkOf, login, logout, mailOn, mainWs, setup, setupCode, ssoBack, ssoOn, ssoStart, useLink, who, wsOf } from './auth.ts'
import { companyDoor } from './company.ts'
import { demo, demoDoor, demoEnter, demoStart } from './demo.ts'
import { methods, limit, type Ctx } from './rpc.ts'
import { conns, endSignIns, lost, send, type Conn } from './rt.ts'
import { closeAll, freshIndex, joinRoom, leaveRoom, onBinary } from './docs.ts'
import { brandOut, sendLogo } from './brand.ts'
import { sendFile, takeUpload } from './files.ts'
import { daily, tick } from './auto.ts'
import { tasksOn } from './tasks.ts'
import './pages.ts'
import './data.ts'
import './social.ts'
import './review.ts'
import './places.ts'
import './webhooks.ts'
import './clip.ts'
import { htmlBlock, HTML_CSP } from './blocks.ts'
import { extra } from './more.ts'
import { siteHosts, siteOf } from './site.ts'

loadAll()
freshIndex()
firstOwners()
const app = express()
app.disable('x-powered-by')
app.set('trust proxy', process.env.TRUST_PROXY ? +process.env.TRUST_PROXY : 'loopback, linklocal, uniquelocal')
export const originOf = (req: { headers: any; protocol?: string; socket?: any }) => process.env.PUBLIC_URL?.replace(/\/$/, '') || `${(req as Request).protocol || 'http'}://${req.headers.host}`

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src * data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; frame-src * data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'"
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  if (!req.path.startsWith('/f/')) { res.setHeader('Content-Security-Policy', CSP + (req.path.startsWith('/s/') || req.path.startsWith('/form/') ? '' : `; frame-ancestors ${req.path.startsWith('/oauth/') ? "'none'" : "'self'"}`)); if (!req.path.startsWith('/s/') && !req.path.startsWith('/form/')) res.setHeader('X-Frame-Options', req.path.startsWith('/oauth/') ? 'DENY' : 'SAMEORIGIN') }
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
  next()
})
/** Big answers are sent packed. */
export function sendJson(req: Request, res: Response, body: any) {
  const s = JSON.stringify(body ?? null)
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (s.length > 4000 && /\bgzip\b/.test(String(req.headers['accept-encoding']))) { res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding'); res.end(gzipSync(s, { level: 4 })) } else res.end(s)
}
const wrap = (f: (req: Request, res: Response) => any) => async (req: Request, res: Response, next: NextFunction) => { try { const r = await f(req, res); if (r !== undefined && !res.headersSent) sendJson(req, res, r) } catch (e) { next(e) } }
/** Requests that change something must come from our own pages. */
const own = (req: Request, _res: Response, next: NextFunction) => {
  const o = req.headers.origin
  if (o && o !== 'null') { try { if (new URL(o).host !== req.headers.host && o !== process.env.PUBLIC_URL) return next(new Deny('wrong_site')) } catch { return next(new Deny('wrong_site')) } } else if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site']))) return next(new Deny('wrong_site'))
  next()
}
const json = express.json({ limit: '30mb' })

siteHosts(app, { wrap, own, json, originOf })
app.get('/api/public', wrap((req) => ({ ok: true, setup: users.size === 0, code: users.size === 0 && process.env.NODE_ENV === 'production', demo: demo.on ? demoDoor() : undefined, company: companyDoor(), mail: mailOn(), sso: ssoOn(), me: !!who(req.headers.cookie), name: 'DigiTell Docs', tasks: tasksOn(), tasksUrl: process.env.TASKS_PUBLIC_URL || null, brand: brandOut(mainWs()) })))
app.post('/api/login', own, json, wrap((req, res) => { if (demo.ready && demo.on) throw new Deny('demo_code'); return login(req, res) }))
app.post('/api/demo', own, json, wrap(demoEnter))
app.post('/api/setup', own, json, wrap(setup))
app.post('/api/join', own, json, wrap(accept))
app.post('/api/logout', own, wrap(logout))
app.post('/api/forgot', own, json, wrap((req, res) => forgot(req, res, originOf(req))))
app.get('/api/link/:t', wrap((req) => { limit('link:' + req.ip, 20, 15 * 60000); const u = linkOf(String(req.params.t)); if (!u) throw new Deny('bad_link', 404); return { name: u.name, email: u.email } }))
app.post('/api/link', own, json, wrap(useLink))
/** For whatever watches the server: it answers only when the database does. */
app.get('/healthz', wrap((_req, res) => { get('SELECT count(*) n FROM ws'); if (!demo.ready) res.status(503); return { ok: demo.ready } }))
app.get('/api/invite/:t', wrap((req) => { limit('i:' + req.ip, 60, 600000); const i = invite(String(req.params.t)); if (!i) throw new Deny('bad_invite', 404); return { ws: workspaces.get(i.ws)?.name, email: i.email, role: i.role, by: users.get(i.by)?.name, page: i.page ? pages.get(i.page)?.title : null, me: !!who(req.headers.cookie), has: i.email ? [...users.values()].some((u) => u.email === i.email) : false } }))
app.get('/api/sso', (req, res, next) => { ssoStart(req, res, originOf(req)).catch(next) })
app.get('/api/sso/back', (req, res, next) => { ssoBack(req, res, originOf(req)).catch(next) })

app.post('/api/m/:name', own, json, wrap(async (req) => {
  const w = who(req.headers.cookie)
  const f = methods[req.params.name as string]
  if (!f) throw new Deny('no_such_method', 404)
  // Someone with only a link can read an open page without an account.
  if (!w && !OPEN.has(req.params.name as string)) throw new Deny('sign_in', 401)
  const c: Ctx = { uid: w?.uid || (null as any), sid: w?.sid, ip: req.ip || '', ua: String(req.headers['user-agent'] || ''), origin: originOf(req) }
  return (await f(c, req.body || {})) ?? { ok: true }
}))
const OPEN = new Set(['page.open', 'page.kids', 'page.meta', 'db.open', 'thread.list', 'row.list', 'form.open', 'form.send'])
app.post('/api/upload', own, wrap(async (req) => {
  const w = who(req.headers.cookie)
  const page = String(req.query.page || '') || null
  const ws = page && pages.has(page) ? pages.get(page)!.ws : String(req.query.ws || '')
  if (!w) throw new Deny('sign_in', 401)
  if (page && pages.has(page) ? !can(levelFor(w.uid, page, { link: true }), 'comment') : !roleIn(w.uid, ws)) throw new Deny('no_access')
  limit('up:' + w.uid, 2000, 3600000)
  return takeUpload(req, w.uid, ws, page)
}))
app.get(['/f/:id', '/f/:id/:name'], (req, res, next) => { try { sendFile(req, res, who(req.headers.cookie)?.uid || null) } catch (e) { next(e) } })
app.get('/brand/:ws', (req, res, next) => { try { sendLogo(req, res, who(req.headers.cookie)?.uid || null) } catch (e) { next(e) } })
app.get('/x/:page/:block', (req, res, next) => {
  try {
    const page = String(req.params.page), h = htmlBlock(siteOf(req, page) || who(req.headers.cookie)?.uid || null, page, String(req.params.block))
    if (h == null) throw new Deny('not_found', 404)
    res.setHeader('Content-Security-Policy', HTML_CSP)
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' + h)
  } catch (e) { next(e) }
})
extra(app, { wrap, own, json, originOf })

/* ---------- the browser app ---------- */
const DIST = path.resolve(import.meta.dirname, '../dist')
app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }))
app.use(express.static(DIST, { index: false, maxAge: '1h' }))
app.get(/^\/(?!api\/|f\/|v1\/|mcp|healthz).*/, (_req, res) => {
  const f = path.join(DIST, 'index.html')
  res.setHeader('Cache-Control', 'no-cache')
  if (fs.existsSync(f)) res.sendFile(f); else res.status(503).send('The app has not been built yet. Run: npm run build')
})
app.use((_req, _res, next) => next(new Deny('not_found', 404)))
app.use((e: any, req: Request, res: Response, _next: NextFunction) => {
  const status = e.status || e.statusCode || 500
  if (status >= 500) console.error(req.method, req.path, e)
  if (res.headersSent) return res.destroy()
  res.status(status).setHeader('Cache-Control', 'no-store')
  res.json({ error: e.code && typeof e.code === 'string' ? e.code : status >= 500 ? 'server' : e.type === 'entity.too.large' ? 'too_big' : 'bad_request' })
})

/* ---------- the live connection ---------- */
export const server = createServer(app)
const live = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 })
server.on('upgrade', (req, sock, head) => {
  const u = new URL(req.url || '/', 'http://x')
  const o = req.headers.origin
  let ok = u.pathname === '/live'
  try { if (o && new URL(o).host !== req.headers.host && o !== process.env.PUBLIC_URL) ok = false } catch { ok = false }
  if (!ok) { sock.destroy(); return }
  live.handleUpgrade(req, sock, head, (s) => {
    const w = who(req.headers.cookie)
    const ws = u.searchParams.get('ws')
    const c: Conn = { sock: s, uid: w?.uid || null, sid: w?.sid, ws: w && ws && roleIn(w.uid, ws) ? ws : w ? wsOf(w.uid)[0] || null : null, docs: new Set(), watch: new Set(), alive: true }
    conns.add(c)
    s.on('pong', () => { c.alive = true })
    s.on('message', (data: Buffer, bin: boolean) => {
      try {
        if (bin) { onBinary(c, data); return }
        const m = JSON.parse(data.toString())
        if (m.t === 'join' && typeof m.id === 'string') {
          if (!pages.has(m.id) || !can(levelFor(c.uid, m.id, { link: true }), 'view')) { send(c, { t: 'gone', id: m.id }); return }
          c.docs.add(m.id); joinRoom(m.id, c); send(c, { t: 'joined', id: m.id })
        } else if (m.t === 'leave') { c.docs.delete(m.id); leaveRoom(m.id, c) } else if (m.t === 'watch') {
          if (dbs.has(m.db) && (can(levelFor(c.uid, m.db, { link: true }), 'view') || c.uid)) c.watch.add(m.db)
        } else if (m.t === 'unwatch') c.watch.delete(m.db)
        else if (m.t === 'ping') send(c, { t: 'pong' })
      } catch (e) { console.error('live', e) }
    })
    s.on('close', () => { conns.delete(c); for (const d of c.docs) leaveRoom(d, c) })
    s.on('error', () => s.terminate())
    send(c, { t: 'hi' })
  })
})
lost.f = (c, id) => { c.docs.delete(id); leaveRoom(id, c) }
const beat = setInterval(() => { endSignIns(); for (const c of conns) { if (!c.alive) { c.sock.terminate(); continue } c.alive = false; c.sock.ping() } }, 30000)

let busy = false
const clock = setInterval(() => { if (busy) return; busy = true; tick().catch((e) => console.error('tick', e)).finally(() => { busy = false }) }, 15000)
const day = setInterval(() => { try { daily() } catch (e) { console.error('daily', e) } }, 6 * 3600000)
for (const t of [beat, clock, day]) t.unref()

const PORT = +(process.env.PORT || 3000)
server.listen(PORT, () => {
  console.log(`DigiTell Docs on ${PORT}, ${pages.size} pages`)
  const c = setupCode()
  if (c && process.env.NODE_ENV === 'production' && !demo.on) console.log('No accounts yet. Setup code: ' + c)
  demoStart(PORT)
})
let ending = false
const end = () => { if (ending) return; ending = true; for (const c of conns) c.sock.close(1012); closeAll(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref() }
process.on('SIGTERM', end)
process.on('SIGINT', end)
process.on('unhandledRejection', (e) => console.error('unhandled', e))
