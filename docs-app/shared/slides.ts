// A page as slides. They end at its dividers, and a page that has none is cut at its big headings.
import { docText, type J } from './schema.ts'

const blank = (b: J) => b.type === 'blk' && (b.attrs?.t || 'p') === 'p' && !(b.content || []).some((c) => c.content?.length)
/** Blocks that only help someone find their way in a long page. */
const guides = new Set(['toc', 'crumbs'])
export function slidesOf(doc: J[]): J[][] {
  const lines = doc.some((b) => b.type === 'divider'), out: J[][] = []
  let now: J[] = []
  const end = () => {
    while (now.length && blank(now[0])) now.shift()
    while (now.length && blank(now[now.length - 1])) now.pop()
    if (now.length) out.push(now)
    now = []
  }
  for (const b of doc) {
    if (lines ? b.type === 'divider' : b.type === 'blk' && ['h1', 'h2'].includes(b.attrs?.t)) end()
    if (b.type !== 'divider' && !guides.has(b.type)) now.push(b)
  }
  end()
  return out
}
/** What a slide is called in the list of slides: its first words. */
export function nameOfSlide(s: J[]): string {
  for (const b of s) { const t = docText(b, 400).replace(/\s+/g, ' ').trim(); if (t) return t.length > 60 ? t.slice(0, 59).trimEnd() + '…' : t }
  return ''
}
const holds = (b: J, id: string): boolean => b.attrs?.id === id || !!b.content?.some((c) => holds(c, id))
export const slideAt = (l: J[][], id: string) => l.findIndex((s) => s.some((b) => holds(b, id)))
