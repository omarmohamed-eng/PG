// Tables as text: reading any CSV people have, and writing one that Excel opens with Arabic intact.
import type { Prop, Row } from './types.ts'
import { cellText, type Env } from './engine.ts'

export function readCsv(text: string): string[][] {
  let s = text.replace(/^\ufeff/, '')
  const sep = delimiter(s)
  // Excel's own hint about the separator is not data.
  s = s.replace(/^sep=.\r?\n/, '')
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c; continue }
    if (c === '"' && !cell) { q = true; continue }
    if (c === sep) { row.push(cell); cell = ''; continue }
    if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0]) rows.push(row); row = []; continue }
    cell += c
  }
  if (cell || row.length) { row.push(cell); if (row.length > 1 || row[0]) rows.push(row) }
  return rows
}
function delimiter(s: string): string {
  const hint = /^sep=(.)/.exec(s)
  if (hint) return hint[1]
  const n: Record<string, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 }
  let q = false
  for (let i = 0, lines = 0; i < s.length && lines < 5; i++) { const c = s[i]; if (c === '"') q = !q; else if (!q) { if (c === '\n') lines++; else if (c in n) n[c]++ } }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(n).sort((a, b) => b[1] - a[1])[0][0] : ','
}
/** Text files from Windows in Arabic are often not UTF-8. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1256').decode(b) }
}
const q = (s: string) => (/[",\n\r]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
/** Text that a spreadsheet would run as a formula is kept as text. */
const tame = (s: string) => (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-?[\d.,]+%?$/.test(s)) ? "'" + s : s)
export const writeCsv = (rows: string[][]) => '\ufeff' + rows.map((r) => r.map((c) => q(tame(c ?? ''))).join(',')).join('\r\n')
/** A cell the way every spreadsheet reads it: plain dates, and no thousands marks to trip over. */
export function csvText(p: Prop, r: Row, env: Env): string {
  const v = r.props[p.id] as any
  if (p.type === 'date' && v?.s) return [v.s, v.e].filter(Boolean).map((d: string) => d.replace('T', ' ')).join(' → ')
  if (p.type === 'files' && Array.isArray(v)) return v.map((f) => f.name).join(', ')
  return cellText(p, r, env)
}
