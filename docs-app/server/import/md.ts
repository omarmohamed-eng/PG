// Markdown files, and Notion's "Markdown & CSV" export, where every database is a CSV beside a folder with its rows.
import type { Prop } from '../../shared/types.ts'
import { decodeText, readCsv } from '../../shared/csv.ts'
import { fold } from '../../shared/engine.ts'
import { guessColumn } from '../../shared/guess.ts'
import { blocksOf } from '../../shared/html2blocks.ts'
import { frontMatter, mdHtml } from '../../shared/md.ts'
import { N, type J } from '../../shared/schema.ts'
import { bare, baseOf, dirOf, extOf, foldersOf, hexOf, nest, type Doc0, type Files } from './files.ts'
import { col, pause, putText, type Book, type Item } from './book.ts'
import { pairUp, treeOf } from './html.ts'

interface Md extends Doc0 { title: string; icon: any; lines: string[]; data: [string, string][] }
/** A relation in the text form: name, then where it is, for each one. */
const REL = /\s*(.*?) \(((?:https?:\/\/(?:[\w-]+\.)*notion\.(?:so|site|com)\/|(?:\.{1,2}\/)*(?=[^()\s]*%20|[^()\s]*\.(?:md|csv)))(?:[^()\s]|\([^()\s]*\))*)\)(?:,|$)/g
const relsOf = (v: string) => { const out: { name: string; to: string }[] = []; let end = 0; for (const m of v.matchAll(REL)) { if (m.index !== end) return []; out.push({ name: m[1], to: m[2] }); end = m.index + m[0].length } return end >= v.trimEnd().length ? out : [] }

export async function readMd(b: Book, f: Files, step: (n: number, of: number) => void) {
  const now = Math.max(0, ...[...f.map.values()].map((e) => e.time)) || Date.now()
  const paths = f.paths('md', 'markdown', 'mdown')
  const notion = [...f.map.keys()].some((p) => /\.(md|csv)$/i.test(p) && /\s[0-9a-f]{32}(_all)?\.\w+$/i.test(p))
  const vault = [...f.map.keys()].some((p) => /(^|\/)\.obsidian\//.test(p))
  const keyOf = (p: string) => 'f:' + p
  const docs = new Map<string, Md>()
  const at = new Map<string, Item>()
  const itemAt = (p: string) => at.get(p)
  let done = 0
  for (const path of paths) {
    if (/(^|\/)\.(obsidian|trash|git)\//.test(path)) continue
    const { data, body } = frontMatter(f.text(path))
    const lines = body.replace(/\r\n?/g, '\n').split('\n')
    let i = lines.findIndex((l) => l.trim())
    const h = i >= 0 ? /^#\s+(.+?)\s*#*\s*$/.exec(lines[i]) : null
    const said = data.find(([k]) => k.toLowerCase() === 'title')?.[1]
    let title = said || (h ? h[1] : bare(baseOf(path)))
    if (h && (!said || fold(said) === fold(h[1]))) lines.splice(0, i + 1); else if (i < 0) i = 0
    const em = /^(\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*)\s+(?=\S)/u.exec(title)
    if (em) title = title.slice(em[0].length)
    const links = new Set<string>()
    for (const l of lines) { const m = /^\s*\[[^\]]*\]\((.+)\)\s*$/.exec(l), p = m && f.find(dirOf(path), m[1]); if (p) links.add(p) }
    const d: Md = { path, dir: dirOf(path), title: title.replace(/\\([\\`*_{}[\]()#+.!|~>-])/g, '$1').replace(/(\*\*|__|`)(.+?)\1/g, '$2'), icon: em ? { t: 'emoji', v: em[1] } : null, lines, links, data: data.filter(([k]) => k.toLowerCase() !== 'title') }
    docs.set(path, d)
    at.set(path, b.add({ key: keyOf(path), kind: 'page', up: null, title: d.title, icon: d.icon, body: () => body0(d) }))
    if (++done % 50 === 0) { step(done, paths.length); await pause() }
  }

  /* ---------- databases ---------- */
  const groups = new Map<string, { plain?: string; all?: string }>()
  for (const p of f.paths('csv')) { const all = /_all\.csv$/i.test(p), k = p.replace(/(_all)?\.csv$/i, ''); const g = groups.get(k) || {}; if (all && notion) g.all = p; else g.plain = p; groups.set(k, g) }
  const dbs: { item: Item; rels: { p: Prop; got: { row: Item; dir: string; to: { name: string; to: string }[] }[] }[] }[] = []
  for (const [k, g] of groups) {
    const main = (g.all || g.plain)!
    const t = readCsv(decodeText(f.read(main)))
    const first = g.all && g.plain ? readCsv(decodeText(f.read(g.plain)))[0] || [] : []
    const head = (t[0] || ['Name']).map((h) => h.replace(/\s+/g, ' ').trim())
    const dir = dirOf(main)
    const it = b.add({ key: keyOf(main), kind: 'db', up: null, title: bare(baseOf(k + '.csv')), db: { props: [], settings: notion ? { inline: true } : {}, views: [] } })
    for (const p of [g.plain, g.all]) if (p) { at.set(p, it); if (!docs.has(p)) docs.set(p, { path: p, dir, title: it.title, icon: null, lines: [], links: new Set(), data: [] }) }
    /* rows, matched to their own pages by title and, when titles repeat, by what the page says about itself */
    const own = [...new Set(foldersOf(main))].flatMap((d) => paths.filter((p) => dirOf(p) === d)).map((p) => docs.get(p)!)
    const free = new Set(own)
    const said = (d: Md) => { const o = new Map<string, string>(); let i = d.lines.findIndex((l) => l.trim()); for (; i >= 0 && i < d.lines.length; i++) { const c = head.find((h, n) => n > 0 && h && (d.lines[i].startsWith(h + ': ') || d.lines[i].trim() === h + ':')); if (!c) break; o.set(c, d.lines[i].slice(c.length + 1).trim()) } return { o, i: Math.max(0, i) } }
    const facts = new Map(own.map((d) => [d, said(d)]))
    const rows: { item: Item; vals: string[]; dir: string }[] = []
    for (const [n, r] of t.slice(1).entries()) {
      const name = (r[0] || '').replace(/\s*\n\s*/g, ' ').trim()
      const near = [...free].filter((d) => fold(d.title) === fold(name) || (!name && /^(untitled|بدون عنوان)$/i.test(d.title)))
      const d = near.length > 1 ? near.map((x) => ({ x, s: head.filter((h, i) => i > 0 && (r[i] || '').trim() === (facts.get(x)!.o.get(h) || '')).length })).sort((x, y) => y.s - x.s)[0].x : near[0]
      if (d) free.delete(d)
      const item = d ? at.get(d.path)! : b.add({ key: `${it.key}/${n}`, kind: 'page', up: it.key, title: name })
      item.up = it.key
      if (name) item.title = d?.icon ? d.title : name
      rows.push({ item, vals: r, dir: d ? d.dir : dir })
    }
    // Pages in the folder that no line of the table names are rows as well.
    for (const d of free) { const item = at.get(d.path)!; item.up = it.key; const o = facts.get(d)!.o; rows.push({ item, vals: head.map((h, i) => (i ? o.get(h) || '' : d.title)), dir: d.dir }) }
    for (const d of own) d.lines = d.lines.slice(facts.get(d)!.i)
    /* columns */
    const rels: (typeof dbs)[number]['rels'] = []
    const db = it.db!
    for (const [i, name] of head.entries()) {
      if (!i) { db.props.push(col('title', name || 'Name')); continue }
      const vals = rows.map((r) => (r.vals[i] || '').trim()), full = vals.filter(Boolean)
      const hits = full.map(relsOf)
      if (full.length && hits.every((x) => x.length)) {
        const p = col('relation', name)
        db.props.push(p)
        rels.push({ p, got: rows.map((r, n) => ({ row: r.item, dir: r.dir, to: relsOf(vals[n]) })).filter((x) => x.to.length) })
        continue
      }
      // Files sit in the folder of the row's page.
      const inside = (r: (typeof rows)[number], v: string) => v.split(/,\s*(?=\S)/).map((x) => { const q = f.find(r.dir, x) || f.find(dir, x); return q && !['md', 'csv'].includes(extOf(q)) ? x : /^https?:\/\/\S+\.\w{2,5}([?#]|$)/.test(x) ? x : null })
      if (full.length && rows.every((r, n) => !vals[n] || inside(r, vals[n]).every(Boolean)) && rows.some((r, n) => vals[n] && inside(r, vals[n]).some((x) => x && !/^https?:/.test(x)))) {
        const p = col('files', name)
        db.props.push(p)
        rows.forEach((r, n) => { if (vals[n]) (r.item.vals ||= {})[p.id] = () => inside(r, vals[n]).map((x) => f.val(f.find(r.dir, x!) ? r.dir : dir, x!, r.item.id)).filter(Boolean) })
        continue
      }
      const g = guessColumn(name, vals, { order: 'mdy' })
      const type = PERSON.test(name) && ['text', 'select', 'multi'].includes(g.type) && full.length && full.every((v) => v.split(/\s*,\s*/).every((x) => x.length < 50 && !/\d{3}|https?:/.test(x))) ? 'person' : g.type
      const p = col(type, name, type === 'number' && g.fmt ? { num: { fmt: g.fmt } } : {})
      db.props.push(p)
      rows.forEach((r, n) => putText(b, r.item, p, vals[n], { order: g.order || 'mdy', now }))
    }
    const shown = first.length ? first.map((h) => h.replace(/\s+/g, ' ').trim()) : head
    const order = [...shown.map((h) => db.props[head.indexOf(h)]).filter(Boolean), ...db.props.filter((p) => !shown.includes(p.name))].map((p) => p.id)
    const hidden = db.props.filter((p) => p.type !== 'title' && !shown.includes(p.name)).map((p) => p.id)
    const st = db.props.find((p) => p.type === 'status')
    db.views.push({ type: 'table', cfg: { order, ...(hidden.length ? { hidden } : {}) } }, ...(st ? [{ type: 'board' as const, cfg: { group: { p: st.id } } }] : []))
    dbs.push({ item: it, rels })
  }
  /* relations, now that every row is known */
  for (const { item, rels } of dbs) for (const { p, got } of rels) {
    const to = new Map<Item, number>()
    const hits = got.map((g) => ({ g, l: g.to.map((x) => { const q = f.find(g.dir, x.to) || (hexOf(x.to) && f.hex.get(hexOf(x.to)!)) || null; const i = q ? at.get(q) : undefined, u = i?.up ? b.items.get(i.up) : null; if (i && u?.db) { to.set(u, (to.get(u) || 0) + 1); return i } return null }) }))
    const db = [...to].sort((x, y) => y[1] - x[1])[0]?.[0]
    if (!db) { p.type = 'text'; b.note('relation_out', `${item.title}: ${p.name}`); for (const g of got) (g.row.vals ||= {})[p.id] = g.to.map((x) => x.name).join(', '); continue }
    p.relation = { db: db.key }
    for (const { g, l } of hits) { const k = l.filter((i): i is Item => !!i && i.up === db.key).map((i) => i.key); if (k.length) (g.row.rel ||= {})[p.id] = k }
  }
  pairUp(b, dbs.map((d) => d.item))

  nest(b, docs, itemAt, notion ? undefined : (dir) => b.add({ key: 'd:' + dir, kind: 'page', up: null, title: baseOf(dir), icon: { t: 'icon', v: 'folder', c: 'default' } }))
  step(paths.length, paths.length)

  function body0(d: Md): J[] {
    const me = at.get(d.path)!
    const wiki = (name: string) => {
      const n = name.split('#')[0].trim()
      if (!n) return null
      const hit = f.find('', n) || f.find('', n + '.md') || f.find(d.dir, n) || f.find(d.dir, n + '.md') || [...f.map.keys()].find((p) => baseOf(p).toLowerCase() === n.toLowerCase() || baseOf(p).toLowerCase() === n.toLowerCase() + '.md')
      return hit ? '/' + hit.split('/').map(encodeURIComponent).join('/') : null
    }
    const root = treeOf(mdHtml(d.lines.join('\n'), { html: true, breaks: notion || vault, wiki: notion ? undefined : wiki }))
    const page = (href: string) => {
      const h = /^https?:\/\/([\w-]+\.)*(notion\.(so|site|com))\//i.test(href) ? hexOf(href.split(/[?#]/)[0]) : null
      const p = h ? f.hex.get(h) : f.find(d.dir, href)
      const i = p ? at.get(p) : undefined
      return i ? { id: i.id, title: i.title, kind: i.kind, child: i.up === me.key } : null
    }
    const bs = blocksOf(root.kids, { page, file: (src) => { const p = f.find(d.dir, src); return p && !at.has(p) ? f.keep(p, me.id) : null }, user: (n) => b.uidOf(b.person(n)) })
    const facts = d.data.filter(([, v]) => v)
    return facts.length ? [N('table', { head: false, hcol: true }, facts.map(([k, v]) => ({ type: 'table_row', content: [k, v].map((x) => ({ type: 'table_cell', attrs: { colspan: 1, rowspan: 1 }, content: [{ type: 'line', content: x ? [{ type: 'text', text: x }] : [] }] })) }))), ...bs] : bs
  }
}
const PERSON = /^(owner|assignee|assigned( to)?|person|people|lead|manager|reviewer|author|responsible|dri|member|created by|المسؤول|مسؤول|المكلف|صاحب|المالك|الشخص|المسئول|مدير)/i
