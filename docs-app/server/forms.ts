// Forms: opening one from its link, checking the answers and adding them as a row.
import type { Express } from 'express'
import type { FormCfg, Prop, View } from '../shared/types.ts'
import { ASKABLE, INSIDE, shown, shutBy, wrong, type AskOut, type FormOut } from '../shared/forms.ts'
import { can, Deny, levelFor, roleIn } from './access.ts'
import { get } from './db.ts'
import { addRow, cleanVal } from './data.ts'
import { takeUpload } from './files.ts'
import { notify } from './notify.ts'
import { audit, def, limit, obj, str, type Ctx } from './rpc.ts'
import { envFor } from './compute.ts'
import { dbs, kids, pages, users, views, wss } from './store.ts'
import type { Kit } from './more.ts'
import { who } from './auth.ts'

const answered = (v: View) => kids(v.db).filter((r) => r.opt.form === v.id).length
/** The form behind a link, if this person may open it. */
function find(uid: string | null, id: string): { v: View; f: FormCfg; props: Prop[]; member: boolean; who: 'web' | 'ws' | 'none' } {
  const v = views.get(id), p = v && pages.get(v.db), f = v?.cfg.form
  if (!v || v.type !== 'form' || !f || !p || p.trashed || !dbs.has(v.db)) throw new Deny('no_form', 404)
  const staff = !!uid && can(levelFor(uid, v.db), 'content'), member = !!uid && !!roleIn(uid, p.ws)
  const who = f.who === 'web' && wss.get(p.ws)?.settings.noPublic ? 'ws' : f.who || 'none'
  if (who === 'none' && !staff) throw new Deny('no_form', 404)
  return { v, f, props: dbs.get(v.db)!.props.filter((x) => ASKABLE.includes(x.type) && (member || !INSIDE.includes(x.type))), member, who }
}
const parts = (f: FormCfg, props: Prop[]) => f.qs.filter((q) => props.some((p) => p.id === q.p))

function listFor(x: Prop, ws: string, uid: string | null): AskOut['list'] {
  if (x.type === 'person') return [...users.values()].filter((u) => { const r = roleIn(u.id, ws); return r && r !== 'guest' && !u.off }).map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, color: u.color }))
  if (x.type === 'relation' && x.relation && pages.has(x.relation.db) && can(levelFor(uid, x.relation.db), 'view')) return kids(x.relation.db).slice(0, 1000).map((r) => ({ id: r.id, name: r.title, icon: r.icon }))
}
def({
  'form.open': (c, a): FormOut => {
    limit('fo:' + c.ip, 240, 600000)
    const { v, f, props, member, who } = find(c.uid, str(a.id, 40)), p = pages.get(v.db)!, ws = wss.get(p.ws)
    const top = { id: v.id, title: f.title || p.title, desc: f.desc, cover: f.cover, icon: f.icon, color: f.color, ws: ws?.name, me: c.uid ? users.get(c.uid)?.name : null, anon: f.anon }
    if (who === 'ws' && !member) return { ...top, qs: [], need: 'sign_in' }
    return {
      ...top, submit: f.submit, thanks: f.thanks, shut: shutBy(f, f.maxAnswers ? answered(v) : 0, Date.now()), draft: who === 'none' || undefined,
      qs: parts(f, props).map((q) => { const x = props.find((y) => y.id === q.p)!; return { ...q, type: x.type, name: x.name, opts: x.opts, num: x.num, one: x.person?.limit === 1 || x.relation?.limit === 1 || undefined, list: INSIDE.includes(x.type) ? listFor(x, p.ws, c.uid) : undefined } }),
    }
  },
  'form.send': (c, a) => {
    limit('fs:' + c.ip, 40, 600000)
    const { v, f, props, member, who } = find(c.uid, str(a.id, 40)), p = pages.get(v.db)!, d = dbs.get(v.db)!
    if (who === 'ws' && !member) throw new Deny('sign_in', 401)
    if (shutBy(f, f.maxAnswers ? answered(v) : 0, Date.now())) throw new Deny('form_closed')
    // A field no person can see: whatever fills it in is a machine.
    if (a.site) return { ok: true }
    const given = obj(a.vals, 400000), vals: Record<string, any> = {}, qs = parts(f, props)
    for (const q of qs) {
      const x = props.find((y) => y.id === q.p)!
      let w = cleanVal(x, given[x.id], d)
      if (x.type === 'files' && w) w = (w as any[]).filter((z) => { const r = get('SELECT page,ct FROM files WHERE id=?', /^\/f\/([0-9a-z]+)\//.exec(z.url)?.[1] || ''); return r && r.page === v.db && Date.now() - r.ct < 864e5 })
      if (typeof w === 'string') w = w.trim()
      if (w != null && w !== '' && !(Array.isArray(w) && !w.length)) vals[x.id] = w
    }
    const seen = shown(qs, props, vals, envFor(p.ws, c.uid)), keep: Record<string, any> = {}
    let title = ''
    for (const q of seen) {
      const x = props.find((y) => y.id === q.p)!, e = wrong(q, x, vals[x.id])
      if (e) throw new Deny(e)
      if (vals[x.id] == null) continue
      if (x.type === 'title') title = vals[x.id]; else keep[x.id] = vals[x.id]
    }
    const uid = f.anon ? null : c.uid || null, me: Ctx = { ...c, uid: uid as any, via: 'form' }
    const r = addRow(v.db, { title, props: keep, tpl: d.settings.defTpl, cb: uid, form: v.id }, me)
    audit(me, p.ws, 'form.answer', r.id, { form: f.title || p.title })
    for (const u of new Set(f.notify || [])) if (users.has(u) && can(levelFor(u, v.db), 'view')) notify(u, { kind: 'form', page: r.id, by: uid, data: { form: f.title || p.title } })
    return { ok: true }
  },
})
export function formRoutes(app: Express, k: Kit) {
  app.post('/api/form/:id/upload', k.own, k.wrap(async (req) => {
    const uid = who(req.headers.cookie)?.uid || null
    const { v, f, props, member, who: open } = find(uid, String(req.params.id))
    limit('fu:' + req.ip, 60, 600000)
    if ((open === 'ws' && !member) || shutBy(f, 0, Date.now()) || !parts(f, props).some((q) => props.find((p) => p.id === q.p)!.type === 'files')) throw new Deny('no_access')
    return takeUpload(req, uid, pages.get(v.db)!.ws, v.db, 100 * 1024 * 1024)
  }))
}
