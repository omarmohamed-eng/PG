// Notion's HTML export: pages, databases drawn as tables, and the folders that say what sits under what.
import { parse } from 'parse5'
import type { Color, DateVal, Icon, Prop, PropType } from '../../shared/types.ts'
import { blocksOf, byClass, byTag, findAll, findEl, fromParse5, has, cls, isEl, notionColor, textOf, type HEl, type HNode } from '../../shared/html2blocks.ts'
import { fold } from '../../shared/engine.ts'
import { guessColumn, readDate } from '../../shared/guess.ts'
import { parseNumber } from '../../shared/numbers.ts'
import { bid, dirOf as dirOfText, N, type J } from '../../shared/schema.ts'
import { bare, baseOf, coverOf, dirOf, foldersOf, hexOf, iconOf, nest, type Files } from './files.ts'
import { col, optIn, pause, type Book, type Item } from './book.ts'

export const treeOf = (html: string): HEl => ({ tag: '#doc', at: {}, kids: fromParse5(parse(html)) })
interface Doc { path: string; dir: string; title: string; desc: string; icon: any; cover: any; opt: any; props: HEl | null; whole: Table | null; tables: Table[]; links: Set<string>; notion: boolean; time: number }
interface Table { doc: Doc; n: number; id: string | null; db: string | null; own: boolean; title: string; icon: any; head: { name: string; type: PropType | null }[]; rows: { id: string | null; path: string | null; title: string; icon: any; cells: (HEl | null)[] }[] }
/** Our own exports say outright what others leave to be worked out: which icon, which cover, which database. */
const drawn = (e: HEl | null | undefined): Icon => { const i = e && findEl(e, (x) => !!x.at['data-icon']); const m = i && /^([\w-]+)(?::(\w+))?$/.exec(i.at['data-icon']); return m ? { t: 'icon', v: m[1], ...(m[2] ? { c: m[2] as Color } : {}) } : null }

/** What a column holds, from the little drawing Notion puts beside its name. */
function typeOf(k: string): PropType | null {
  const s = k.toLowerCase().replace(/^types|^property-row-|[^a-z]/g, '')
  const m: [RegExp, PropType][] = [[/^title/, 'title'], [/^(rich)?text/, 'text'], [/^number/, 'number'], [/^multi/, 'multi'], [/^select/, 'select'], [/^status/, 'status'], [/^date/, 'date'], [/^(person|people|user)/, 'person'], [/^file/, 'files'], [/^checkbox/, 'checkbox'], [/^url/, 'url'], [/^email/, 'email'], [/^phone/, 'phone'], [/^formula/, 'formula'], [/^relation/, 'relation'], [/^rollup/, 'rollup'],
    [/^created(at|time)/, 'created_time'], [/^createdby/, 'created_by'], [/^(lastedited|updated|edited)(at|time)/, 'edited_time'], [/^(lastedited|updated|edited)by/, 'edited_by'], [/^(autoincrement|unique)/, 'uid'], [/^button/, 'button'], [/^(place|location)/, 'place'], [/^verif/, 'verification']]
  return m.find(([re]) => re.test(s))?.[1] || null
}
const clean = (s: string) => s.replace(/\u200b/g, '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
const optColor = (e: HEl): Color | null => { const c = cls(e).map((x) => /^(?:select-value-color|status-dot-color)-(\w+)$/.exec(x)?.[1]).find(Boolean); if (!c) return null; const w = /(gray|brown|orange|yellow|green|blue|purple|pink|red)$/i.exec(c)?.[1]?.toLowerCase(); return (w as Color) || (notionColor(c) as Color) || 'default' }

export async function readHtml(b: Book, f: Files, step: (n: number, of: number) => void) {
  const now = Math.max(0, ...[...f.map.values()].map((e) => e.time)) || Date.now()
  const keyOf = (p: string) => 'f:' + p
  const docs = new Map<string, Doc>()
  /* ---------- one database, gathered from every place it is drawn ---------- */
  type Got = { row: Item; name: string; el: HEl; dir: string }
  class Db {
    first: Table
    title: string
    item: Item
    cols = new Map<string, Prop>()
    names = new Set<string>()
    rows = new Map<string, { t: Table; r: Table['rows'][number] }[]>()
    types = new Map<string, { name: string; type: PropType | null }>()
    shown: string[] = []
    cells = new Map<string, Got[]>()
    constructor(t: Table) {
      this.first = t
      this.title = t.title
      const whole = t.doc.whole === t
      this.item = b.add({ key: whole ? keyOf(t.doc.path) : `t:${t.doc.path}#${t.n}`, kind: 'db', up: null, title: t.title, icon: t.icon, cover: whole ? t.doc.cover : null, db: { props: [], settings: { ...(whole ? {} : { inline: true }), ...(whole && t.doc.desc ? { desc: t.doc.desc } : {}) }, views: [] } })
    }
    take(t: Table) {
      for (const h of t.head) { const k = fold(h.name), had = this.types.get(k); if (!had) this.types.set(k, h); else if (!had.type) had.type = h.type }
      if (t === this.first || t.own) this.shown = t.head.map((h) => fold(h.name))
      if (t.own) this.item.db!.settings.inline = true
      t.rows.forEach((r, i) => { const k = r.path || (r.id ? 'i:' + r.id : `${this.item.key}/${t === this.first ? i : fold(r.title)}`); this.names.add(fold(r.title)); const l = this.rows.get(k); if (l) l.push({ t, r }); else if (r.path || t === this.first || r.id) this.rows.set(k, [{ t, r }]) })
    }
    /** Collects every cell by column, then settles what each column is and reads the values. */
    fill() {
      for (const [k, seen] of this.rows) {
        const path = seen[0].r.path
        const doc = path ? docs.get(path) : null
        const row = doc && !doc.whole ? b.items.get(keyOf(path!))! : b.add({ key: k, kind: 'page', up: null, title: seen[0].r.title })
        row.icon ||= seen.find((x) => x.r.icon)?.r.icon || null
        row.up = this.item.key
        const by = new Map<string, { name: string; el: HEl; dir: string }>()
        for (const { t, r } of seen) t.head.forEach((h, i) => { const c = r.cells[i]; if (c && h.type !== 'title' && !by.has(fold(h.name))) by.set(fold(h.name), { name: h.name, el: c, dir: t.doc.dir }) })
        for (const tr of doc?.props ? findAll(doc.props, (e) => e.tag === 'tr') : []) {
          const th = findEl(tr, (e) => e.tag === 'th'), td = findEl(tr, (e) => e.tag === 'td')
          if (!th || !td) continue
          const name = clean(textOf(th)).replace(/\n/g, ' '), key = fold(name), type = typeOf(cls(tr).find((c) => c.startsWith('property-row-')) || '')
          const had = this.types.get(key)
          if (!had) this.types.set(key, { name, type }); else if (!had.type) had.type = type
          by.set(key, { name, el: td, dir: doc!.dir })
        }
        for (const [key, v] of by) { const l = this.cells.get(key) || []; l.push({ row, ...v }); this.cells.set(key, l) }
      }
      const db = this.item.db!
      for (const [key, h] of this.types) {
        const got = this.cells.get(key) || []
        let type: PropType | null = h.type || guessCell(got.map((g) => g.el))
        const p = col(type || 'text', h.name)
        // What a formula or rollup works out to is in the file, but not how; it stays as a plain value.
        if (type === 'formula' || type === 'rollup' || !type) {
          const g = guessColumn(h.name, got.map((x) => plain(x.el)))
          if (type) b.note(type === 'formula' ? 'formula_flat' : 'rollup_flat', `${this.title}: ${h.name}`)
          type = ['number', 'date', 'checkbox', 'url', 'email'].includes(g.type) || (got.some((x) => byClass(x.el, 'checkbox')) && g.type === 'text' && !got.some((x) => plain(x.el))) ? (got.some((x) => byClass(x.el, 'checkbox')) ? 'checkbox' : g.type) : 'text'
          p.type = type
        }
        if (type === 'number') { const g = guessColumn(h.name, got.map((x) => plain(x.el))); if (g.type === 'number' && g.fmt) p.num = { fmt: g.fmt } }
        if (type === 'button') b.note('button', `${this.title}: ${h.name}`)
        this.cols.set(key, p)
        if (type === 'title') db.props.unshift(p); else db.props.push(p)
        if (type !== 'title') for (const g of got) this.put(p, g)
      }
      if (!db.props.some((p) => p.type === 'title')) db.props.unshift(col('title', 'Name'))
      const order = [...this.shown.map((k) => this.cols.get(k)!).filter(Boolean), ...db.props.filter((p) => !this.shown.some((k) => this.cols.get(k) === p))].map((p) => p.id)
      const hidden = db.props.filter((p) => p.type !== 'title' && !this.shown.some((k) => this.cols.get(k) === p)).map((p) => p.id)
      const st = db.props.find((p) => p.type === 'status')
      db.views.push({ type: 'table', cfg: { order, ...(hidden.length ? { hidden } : {}) } }, ...(st ? [{ type: 'board' as const, cfg: { group: { p: st.id } } }] : []))
    }
    put(p: Prop, g: Got) {
      const el = g.el, vals = (g.row.vals ||= {}), t = plain(el)
      switch (p.type) {
        case 'select': case 'status': { const o = findEl(el, (e) => has(e, 'selected-value') || has(e, 'status-value')); const n = o ? clean(textOf(o)) : t; if (n) vals[p.id] = optIn(p, n, o && (optColor(o) || optColor(findEl(o, (e) => has(e, 'status-dot')) || o))); break }
        case 'multi': { const l = findAll(el, (e) => has(e, 'selected-value')); const ids = l.length ? l.map((o) => optIn(p, clean(textOf(o)), optColor(o))) : t ? t.split(/\s*,\s*/).map((x) => optIn(p, x)) : []; if (ids.length) vals[p.id] = [...new Set(ids)]; break }
        case 'checkbox': { const c = findEl(el, (e) => has(e, 'checkbox')); if (c ? has(c, 'checkbox-on') : /^(yes|true|✓|☑)$/i.test(t)) vals[p.id] = true; break }
        case 'number': { const n = parseNumber(t); if (n != null) vals[p.id] = n; break }
        case 'date': { if (!t) break; const v = exact(el) || readDate(t, { now }); if (v) vals[p.id] = v; else b.note('date', `${p.name}: ${t}`); break }
        case 'person': { const l = findAll(el, (e) => has(e, 'user')); const n = l.length ? l.map((x) => clean(textOf(x))) : t.split(/\s*,\s*/); const k = n.filter(Boolean).map((x) => b.person(x)); if (k.length) (g.row.who ||= {})[p.id] = k; break }
        case 'created_by': case 'edited_by': { const u = t && b.uidOf(b.person(t)); if (u && p.type === 'created_by') g.row.by = u; break }
        case 'created_time': case 'edited_time': { const v = exact(el) || readDate(t, { now }); if (v) { const ms = Date.parse(v.s.length > 10 ? v.s + 'Z' : v.s); if (p.type === 'created_time') g.row.ct = ms; else g.row.et = ms } break }
        case 'files': {
          const l = findAll(el, (e) => e.tag === 'a' && !!e.at.href).map((a) => a.at.href), im = l.length ? [] : findAll(el, (e) => e.tag === 'img' && !!e.at.src).map((x) => x.at.src)
          const src = [...new Set([...l, ...im])]
          if (src.length) vals[p.id] = () => src.map((x) => f.val(g.dir, x, g.row.id)).filter(Boolean)
          break
        }
        case 'url': { const a = byTag(el, 'a')?.at.href; const u = a && !/^(mailto|tel):/.test(a) ? a : t; if (u) vals[p.id] = u; break }
        case 'relation': break
        case 'uid': { const m = /^(?:(.*)-)?(\d+)$/.exec(t); if (m) { g.row.num = +m[2]; if (m[1]) p.uid = { prefix: m[1] } } break }
        case 'button': case 'verification': break
        case 'place': if (t) { p.type = 'text'; vals[p.id] = t } break
        default: if (t) vals[p.id] = t
      }
    }
    /** Relations wait until every database knows its rows. */
    link() {
      for (const [key, p] of this.cols) {
        if (p.type !== 'relation') continue
        const got = this.cells.get(key) || []
        const to = new Map<Item, number>()
        const hits = got.map((g) => ({ g, l: findAll(g.el, (e) => e.tag === 'a' && !!e.at.href).map((a) => { const q = f.find(g.dir, a.at.href) || (hexOf(a.at.href) && f.hex.get(hexOf(a.at.href)!)) || null; const i = b.items.get('i:' + /#([0-9a-f-]{36})$/.exec(a.at.href)?.[1]) || (q ? itemAt(q) : undefined); const u = i?.up ? b.items.get(i.up) : null; if (i && u?.kind === 'db') { to.set(u, (to.get(u) || 0) + 1); return i } return null }) }))
        const db = [...to].sort((x, y) => y[1] - x[1])[0]?.[0]
        if (!db) {
          // The other database is not in this file, so the names are kept as text.
          p.type = 'text'
          if (got.some((g) => plain(g.el))) b.note('relation_out', `${this.title}: ${p.name}`)
          for (const g of got) { const t = plain(g.el); if (t) (g.row.vals ||= {})[p.id] = t }
          continue
        }
        p.relation = { db: db.key }
        for (const { g, l } of hits) { const k = l.filter((i): i is Item => !!i && i.up === db.key).map((i) => i.key); if (k.length) (g.row.rel ||= {})[p.id] = k }
      }
    }
  }

  /* ---------- reading every file once ---------- */
  const paths = f.paths('html', 'htm')
  const tables: Table[] = []
  let done = 0
  for (const path of paths) {
    const d = readDoc(path)
    // The list of contents at the top of an export is not a page.
    if (d.notion || !/^index\.html?$/i.test(baseOf(path)) || paths.length === 1) { docs.set(path, d); tables.push(...(d.whole ? [d.whole] : d.tables)) }
    if (++done % 20 === 0) { step(done, paths.length); await pause() }
  }
  step(paths.length, paths.length)

  /* ---------- pages ---------- */
  for (const d of docs.values()) if (!d.whole) b.add({ key: keyOf(d.path), kind: 'page', up: null, title: d.title, icon: d.icon, cover: d.cover, opt: d.opt, ct: d.time || undefined, body: () => body(d) })

  /* ---------- databases ---------- */
  // The same database can be drawn on several pages. The page whose folder holds the rows owns it; the others show a view of it.
  const inFolder = (t: Table) => t.rows.some((r) => r.path && foldersOf(t.doc.path).some((x) => r.path!.startsWith(x + '/')))
  const rank = (t: Table) => (t.doc.whole === t ? 0 : inFolder(t) ? 1 : 2)
  const owner = new Map<string, Db>()
  const dbs: Db[] = []
  const of = new Map<Table, { db: Db; own: boolean }>()
  const itemAt = (p: string): Item | undefined => { const d = docs.get(p); return d ? (d.whole ? of.get(d.whole)!.db.item : b.items.get(keyOf(p))) : undefined }
  for (const t of [...tables].sort((x, y) => rank(x) - rank(y))) {
    const hits = new Map<Db, number>()
    for (const r of t.rows) { const o = r.path ? owner.get(r.path) : null; if (o) hits.set(o, (hits.get(o) || 0) + 1) }
    let db: Db | null = [...hits].sort((x, y) => y[1] - x[1])[0]?.[0] || null
    if (!db && t.db) db = dbs.find((x) => x.first.db === t.db) || null
    if (!db && !t.rows.some((r) => r.path)) {
      // Rows without pages of their own: the same name with the same titles is the same database.
      const same = dbs.find((x) => fold(x.title) === fold(t.title) && t.rows.length > 0 && t.rows.filter((r) => x.names.has(fold(r.title))).length >= t.rows.length * 0.6)
      if (same) db = same
    }
    const own = !db
    if (!db) { db = new Db(t); dbs.push(db) }
    db.take(t)
    for (const r of t.rows) if (r.path && !owner.has(r.path)) owner.set(r.path, db)
    of.set(t, { db, own })
  }
  for (const db of dbs) db.fill()
  for (const db of dbs) db.link()
  pairUp(b, dbs.map((d) => d.item))

  /* ---------- what sits under what ---------- */
  // A database drawn inside a page belongs to that page.
  const hold = (db: Db) => { const u = itemAt(db.first.doc.path); for (let x: Item | undefined = u, n = 0; x && n < 200; n++, x = x.up ? b.items.get(x.up) : undefined) if (x === db.item) return; if (u) db.item.up = u.key }
  for (const db of dbs) if (db.first !== db.first.doc.whole) hold(db)
  nest(b, new Map([...docs].filter(([, d]) => !d.whole || of.get(d.whole)!.db.first === d.whole)), itemAt)

  /* ---------- reading one file ---------- */
  function readDoc(path: string): Doc {
    const root = treeOf(f.text(path)), dir = dirOf(path)
    const art = findEl(root, (e) => e.tag === 'article' && has(e, 'page')), head = art && byTag(art, 'header'), main = art && byClass(art, 'page-body')
    const h = head && byClass(head, 'page-title')
    const d: Doc = { path, dir, desc: '', title: clean(h ? textOf(h) : textOf(byTag(root, 'title') || byTag(root, 'h1') || { text: '' }) || bare(baseOf(path))).replace(/\n/g, ' '), icon: null, cover: null, opt: {}, props: null, whole: null, tables: [], links: new Set(), notion: !!art, time: 0 }
    if (art) {
      if (has(art, 'serif')) d.opt.font = 'serif'; else if (has(art, 'mono')) d.opt.font = 'mono'
      const keep = (s: string) => { const p = f.find(dir, s); return p ? f.keep(p)?.url || null : null }
      for (const k of ['full', 'small'] as const) if (has(art, k) && !(k === 'full' && tablesIn(main || root).length)) d.opt[k] = true
      if (has(art, 'nums')) d.opt.numHeads = true
      if (art.at.dir && art.at.dir !== dirOfText(d.title)) d.opt.dir = art.at.dir
      const de = head && byClass(head, 'page-description')
      if (de) d.desc = clean(textOf(de))
      const ic = head && byClass(head, 'page-header-icon')
      if (ic) d.icon = drawn(ic)
      if (ic && !d.icon) { const im = byTag(ic, 'img'); d.icon = im?.at.src ? iconOf(im.at.src, keep) : textOf(ic).trim() ? { t: 'emoji', v: textOf(ic).trim() } : null }
      const cv = head && byClass(head, 'page-cover-image')
      if (cv?.at['data-cover']) d.cover = { t: 'grad', v: cv.at['data-cover'] }
      if (cv?.at.src) d.cover = coverOf(cv.at.src, parseFloat(/object-position:\s*\S+\s+([\d.]+)%/.exec(cv.at.style || '')?.[1] || 'NaN'), keep)
      d.props = head && findEl(art, (e) => e.tag === 'table' && has(e, 'properties'))
    }
    const top = main || root
    const ts = tablesIn(top)
    const real = main ? main.kids.filter((k) => (isEl(k) ? !['br', 'style'].includes(k.tag) && (k.tag !== 'p' || textOf(k).trim()) : k.text.trim())) : []
    ts.forEach((t, n) => {
      const x = readTable(d, t, n)
      if (main && !d.props && ts.length === 1 && real.length === 1 && real[0] === t) { x.title = d.title; x.icon = d.icon; d.whole = x }
      d.tables.push(x)
    })
    for (const a of findAll(top, (e) => e.tag === 'figure' && has(e, 'link-to-page')).map((e) => byTag(e, 'a'))) { const p = a && f.find(dir, a.at.href || ''); if (p) d.links.add(p) }
    for (const p of findAll(top, (e) => e.tag === 'p')) { const k = p.kids.filter((x) => (isEl(x) ? true : x.text.trim())); if (k.length === 1 && isEl(k[0]) && k[0].tag === 'a') { const q = f.find(dir, k[0].at.href || ''); if (q) d.links.add(q) } }
    return d
  }
  /** Database tables, outermost element of each: the box with its name, or the bare table. */
  function tablesIn(n: HEl, out: HEl[] = []): HEl[] {
    for (const k of n.kids) if (isEl(k)) { if (has(k, 'collection-content') && (k.tag === 'table' || byTag(k, 'table'))) out.push(k); else tablesIn(k, out) }
    return out
  }
  function readTable(d: Doc, box: HEl, n: number): Table {
    const tb = box.tag === 'table' ? box : findEl(box, (e) => e.tag === 'table')!
    const h4 = box.tag === 'table' ? null : byClass(box, 'collection-title')
    const ic = h4 && byClass(h4, 'icon')
    const name = h4 ? clean(h4.kids.filter((k) => k !== ic).map(textOf).join('')) : ''
    const keep = (s: string) => { const p = f.find(d.dir, s); return p ? f.keep(p)?.url || null : null }
    const ths = findAll(byTag(tb, 'thead') || tb, (e) => e.tag === 'th')
    const head = ths.map((th) => ({ name: clean(textOf(th)).replace(/\n/g, ' '), type: typeOf(cls(findEl(th, (e) => e.tag === 'svg') || { tag: '', at: {}, kids: [] }).find((c) => /^types/.test(c)) || '') }))
    const rows = findAll(byTag(tb, 'tbody') || tb, (e) => e.tag === 'tr').filter((r) => r.kids.some((k) => isEl(k) && k.tag === 'td')).map((r) => {
      const cells = r.kids.filter((k): k is HEl => isEl(k) && k.tag === 'td')
      const ti = Math.max(0, cells.findIndex((c) => has(c, 'cell-title')))
      // The row's icon stands before its name, and is no part of it.
      const tc = cells[ti], a = tc && byTag(tc, 'a'), ms = tc?.kids.find((k): k is HEl => isEl(k) && has(k, 'icon'))
      return { id: r.at.id || null, path: (a && !/#/.test(a.at.href || '') && f.find(d.dir, a.at.href || '')) || (r.at.id && hexOf(r.at.id) && f.hex.get(hexOf(r.at.id)!)) || null, title: clean(ms ? textOf({ ...tc, kids: tc.kids.filter((k) => k !== ms) }) : tc ? textOf(tc) : '').replace(/\n/g, ' '), icon: ms ? picture(ms, keep) : null, cells }
    })
    // The title column can be told by its cells even when its drawing was changed.
    if (!head.some((h) => h.type === 'title')) { const i = rows[0] ? rows[0].cells.findIndex((c) => c && has(c, 'cell-title')) : 0; if (head[Math.max(0, i)]) head[Math.max(0, i)].type = 'title' }
    return { doc: d, n, id: box.at.id || null, db: tb.at['data-db'] || null, own: box.at['data-own'] != null, title: name || bare(baseOf(d.path)), icon: ic ? picture(ic, keep) : null, head, rows }
  }

  /* ---------- turning the page itself into blocks, when it is written ---------- */
  function body(d: Doc): J[] {
    const root = treeOf(f.text(d.path)), me = b.items.get(keyOf(d.path))!
    const art = findEl(root, (e) => e.tag === 'article' && has(e, 'page'))
    const main = (art && byClass(art, 'page-body')) || byTag(root, 'body') || root
    const at = new Map(tablesIn(main).map((t, i) => [t, i]))
    const desc = art && findEl(byTag(art, 'header') || art, (e) => has(e, 'page-description'))
    const pageAt = (href: string) => {
      const h = /^https?:\/\/([\w-]+\.)*(notion\.(so|site|com))\//i.test(href) ? hexOf(href.split(/[?#]/)[0]) : null
      const p = h ? f.hex.get(h) : f.find(d.dir, href)
      const i = p ? itemAt(p) : undefined
      return i ? { id: i.id, title: i.title, kind: 'page', child: i.up === me.key } : null
    }
    const kids: HNode[] = desc && textOf(desc).trim() ? [{ tag: 'p', at: {}, kids: desc.kids }, ...main.kids] : main.kids
    return blocksOf(kids, {
      page: pageAt,
      file: (src) => { const p = f.find(d.dir, src); if (!p || /\.(html?|md|csv)$/i.test(p) && itemAt(p)) return null; return f.keep(p, me.id) },
      user: (name) => b.uidOf(b.person(name)),
      db: (el) => {
        const n = at.get(el) ?? at.get(el.kids.find((k): k is HEl => isEl(k) && at.has(k as HEl)) as HEl)
        const t = n == null ? null : d.tables[n], x = t && of.get(t)
        if (!t || !x) return null
        if ((x.own && x.db.first === t) || (t.own && x.db.item.up === me.key)) return N('db', { db: x.db.item.id, link: false })
        const id = bid()
        const shown = t.head.map((h) => x.db.cols.get(fold(h.name))?.id).filter((q): q is string => !!q)
        b.linked.push({ block: id, db: x.db.item.key, views: [{ type: 'table', name: t.title !== x.db.title ? t.title : '', cfg: { order: shown, hidden: x.db.item.db!.props.filter((q) => !shown.includes(q.id)).map((q) => q.id) } }] })
        return { ...N('db', { db: x.db.item.id, link: true }), attrs: { id, db: x.db.item.id, link: true } }
      },
    })
  }
}
/** What an icon beside a name shows: a drawing, a picture or an emoji. */
const picture = (e: HEl, keep: (s: string) => string | null): any => { const im = e.tag === 'img' ? e : byTag(e, 'img'); return drawn(e) || (im?.at.src ? iconOf(im.at.src, keep) : textOf(e).trim() ? { t: 'emoji', v: textOf(e).trim() } : null) }
const plain = (el: HEl) => clean(textOf(el)).replace(/^@(?=\S)/, '')
/** The date itself, when the file gives it beside the words for it. */
const exact = (el: HEl): DateVal | null => { const t = findEl(el, (e) => e.tag === 'time' && /^\d{4}-\d\d-\d\d/.test(e.at.datetime || '')); return t ? { s: t.at.datetime, ...(t.at['data-end'] ? { e: t.at['data-end'] } : {}) } : null }
/** A column with no drawing we know: read from what its cells look like. */
function guessCell(els: HEl[]): PropType | null {
  const some = (f: (e: HEl) => boolean) => els.some((e) => !!findEl(e, f))
  if (some((e) => has(e, 'status-value'))) return 'status'
  if (some((e) => has(e, 'selected-value'))) return els.some((e) => findAll(e, (x) => has(x, 'selected-value')).length > 1) ? 'multi' : 'select'
  if (some((e) => has(e, 'checkbox'))) return 'checkbox'
  if (some((e) => has(e, 'user'))) return 'person'
  if (some((e) => e.tag === 'time')) return 'date'
  if (some((e) => has(e, 'url-value'))) return 'url'
  if (some((e) => e.tag === 'a' && /\.html?$/i.test(e.at.href || ''))) return 'relation'
  return null
}

/** Two relation columns that always say the same thing from both sides are one two-way relation. */
export function pairUp(b: Book, list: Item[]) {
  const rows = new Map<string, Item[]>()
  for (const i of b.items.values()) if (i.up) { const l = rows.get(i.up); if (l) l.push(i); else rows.set(i.up, [i]) }
  const sig = (db: Item, p: Prop, flip: boolean) => { const s = new Set<string>(); for (const r of rows.get(db.key) || []) for (const k of r.rel?.[p.id] || []) s.add(flip ? k + '\u0001' + r.key : r.key + '\u0001' + k); return s }
  for (const a of list) for (const p of a.db!.props) {
    if (p.type !== 'relation' || p.relation!.back) continue
    const t = b.items.get(p.relation!.db)
    if (!t?.db) continue
    const mine = sig(a, p, false)
    if (!mine.size) continue
    for (const q of t.db.props) {
      if (q === p || q.type !== 'relation' || q.relation!.back || q.relation!.db !== a.key) continue
      const other = sig(t, q, true)
      if (other.size !== mine.size || [...mine].some((x) => !other.has(x))) continue
      p.relation!.back = q.id; q.relation!.back = p.id
      break
    }
  }
  for (const a of list) features(a, rows.get(a.key) || [])
}
/** Sub-items and dependencies, known by their names, turn on the screens that use them. */
export function features(a: Item, rows: Item[]) {
  const self = a.db!.props.filter((p) => p.type === 'relation' && p.relation!.db === a.key && p.relation!.back)
  const find = (re: RegExp) => self.find((p) => re.test(p.name))
  const up = find(/^parent\b|parent (item|task)|الأساسية|الرئيسية/i), down = find(/^sub[- ]?(item|task|project)s?|الفرعية/i)
  const one = up || (down && self.find((p) => p.id === down.relation!.back))
  if (one && one.relation!.back && !a.db!.settings.sub && rows.every((r) => (r.rel?.[one.id]?.length || 0) <= 1)) { one.relation!.limit = 1; a.db!.settings.sub = { parent: one.id, child: one.relation!.back } }
  const wait = find(/^blocked by|waiting on|depends on|مستني|متوقفة على/i), stop = find(/^blocking|^blocks|بتوقف/i)
  const w = wait || (stop && self.find((p) => p.id === stop.relation!.back))
  if (w && w.relation!.back && w !== one && !a.db!.settings.dep) a.db!.settings.dep = { blockedBy: w.id, blocking: w.relation!.back, shift: 'none' }
}
