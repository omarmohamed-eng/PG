// Taking pages out of the app: which form, how much, and who may.
import type { Express, Request, Response } from 'express'
import { PassThrough } from 'node:stream'
import { who } from '../auth.ts'
import { Deny, need, roleIn } from '../access.ts'
import { audit, bad, def, limit, obj, oneOf, optStr } from '../rpc.ts'
import { all } from '../db.ts'
import { wss } from '../store.ts'
import { safeName, ZipOut } from '../zip.ts'
import { csvOf, filesOf, htmlOne, htmlZip, mdOne, mdZip, printDoc, shelves } from './pack.ts'
import { docxZip } from './docx.ts'
import { mayLeave, Take, type Leaf } from './take.ts'

const KINDS = ['html', 'md', 'csv', 'docx', 'print'] as const
type Kind = (typeof KINDS)[number]
/** A printed or Word document longer than this is of no use to anyone, and slow to make. */
const LONG = 800

function gather(uid: string, origin: string, a: { id?: string; ws?: string; sub?: boolean }): { t: Take; roots: Leaf[]; name: string } {
  const p = need(uid, a.id!, 'view', { link: true })
  if (!mayLeave(p)) bad('no_export')
  const t = new Take(uid, p.ws, { sub: !!a.sub, origin })
  return { t, roots: t.tree([p]), name: t.name(p) }
}
/** What an export would hold, shown before it is made. */
def({ 'export.info': (c, a) => {
  const o = obj(a), { t, roots } = gather(c.uid, c.origin, { id: optStr(o.id) || '', sub: true })
  const l = [...t.all.values()], own = l.filter((x) => x.own), ids = l.map((x) => x.p.id)
  let files = 0, bytes = 0
  for (let i = 0; i < ids.length; i += 500) { const q = ids.slice(i, i + 500); const r = all(`SELECT count(*) n, sum(size) s FROM files WHERE page IN (${q.map(() => '?').join(',')})`, ...q)[0] as any; files += r.n || 0; bytes += r.s || 0 }
  const one = filesOf(t, roots[0])
  return { db: roots[0].p.kind === 'db', pages: own.filter((x) => x.p.kind !== 'db').length - (roots[0].p.kind === 'db' ? 0 : 1), dbs: own.filter((x) => x.p.kind === 'db').length, rows: l.filter((x) => x.row).length, files, bytes, one: one.length, long: own.length > LONG }
} })

/** Tells the page that asked that its file has started to arrive. */
const mark = (res: Response) => { const t = res.req.query.t; if (typeof t === 'string' && /^\w{4,20}$/.test(t)) res.cookie('dtx', t, { maxAge: 60000, sameSite: 'lax', path: '/' }) }
async function send(res: Response, name: string, type: string, make: (z: ZipOut) => Promise<void>) {
  mark(res)
  res.setHeader('Content-Type', type)
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
  res.setHeader('Cache-Control', 'no-store')
  // The first piece is only sent once something has been made, so a failure before that is still told as one.
  const out = new PassThrough()
  out.pipe(res)
  res.on('close', () => out.destroy())
  const z = new ZipOut(out)
  try { await make(z); await z.end(); out.end() } catch (e: any) { if (res.destroyed || e?.message === 'closed') return; if (!res.headersSent) { out.unpipe(res); res.removeHeader('Content-Disposition'); res.removeHeader('Set-Cookie'); throw e } console.error('export', e); res.destroy() }
}
const text = (res: Response, name: string, type: string, body: string) => { mark(res); res.setHeader('Content-Type', type + '; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`); res.setHeader('Cache-Control', 'no-store'); res.send(body) }
const busy = new Set<string>()

export function exportRoutes(app: Express, k: { wrap: (f: (req: Request, res: Response) => any) => any; originOf: (r: any) => string }) {
  app.get('/api/export', k.wrap(async (req: Request, res: Response) => {
    const uid = who(req.headers.cookie)?.uid
    if (!uid) throw new Deny('sign_in', 401)
    const q = req.query as Record<string, string>, as = oneOf(q.as, KINDS) as Kind, files = q.files !== '0', origin = k.originOf(req), ip = req.ip
    const size = q.size === 'Letter' ? 'Letter' : 'A4', wide = q.dir === 'wide'
    limit('exp:' + uid, 120, 3600000)
    if (busy.has(uid)) throw new Deny('export_busy', 429)
    busy.add(uid)
    try {
      if (q.ws) {
        const role = roleIn(uid, q.ws), w = wss.get(q.ws)
        if (!w || !role || role === 'guest') throw new Deny('need_member')
        if (w.settings.noExport) throw new Deny('no_export')
        const t = new Take(uid, w.id, { sub: true, origin }), ar = t.env.lang === 'ar'
        const groups = shelves(t, ar ? { mine: 'خاصة', shared: 'متشاركة معايا' } : { mine: 'Private', shared: 'Shared with me' })
        if (!groups.length) bad('nothing_inside')
        audit({ uid, ip }, w.id, 'export', null, { as, pages: t.all.size })
        return await send(res, `${safeName(w.name)} ${new Date().toISOString().slice(0, 10)}.zip`, 'application/zip', (z) => (as === 'md' ? mdZip : htmlZip)(t, groups, z, files))
      }
      const { t, roots, name } = gather(uid, origin, { id: q.id, sub: q.sub === '1' }), l = roots[0], file = safeName(name) || 'page'
      audit({ uid, ip }, l.p.ws, 'export', l.p.id, { as, pages: t.all.size })
      if ((as === 'print' || as === 'docx') && [...t.all.values()].filter((x) => x.own).length > LONG) bad('export_long')
      if (as === 'print') { res.setHeader('Cache-Control', 'no-store'); return res.type('html').send(await printDoc(t, roots, { size, wide })) }
      if (as === 'docx') return await send(res, file + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', (z) => docxZip(t, roots, z, { size, by: uid }))
      if (as === 'csv') { const v = l.p.kind === 'db' ? t.whole(l.p.id) : null; if (!v) return bad('need_table'); return text(res, file + '.csv', 'text/csv', csvOf(v, (s) => (s.startsWith('/') ? origin + s : s))) }
      // One page that needs nothing beside it is one file, not a zip with one file in it.
      if (t.all.size === 1) {
        const fs = files ? filesOf(t, l) : []
        if (as === 'html' && fs.every((s) => !s.startsWith('/f/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(decodeURIComponent(s))) && fs.length < 40) { const h = htmlOne(t, l); if (h.length < 25e6) return text(res, file + '.html', 'text/html', h) }
        if (as === 'md' && !fs.length && l.p.kind !== 'db') return text(res, file + '.md', 'text/markdown', mdOne(t, l))
      }
      return await send(res, file + '.zip', 'application/zip', (z) => (as === 'md' ? mdZip : htmlZip)(t, [{ name: '', roots }], z, files))
    } finally { busy.delete(uid) }
  }))
}
