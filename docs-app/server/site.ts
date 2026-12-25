// Published pages: an address anyone can read, with its own password, search and look, and what search engines are given.
import type { Express, Request, Response } from 'express'
import { createHmac, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { prosemirrorJSONToYDoc } from 'y-prosemirror'
import * as Y from 'yjs'
import { dirOf, docText, schema, type J } from '../shared/schema.ts'
import { fold } from '../shared/engine.ts'
import { fits, wordsOf } from '../shared/seek.ts'
import { esc } from '../shared/render.ts'
import { can, Deny, levelFor, need, siteLive, WEB } from './access.ts'
import { all } from './db.ts'
import { addChildBlock, agreedDoc, propText } from './docs.ts'
import { webBody } from './export/pack.ts'
import { Take } from './export/take.ts'
import { passMark, unlocked } from './files.ts'
import { copyTree, lite, sawPage, target } from './pages.ts'
import { audit, checkPass, def, limit, methods, str, type Ctx } from './rpc.ts'
import { metaOut, touch } from './rt.ts'
import { search, snippet } from './find.ts'
import { dbs, inTrash, isRow, kids, pages, saveDb, savePage, someone, type PRec } from './store.ts'
import type { Kit } from './more.ts'

const DIST = path.resolve(import.meta.dirname, '../dist')

/* ---------- finding a site ---------- */
const known = new Map<string, string>()
/** The published page behind an address. An address it had before still finds it. */
export function siteBy(slug: string): PRec | null {
  const s = slug.toLowerCase()
  let p = pages.get(known.get(s) || '')
  if (p?.pub?.slug !== s) {
    p = undefined
    for (const x of pages.values()) if (x.pub?.slug === s) { p = x; break }
    if (!p) for (const x of pages.values()) if (x.pub?.on && x.pub.old?.includes(s)) { p = x; break }
    if (p) known.set(s, p.id)
  }
  return siteLive(p) ? p : null
}
let hosts = new Map<string, string>(), hostsAt = 0
function siteAt(host: string): PRec | null {
  if (Date.now() - hostsAt > 5000) { hosts = new Map(); for (const p of pages.values()) if (p.pub?.host && p.pub.on) hosts.set(p.pub.host, p.id); hostsAt = Date.now() }
  const p = pages.get(hosts.get(host.toLowerCase()) || '')
  return siteLive(p) ? p : null
}
const slugOf = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
/** A page's address inside its site: its title for people, its id for us. */
export const pathIn = (root: PRec, base: string, id: string) => (id === root.id ? base || '/' : `${base}/${[slugOf(pages.get(id)?.title || ''), id].filter(Boolean).join('-')}`)
const idIn = (s: string) => /(?:^|-)([0-9a-z]{16})$/.exec(s)?.[1] || null

/* ---------- what a visitor gets ---------- */
// The same person on the same day counts once. Nothing about them is kept: the mark cannot be turned back, and is new every day.
const KEY = randomBytes(16)
const visitor = (req: Request) => createHmac('sha256', KEY).update([new Date().toISOString().slice(0, 10), req.ip, req.headers['user-agent']].join('|')).digest('hex').slice(0, 16)
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|monitor/i

/** Page text without what only the team should have: marks where comments are, what buttons do, and doors to pages this visitor cannot open. */
function clean(n: J, sees: (id: string) => boolean): J {
  const x: J = { ...n }
  if (x.marks) x.marks = x.marks.filter((m) => m.type !== 'cm')
  if (x.type === 'button') x.attrs = { ...x.attrs, acts: [] }
  if (x.type === 'mention' && x.attrs?.k === 'page' && !sees(x.attrs.id)) x.attrs = { ...x.attrs, id: null, text: '' }
  if (x.content) {
    const had = x.content.length
    x.content = x.content.filter((c) => !shut(c, sees)).map((c) => clean(c, sees))
    if (had && !x.content.length) x.content = [{ type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line' }] }]
  }
  return x
}
const shut = (n: J, sees: (id: string) => boolean) => (n.type === 'page' || n.type === 'db' ? !sees(n.type === 'page' ? n.attrs?.pid : n.attrs?.db) : n.type === 'synced' ? !sees(n.attrs?.sid) : false)
const docFor = (id: string, uid: string) => clean(agreedDoc(id), (x) => can(levelFor(uid, x), 'view'))
const bodyFor = (id: string, uid: string) => Buffer.from(Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(schema, docFor(id, uid), 'body'))).toString('base64')
/** Names of the people an answer speaks of. */
function named(ids: Iterable<string>) {
  const out: Record<string, any> = {}
  for (const id of ids) { const u = someone(id); if (u) out[id] = { id, name: u.name, avatar: u.avatar, color: u.color, ...(u.bot ? { bot: true, icon: u.icon } : {}) } }
  return out
}
function dbFor(d: any) { const { rowAccess: _r, sync: _s, ...settings } = d.settings; return { ...d, settings, props: d.props.map(({ access: _a, ...p }: any) => (p.button ? { ...p, button: { ...p.button, actions: [] } } : p)) } }
function rowsFor(rows: any[], db: any, who: Set<string>) {
  const people = db.props.filter((p: any) => p.type === 'person').map((p: any) => p.id), made = db.props.some((p: any) => /^(created|edited)_by$/.test(p.type)), calc = db.props.filter((p: any) => p.type === 'formula' || p.type === 'rollup').map((p: any) => p.id)
  return rows.map(({ owner: _o, ws: _w, ...r }) => {
    for (const p of people) if (Array.isArray(r.props[p])) for (const u of r.props[p]) who.add(u)
    for (const p of calc) { const v = r.c?.[p]; if (v && typeof v === 'object') for (const m of JSON.stringify(v).matchAll(/"([0-9a-z]{16})"/g)) who.add(m[1]) }
    if (made) { who.add(r.cb); who.add(r.eb) } else { delete r.cb; delete r.eb }
    return r
  })
}
/** Takes out of an answer what is the team's own business, and adds the names it needs. */
export function forWeb(name: string, r: any, uid: string): any {
  const who = new Set<string>()
  if (name === 'db.open') { const db = dbFor(r.db); return { ...r, db, tpls: [], rows: rowsFor(r.rows, db, who), people: named(who) } }
  if (name === 'page.open') {
    const p = pages.get(r.page.id)!
    for (const x of all("SELECT DISTINCT dst FROM links WHERE src=? AND kind='user'", p.id)) who.add(x.dst)
    if (p.verify) who.add(p.verify.by)
    const { owner: _o, cb: _c, eb: _e, ...page } = r.page, db = r.db && dbFor(r.db)
    const refs = Object.fromEntries(Object.entries(r.refs || {}).filter(([, x]: any) => !x.none))
    return { ...r, refs, page, space: null, mine: false, back: 0, ...(r.row ? { row: rowsFor([r.row], db, who)[0], db } : {}), ...(p.kind === 'db' ? {} : { doc: bodyFor(p.id, uid) }), people: named(who) }
  }
  return r
}
def({
  /** The text of something shown inside a page, such as a synced block. */
  'site.doc': (c, a) => { const p = need(c.uid, str(a.id, 40), 'view'); return { doc: bodyFor(p.id, c.uid), people: named(all("SELECT DISTINCT dst FROM links WHERE src=? AND kind='user'", p.id).map((x) => x.dst)) } },
  'site.search': (c, a) => {
    const root = pages.get(c.uid.slice(WEB.length))!, q = String(a.q || '').slice(0, 200)
    if (root.pub?.search === false) throw new Deny('not_allowed')
    // What the index found may be in words this visitor is not shown, such as the name of a page that is not published.
    const words = wordsOf(fold(q)).slice(0, 12), out: any[] = []
    for (const x of search(c.uid, root.ws, q, { in: root.id, n: 60, plain: true }) as any[]) {
      const t = docText(docFor(x.id, c.uid)), has = fold(x.title + '\n' + propText(pages.get(x.id)!) + '\n' + t).split(/[^\p{L}\p{N}\p{M}]+/u)
      if (words.every((w) => has.some((h) => fits(h, w)))) out.push({ ...x, snip: snippet(t, words) })
      if (out.length >= 20) break
    }
    return { list: out.map((x: any) => { const up: string[] = []; for (let p = pages.get(x.parent); p && p.id !== root.id; p = pages.get(p.parent || '')) up.unshift(p.title); return { id: x.id, title: x.title, icon: x.icon, kind: x.kind, snip: x.snip, crumbs: up.slice(-3) } }) }
  },
  /** Links on these pages that visitors will not see, because what they open is not published. */
  'site.check': (c, a) => {
    const root = need(c.uid, str(a.id, 40), 'full'), web = WEB + root.id, out = new Map<string, any>()
    if (!siteLive(root)) return { list: [], n: 0 }
    const go = (p: PRec, n: number): number => {
      if (n > 1000 || !can(levelFor(web, p.id), 'view')) return n
      for (const x of all("SELECT DISTINCT dst FROM links WHERE src=? AND kind IN('page','link','db')", p.id)) { const q = pages.get(x.dst); if (q && !inTrash(q.id) && !can(levelFor(web, q.id), 'view') && can(levelFor(c.uid, q.id), 'view') && !out.has(q.id)) out.set(q.id, { ...lite(q), on: p.title }) }
      for (const k of kids(p.id)) n = go(k, n + 1)
      return n
    }
    go(root, 0)
    return { list: [...out.values()].slice(0, 30), n: out.size }
  },
  /** What a published page that may be copied looks like, for the person about to copy it. */
  'site.info': (c, a) => { const p = siteBy(str(a.slug, 90)); if (!p?.pub?.dup || p.pub.pass) throw new Deny('not_found', 404); return { id: p.id, title: p.title, icon: p.icon, cover: p.cover, kind: p.kind, desc: p.pub.desc } },
  /** Copies a published page, and what its visitors can see under it, into someone's own workspace. */
  'site.take': (c, a) => {
    const root = siteBy(str(a.slug, 90))
    if (!root?.pub?.dup || root.pub.pass) throw new Deny('not_found', 404)
    limit('take:' + c.uid, 60, 3600000)
    const to = target(c, a.to || {}), id = copyTree(root.id, { ...to, title: root.title }, c.uid, { as: WEB + root.id }), n = pages.get(id)!
    if (isRow(n)) { const d = dbs.get(n.parent!)!; n.num = d.next++; saveDb(d); savePage(n) } else if (n.parent) addChildBlock(n.parent, n, c.uid)
    audit(c, to.ws, 'page.new', id, { from: 'site' }); touch(id)
    return metaOut(pages.get(id)!, c.uid)
  },
})
/** What a visitor's browser may ask for. */
const MAY = new Set(['page.open', 'page.meta', 'db.open', 'site.doc', 'site.search'])

/* ---------- the page itself ---------- */
let shell = '', shellAt = 0
function frame(): string { const f = path.join(DIST, 'index.html'), at = fs.statSync(f).mtimeMs; if (at !== shellAt) { shell = fs.readFileSync(f, 'utf8'); shellAt = at } return shell }
const inScript = (v: any) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
const CSP = (ga: boolean) => `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${ga ? ' https://www.googletagmanager.com' : ''}; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src * data: blob:; font-src 'self' data:; connect-src 'self'${ga ? ' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com' : ''}; frame-src * data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'`
const setFor = (root: PRec, base: string, app: string) => {
  const p = root.pub!
  return {
    slug: p.slug, root: root.id, base, app, ...(root.opt.shelf ? { me: root.cb } : {}), title: root.title, icon: root.icon, theme: p.theme || 'auto', look: p.look || 'dt', acc: p.acc, search: p.search !== false, crumbs: p.crumbs !== false, dup: !!p.dup && !p.pass && !!app, ga: p.ga,
    lang: (root.opt.dir === 'rtl' || root.opt.dir === 'ltr' ? root.opt.dir : dirOf(root.title)) === 'ltr' ? 'en' : 'ar',
    nav: p.nav && root.kind !== 'db' ? kids(root.id).filter((x) => can(levelFor(WEB + root.id, x.id), 'view') && !(x.kind === 'db' && dbs.get(x.id)?.settings.inline) && x.kind !== 'sync').slice(0, 8).map((x) => ({ id: x.id, title: x.title, icon: x.icon, kind: x.kind })) : [],
  }
}
const recent = new Map<string, { at: number; html: string }>()
async function make(root: PRec, id: string, base: string, origin: string, app: string): Promise<string> {
  const key = [id, base, origin].join('|'), old = recent.get(key)
  if (old && Date.now() - old.at < 4000) return old.html
  const p = pages.get(id)!, uid = WEB + root.id, pub = root.pub!
  const open = forWeb('page.open', await methods['page.open']({ uid, ip: '', ua: '', origin }, { id, peek: true }), uid)
  const t = new Take(uid, p.ws, { sub: false, origin, web: true }), leaf = t.tree([p])[0]
  t.read = (x) => docFor(x, uid)
  // Rows need to know their database for their columns to show.
  if (leaf && isRow(p)) leaf.row = true
  const set = setFor(root, base, app), link = (x: string) => origin + encodeURI(pathIn(root, base, x))
  const text = p.kind === 'db' ? '' : docText(docFor(id, uid)).replace(/\s+/g, ' ').trim()
  const title = (p.title || (set.lang === 'ar' ? 'من غير عنوان' : 'Untitled')) + (id !== root.id && root.title ? ' · ' + root.title : ''), desc = (id === root.id && pub.desc) || text.slice(0, 180) || pub.desc || ''
  const c: any = p.cover || root.cover, pic = c && typeof c.v === 'string' && /^(\/|https:)/.test(c.v) ? (c.v.startsWith('/') ? origin + c.v : c.v) : null
  const head = [
    `<title>${esc(title)}</title>`, desc && `<meta name="description" content="${esc(desc)}">`, `<link rel="canonical" href="${esc(link(id))}">`, pub.index ? '' : '<meta name="robots" content="noindex">',
    `<meta property="og:type" content="article"><meta property="og:title" content="${esc(p.title || title)}"><meta property="og:url" content="${esc(link(id))}">`, id !== root.id && root.title ? `<meta property="og:site_name" content="${esc(root.title)}">` : '', desc && `<meta property="og:description" content="${esc(desc)}">`,
    pic ? `<meta property="og:image" content="${esc(pic)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">',
    '<style>#root>.pre{height:100vh;overflow:hidden;opacity:0}</style><noscript><style>html,body,#root{height:auto!important}body{overflow:auto!important}#root>.pre{height:auto;opacity:1;max-width:760px;margin:0 auto;padding:40px 20px}</style></noscript>',
  ].filter(Boolean).join('\n')
  const html = frame()
    .replace(/<html[^>]*>/, `<html lang="${set.lang}" dir="${set.lang === 'ar' ? 'rtl' : 'ltr'}">`)
    .replace(/<title>[^<]*<\/title>/, () => head).replace(/<link rel="manifest"[^>]*>/, '')
    .replace('<div id="root"></div>', () => `<div id="root"><div class="pre">${leaf ? webBody(t, leaf, link) : ''}</div></div><script type="application/json" id="site">${inScript({ ...set, open })}</script>`)
  recent.set(key, { at: Date.now(), html })
  if (recent.size > 200) recent.delete(recent.keys().next().value!)
  return html
}
/** A page with nothing on it but the reason: locked, or not here. */
const bareShell = (set: any, title: string) => frame().replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title><meta name="robots" content="noindex">`).replace(/<link rel="manifest"[^>]*>/, '').replace('<div id="root"></div>', () => `<div id="root"></div><script type="application/json" id="site">${inScript(set)}</script>`)

async function serve(req: Request, res: Response, root: PRec, rest: string, base: string, k: Kit) {
  const origin = base ? k.originOf(req) : `${req.protocol}://${req.headers.host}`, app = process.env.PUBLIC_URL?.replace(/\/$/, '') || (base ? origin : '')
  limit('s:' + req.ip, 1200, 600000)
  res.setHeader('Content-Security-Policy', CSP(!!root.pub!.ga)); res.removeHeader('X-Frame-Options')
  res.setHeader('Cache-Control', 'no-cache'); res.type('html')
  if (!root.pub!.index) res.setHeader('X-Robots-Tag', 'noindex')
  if (!unlocked(req.headers.cookie, root)) { res.status(401).send(bareShell({ slug: root.pub!.slug, base, locked: true, theme: root.pub!.theme || 'auto', look: root.pub!.look || 'dt', acc: root.pub!.acc, lang: dirOf(root.title) === 'ltr' ? 'en' : 'ar' }, root.pub!.slug!)); return }
  const name = decodeURIComponent(rest).replace(/^\/+|\/+$/g, '')
  const id = name ? idIn(name) || (pages.has(name) ? name : null) : root.id
  if (!id || !can(levelFor(WEB + root.id, id), 'view') || pages.get(id)!.kind === 'sync') { res.status(404).send(bareShell({ ...setFor(root, base, app), gone: true }, root.title)); return }
  // The title in an address changes when the page is renamed; the old one leads to the new one.
  const to = pathIn(root, base, id)
  if (name && decodeURI(to) !== (base ? decodeURI(base) : '') + '/' + name) { res.redirect(301, encodeURI(to) + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')); return }
  const html = await make(root, id, base, origin, app)
  if (!ROBOT.test(String(req.headers['user-agent'] || 'bot'))) sawPage(id, visitor(req))
  res.send(html)
}
function sitemap(root: PRec, base: string, origin: string): string {
  const out: PRec[] = []
  const go = (p: PRec) => { if (out.length >= 5000 || p.kind === 'sync' || !can(levelFor(WEB + root.id, p.id), 'view')) return; if (!isRow(p) || !p.empty) out.push(p); kids(p.id).forEach(go) }
  go(root)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${out.map((p) => `<url><loc>${esc(origin + encodeURI(pathIn(root, base, p.id)))}</loc><lastmod>${new Date(p.et).toISOString().slice(0, 10)}</lastmod></url>`).join('')}</urlset>`
}

export function siteRoutes(app: Express, k: Kit) {
  app.post('/api/w/:slug/unlock', k.own, k.json, k.wrap(async (req, res) => {
    const root = siteBy(String(req.params.slug))
    if (!root) throw new Deny('not_found', 404)
    limit('wp:' + req.ip, 20, 600000)
    if (!(await checkPass(String(req.body?.pass || ''), root.pub!.pass || null))) throw new Deny('wrong_pass')
    res.cookie('dsite_' + root.id, passMark(root), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5, path: '/' })
    return { ok: true }
  }))
  app.post('/api/w/:slug/:name', k.own, k.json, k.wrap(async (req) => {
    const root = siteBy(String(req.params.slug)), name = String(req.params.name)
    if (!root) throw new Deny('not_found', 404)
    if (!unlocked(req.headers.cookie, root)) throw new Deny('site_locked', 401)
    if (!MAY.has(name)) throw new Deny('sign_in', 401)
    limit('w:' + req.ip, 900, 60000)
    const c: Ctx = { uid: WEB + root.id, ip: req.ip || '', ua: String(req.headers['user-agent'] || ''), origin: k.originOf(req), visitor: name === 'page.open' ? visitor(req) : undefined }
    return forWeb(name, await methods[name](c, req.body || {}), c.uid)
  }))
  app.get('/s/:slug/sitemap.xml', k.wrap(async (req, res) => { const root = siteBy(String(req.params.slug)); if (!root?.pub?.index || root.pub.pass) throw new Deny('not_found', 404); res.type('xml').send(sitemap(root, '/s/' + root.pub.slug, k.originOf(req))) }))
  app.get(/^\/s\/([^/]+)(\/.*)?$/, k.wrap(async (req, res) => {
    const slug = decodeURIComponent((req.params as any)[0]), rest = (req.params as any)[1] || '', root = siteBy(slug)
    if (!root) { res.status(404).type('html').setHeader('Cache-Control', 'no-cache'); res.send(bareShell({ gone: true, none: true, base: '', theme: 'auto', look: 'dt' }, '404')); return }
    if (slug.toLowerCase() !== root.pub!.slug) { res.redirect(301, encodeURI('/s/' + root.pub!.slug) + rest); return }
    await serve(req, res, root, rest, '/s/' + root.pub!.slug, k)
  }))
}
/** An address of its own: the whole host is that one site. */
export function siteHosts(app: Express, k: Kit) {
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    const root = siteAt(req.hostname || '')
    if (!root) return next()
    if (/^\/(api|assets|f|x|form|live)(\/|$)/.test(req.path)) return next()
    if (req.path === '/robots.txt') { res.type('text/plain').send(root.pub!.index ? `User-agent: *\nAllow: /\nSitemap: ${req.protocol}://${req.headers.host}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n'); return }
    if (req.path === '/sitemap.xml') { if (!root.pub!.index || root.pub!.pass) return next(new Deny('not_found', 404)); res.type('xml').send(sitemap(root, '', `${req.protocol}://${req.headers.host}`)); return }
    const f = path.join(DIST, path.normalize(decodeURIComponent(req.path)))
    if (req.path !== '/' && f.startsWith(DIST + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return next()
    serve(req, res, root, req.path, '', k).catch(next)
  })
  app.get('/robots.txt', (_req, res) => { res.type('text/plain').send('User-agent: *\nAllow: /s/\nAllow: /form/\nAllow: /cal/\nAllow: /assets/\nAllow: /covers/\nDisallow: /\n') })
}
export const siteOf = (req: Request, page: string): string | null => { for (let p = pages.get(page); p; p = p.parent ? pages.get(p.parent) : undefined) if (p.pub?.on && unlocked(req.headers.cookie, p) && !inTrash(p.id) && can(levelFor(WEB + p.id, page), 'view')) return WEB + p.id; return null }
