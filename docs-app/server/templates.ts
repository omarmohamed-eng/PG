// The template shelf: ready-made templates in two languages, and pages a team keeps as templates of its own.
import { putAuto } from './auto.ts'
import { can, levelFor, need, needRole } from './access.ts'
import { newId, tx } from './db.ts'
import { addChildBlock, editDoc } from './docs.ts'
import { Book, type Dest } from './import/book.ts'
import { copyTree, purge, target } from './pages.ts'
import { audit, bad, def, limit, optStr, sha, str } from './rpc.ts'
import { metaOut, rowsStale, touch } from './rt.ts'
import { dbs, grants, inTrash, isRow, pages, savePage, saveUser, saveWs, setGrant, users, wss } from './store.ts'
import { CAST, CATS, Kit, type Lang, type Tpl } from './templates/kit.ts'
import { TPLS } from './templates/index.ts'

const byKey = new Map(TPLS.map((t) => [t.key, t]))

/** Writes one template somewhere, with the person's own name in the samples meant for them. */
async function put(t: Tpl, lang: Lang, to: Dest, uid: string, o: { samples?: boolean; cast?: (n: number) => string | null } = {}): Promise<string> {
  const b = new Book(to.ws, uid), k = new Kit(t, lang, b, o)
  for (const p of b.people.values()) p.uid = o.cast ? o.cast(+p.key.slice(4)) : p.key === 'cast0' ? uid : null
  k.tie()
  const [id] = await b.write(to)
  if (b.notes.size) console.warn('template', t.key, lang, [...b.notes].map(([n, x]) => `${n}: ${x.of.join(', ')}`).join(' | '))
  for (const a of k.autos) for (const x of a.list) putAuto({ db: a.db.id, name: x.name, on: true, any: 'any', triggers: x.triggers, actions: x.actions.map((q) => ({ id: newId(6), ...q })), by: uid, last: null, err: null }, to.ws)
  for (const x of k.sure) { const p = pages.get(x.id); if (p) { p.verify = { by: k.book.people.get('cast0')?.uid || uid, at: Date.now(), until: Date.now() + x.days * 864e5 }; savePage(p) } }
  for (const i of b.items.values()) if (i.db) rowsStale(i.id)
  return id
}

/* ---------- the shelf copies people look through before they choose ---------- */
// They live in two workspaces nobody belongs to, one for each language, and are written again when the day or the template changes.
const shelf = (lang: Lang) => 'tplshelf00' + lang
const actor = (lang: Lang, n: number) => `tplcast${lang}${String(n).padStart(3, '0')}`
function stock(lang: Lang) {
  if (!wss.has(shelf(lang))) saveWs({ id: shelf(lang), name: 'Templates', icon: null, settings: { lang } as any, ct: Date.now() })
  CAST[lang].forEach((name, i) => { const id = actor(lang, i + 1), had = users.get(id); if (had?.name !== name) saveUser({ id, name, email: `${id}@templates.invalid`, avatar: null, color: ['#C2571F', '#2F7D6B', '#7A5AB8', '#2C6FB3', '#B0476F', '#8A6A1F'][i % 6], pass: null, prefs: {}, ct: Date.now(), seen: null, off: 1 } as any) })
}
const ready = new Map<string, Promise<string>>()
export function shown(key: string, lang: Lang): Promise<string> {
  const t = byKey.get(key)
  if (!t) return bad('not_found')
  const day = new Date().toISOString().slice(0, 10), mark = sha(day + '|' + t.make.toString() + t.name + t.cover + t.icon).slice(0, 12), at = `${key}:${lang}:${mark}`
  let p = ready.get(at)
  if (!p) {
    p = (async () => {
      stock(lang)
      const ws = shelf(lang), old = [...pages.values()].filter((x) => x.ws === ws && !x.parent && x.opt.shelf?.startsWith(key + ':'))
      const now = old.find((x) => x.opt.shelf === at)
      if (now) return now.id
      const id = await put(t, lang, { ws, parent: null, space: null }, actor(lang, 6), { cast: (n) => actor(lang, n || 6) })
      const r = pages.get(id)!
      r.opt = { ...r.opt, shelf: at }
      r.pub = { on: true, slug: id, search: false, crumbs: true }
      savePage(r)
      for (const x of old) purge(x.id)
      return id
    })()
    ready.set(at, p)
    p.catch(() => ready.delete(at))
  }
  return p
}

/** A new page takes the place of an empty one: same spot, same people, same row values. */
export function takePlace(old: string, id: string, uid: string) {
  const o = pages.get(old)!, n = pages.get(id)!, row = isRow(o)
  tx(() => {
    Object.assign(n, { parent: o.parent, space: o.space, owner: o.owner, pos: o.pos, restricted: o.restricted, tpl: o.tpl, num: o.num, ...(row ? { props: o.props } : {}) })
    savePage(n)
    for (const g of grants.get(old) || []) setGrant({ ...g, page: id }, uid)
  })
  if (o.parent && !row) editDoc(o.parent, uid, (tr) => { tr.doc.descendants((x, pos) => { if (x.type.name === 'page' && x.attrs.pid === old) tr.setNodeMarkup(pos, null, { ...x.attrs, pid: id }) }) })
  purge(old)
  touch(id)
  if (o.parent) touch(o.parent, false)
}

const kind = (t: Tpl) => { const b = new Book('', ''); new Kit(t, 'en', b); let views = 0, forms = 0, tables = 0, sub = 0; for (const i of b.items.values()) { if (i.db) { tables++; views += i.db.views.filter((v) => !v.dash && v.type !== 'form').length; forms += i.db.views.filter((v) => v.type === 'form').length } else if (i.key !== 'root' && !(i.up && b.items.get(i.up)?.db)) sub++ } return { tables, views: views + b.linked.length, forms, pages: sub } }
let what: Record<string, ReturnType<typeof kind>> | null = null

def({
  'tpl.list': (c, a) => {
    const ws = str(a.ws, 40)
    needRole(c.uid, ws)
    what ||= Object.fromEntries(TPLS.map((t) => [t.key, kind(t)]))
    const own = [...pages.values()].filter((p) => p.ws === ws && p.opt.template && !inTrash(p.id) && !isRow(p) && can(levelFor(c.uid, p.id), 'view'))
    return {
      cats: CATS,
      list: TPLS.map((t) => ({ key: t.key, cat: t.cat, icon: t.icon, name: t.name, text: t.text, has: t.has, n: what![t.key] })),
      team: own.sort((x, y) => y.et - x.et).map((p) => ({ id: p.id, title: p.title, icon: p.icon, cover: p.cover, kind: p.kind, text: p.opt.template!.text || '', by: p.opt.template!.by, at: p.opt.template!.at, may: can(levelFor(c.uid, p.id), 'edit') })),
    }
  },
  /** The address of a copy to look through. */
  'tpl.show': async (c, a) => { limit('tpl:' + c.uid, 120, 600000); return { id: await shown(str(a.key, 40), a.lang === 'en' ? 'en' : 'ar') } },
  /** Puts a template in a workspace: a ready-made one, or a page of the team's own. "into" is an empty page to fill. */
  'tpl.use': async (c, a) => {
    limit('tpluse:' + c.uid, 60, 3600000)
    const into = a.into ? need(c.uid, str(a.into, 40), 'edit') : null
    if (into && (into.kind !== 'page' || !into.empty || into.opt.lock)) return bad('not_empty')
    const to = into ? { ws: into.ws, parent: null, space: null } : target(c, a.to || {})
    if (to.parent && dbs.has(to.parent)) return bad('bad_value')
    let id: string
    if (a.page) {
      const p = need(c.uid, str(a.page, 40), 'view')
      if (!p.opt.template) return bad('not_found')
      id = copyTree(p.id, { ...to, title: p.title }, c.uid, a.samples === false ? { rows: false } : {})
      const n = pages.get(id)!
      if (n.parent) addChildBlock(n.parent, n, c.uid)
    } else {
      const t = byKey.get(str(a.key, 40)) || bad('not_found')
      id = await put(t, a.lang === 'en' ? 'en' : 'ar', to, c.uid, { samples: a.samples !== false })
    }
    if (into) takePlace(into.id, id, c.uid)
    audit(c, to.ws, 'tpl.use', id, { from: a.key || 'team' }); touch(id)
    return metaOut(pages.get(id)!, c.uid)
  },
  /** Keeps a page as a template for the team, or stops keeping it. */
  'tpl.keep': (c, a) => {
    const p = need(c.uid, str(a.id, 40), 'edit')
    if (isRow(p)) return bad('bad_value')
    if (a.on === false) { const { template: _t, ...opt } = p.opt; p.opt = opt } else p.opt = { ...p.opt, template: { text: (optStr(a.text) || '').slice(0, 300), by: p.opt.template?.by || c.uid, at: p.opt.template?.at || Date.now() } }
    savePage(p); audit(c, p.ws, a.on === false ? 'tpl.drop' : 'tpl.keep', p.id); touch(p.id, false)
    return metaOut(p, c.uid)
  },
})
