// Excel files: every visible sheet as plain text values, with dates, percents and merged cells read the way they look.
import type { Entry } from '../zip.ts'
import { ZipIn } from '../zip.ts'
import type { Sheet } from './book.ts'

const un = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as any)[e] ?? m)).replace(/_x([0-9A-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
const at = (tag: string, k: string) => { const m = new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(tag); return m ? un(m[1]) : null }
const texts = (xml: string) => un([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''))
const colOf = (ref: string) => { let n = 0; for (const c of ref) { if (c < 'A' || c > 'Z') break; n = n * 26 + c.charCodeAt(0) - 64 } return n - 1 }
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])
const isDate = (f: string) => /[ymdhs]/i.test(f.replace(/"[^"]*"|\\.|\[[^\]]*\]|General/g, ''))
const onlyTime = (f: string) => !/[yd]/i.test(f.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')) && /h/i.test(f)

export function readXlsx(path: string): Sheet[] {
  const z = new ZipIn(path)
  try {
    const all = new Map<string, Entry>(z.list.map((e) => [e.name.toLowerCase(), e]))
    const get = (p: string) => { const e = all.get(p.replace(/^\//, '').toLowerCase()); return e ? z.read(e).toString('utf8') : '' }
    const wb = get('xl/workbook.xml')
    if (!wb) throw new Error('bad_xlsx')
    const rels = new Map([...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => { const t = at(m[0], 'Target') || ''; return [at(m[0], 'Id'), t.startsWith('/') ? t.slice(1) : 'xl/' + t] }))
    const old = /date1904="(1|true)"/.test(wb)
    const strings = [...get('xl/sharedstrings.xml').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\/>/g)].map((m) => texts(m[1] || ''))
    const css = get('xl/styles.xml')
    const own = new Map([...css.matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)].map((m) => [+at(m[0], 'numFmtId')!, at(m[0], 'formatCode') || '']))
    const xfs = [...(/<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(css)?.[1] || '').matchAll(/<(?:\w+:)?xf\b[^>]*>/g)].map((m) => { const id = +(at(m[0], 'numFmtId') || 0), f = own.get(id) || ''; return { date: DATES.has(id) || isDate(f), time: [18, 19, 20, 21, 45, 46, 47].includes(id) || (!!f && onlyTime(f)), pct: id === 9 || id === 10 || /%/.test(f), cur: /\$|USD/.test(f) ? '$' : /€|EUR/.test(f) ? '€' : /£/.test(f) ? '£' : /SAR|ر\.?س|ريال|﷼/.test(f) ? 'SAR' : /EGP|ج\.?م/.test(f) ? 'EGP' : /AED/.test(f) ? 'AED' : '' } })
    const out: Sheet[] = []
    for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
      if (/hidden/i.test(at(m[0], 'state') || '')) continue
      const xml = get(rels.get(at(m[0], 'r:id') || at(m[0], 'id') || '') || '')
      if (!xml) continue
      const rows: string[][] = []
      for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
        const n = at(r[1], 'r') ? +at(r[1], 'r')! - 1 : rows.length
        if (n > 200000) break
        const row: string[] = (rows[n] ||= [])
        let c = 0
        for (const k of (r[2] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const ref = at(k[1], 'r'), i = ref ? colOf(ref) : c
          c = i + 1
          if (i > 500 || !k[2]) continue
          const t = at(k[1], 't') || 'n', s = xfs[+(at(k[1], 's') || 0)]
          const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(k[2])?.[1] ?? ''
          row[i] = t === 's' ? strings[+v] ?? '' : t === 'inlineStr' ? texts(k[2]) : t === 'b' ? (v === '1' ? 'Yes' : 'No') : t === 'e' ? '' : t === 'str' ? un(v) : t === 'd' ? v.replace('T', ' ').replace(/ 00:00(:00)?(\.0+)?Z?$/, '') : number(v, s, old)
        }
      }
      // A merged box shows one value; every row it covers gets it.
      for (const g of xml.matchAll(/<(?:\w+:)?mergeCell\b[^>]*>/g)) {
        const q = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(at(g[0], 'ref') || '')
        if (!q) continue
        const a = colOf(q[1]), b = colOf(q[3]), y = +q[2] - 1, y2 = +q[4] - 1, v = rows[y]?.[a]
        if (v && y2 > y && a === b && y2 - y < 5000) for (let i = y + 1; i <= y2; i++) (rows[i] ||= [])[a] ||= v
      }
      const full: string[][] = []
      for (let i = 0; i < rows.length; i++) full.push(Array.from(rows[i] || [], (x) => x ?? ''))
      out.push({ name: at(m[0], 'name') || `Sheet ${out.length + 1}`, ...tableIn(full) })
    }
    return out.filter((s) => s.head.length)
  } finally { z.close() }
}
function number(v: string, s: { date: boolean; time: boolean; pct: boolean; cur: string } | undefined, old: boolean): string {
  if (v === '' || !Number.isFinite(+v)) return v
  const n = +v
  if (s?.date) {
    if (s.time || n < 1) { const m = Math.round((n % 1) * 1440); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
    // Excel counts days from 1900 and thinks that year had a 29 February.
    const d = new Date(Math.round((n + (old ? 24107 : n < 60 ? 1 : 0) - 25569) * 1440) * 60000).toISOString()
    return d.slice(11, 16) === '00:00' ? d.slice(0, 10) : d.slice(0, 16).replace('T', ' ')
  }
  const t = String(+n.toPrecision(15))
  return s?.pct ? `${+(n * 100).toPrecision(12)}%` : s?.cur ? (/[A-Z]/.test(s.cur) ? `${t} ${s.cur}` : s.cur + t) : t
}
/** Finds the line of column names, past any title written above it, and drops empty lines and columns. */
export function tableIn(all: string[][]): { head: string[]; rows: string[][] } {
  const rows = all.filter((r) => r.some((c) => c?.trim()))
  if (!rows.length) return { head: [], rows: [] }
  const fill = (r: string[]) => r.filter((c) => c?.trim()).length
  const wide = Math.max(...rows.slice(0, 40).map(fill))
  const texty = (r: string[]) => { const f = r.filter((c) => c?.trim()); return f.filter((c) => !/^[\d.,%$€£\s/:-]+$/.test(c)).length >= f.length * 0.6 }
  let h = rows.slice(0, 12).findIndex((r) => fill(r) >= Math.max(1, wide * 0.6) && texty(r))
  if (h < 0) h = 0
  const w = Math.max(...rows.slice(h).map((r) => r.length))
  const keep = Array.from({ length: w }, (_, i) => i).filter((i) => rows.slice(h).some((r) => r[i]?.trim()))
  return { head: keep.map((i) => (rows[h][i] || '').trim()), rows: rows.slice(h + 1).map((r) => keep.map((i) => r[i] ?? '')) }
}
