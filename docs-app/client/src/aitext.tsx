// The assistant's words on screen: Markdown, with links to our own pages, coloured code, tables and numbered sources.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { MARK, type AiSrc } from '../../shared/ai.ts'
import { mdMaker } from '../../shared/md.ts'
import { copySoon, copyText } from './api.ts'
import { L } from './i18n.ts'
import { refOf, toast } from './store.ts'
import { openPage } from './route.ts'
import { useKatex } from './editor/blocks.tsx'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** The side a text is read from: by most of its words, so an Arabic sentence that begins with an English name stays Arabic. */
export function lean(s: string): 'rtl' | 'ltr' | undefined {
  const t = s.replace(/`[^`]*`|https?:\S+|\]\([^)]*\)/g, ' ')
  const ar = t.match(/[\u0600-\u06FF]{2,}/g)?.length || 0, la = t.match(/[A-Za-z]{2,}/g)?.length || 0
  return ar ? (ar * 2 >= la ? 'rtl' : 'ltr') : la ? 'ltr' : undefined
}
const PAGE = /^(?:\/p\/|(https?:\/\/[^/]+)\/p\/)([0-9a-z]+)(?:[/?#]|$)/
/** One of our own pages, if that is where the link leads. */
const pageAt = (href: string) => { const m = PAGE.exec(href); return m && (!m[1] || m[1] === location.origin) ? m[2] : null }
const md = mdMaker({ breaks: true })
md.core.ruler.push('sides', (st) => {
  const ts = st.tokens
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]
    if (t.nesting !== 1 || !['paragraph_open', 'heading_open', 'bullet_list_open', 'ordered_list_open', 'blockquote_open', 'table_open'].includes(t.type)) continue
    // A list, a table and a quote are read from one side as a whole.
    let s = ''
    for (let k = i + 1; k < ts.length && !(ts[k].level === t.level && ts[k].nesting === -1); k++) if (ts[k].type === 'inline') s += ' ' + ts[k].content
    const d = lean(s)
    if (d) t.attrSet('dir', d)
  }
})
md.renderer.rules.link_open = (ts, i) => {
  const href = String(ts[i].attrGet('href') || ''), id = pageAt(href)
  if (!id) return `<a href="${esc(href)}" class="lnk" target="_blank" rel="noopener noreferrer">`
  const icon = refOf(id)?.icon
  return `<a href="${esc(href)}" class="ait-p" data-p="${id}">${icon?.t === 'emoji' ? `<span class="em">${esc(icon.v)}</span>` : ''}`
}
md.renderer.rules.image = (ts, i) => `<a href="${esc(String(ts[i].attrGet('src') || ''))}" class="lnk" target="_blank" rel="noopener noreferrer">${esc(ts[i].content || String(ts[i].attrGet('src') || ''))}</a>`
md.renderer.rules.table_open = (ts, i) => `<div class="ait-t"><table dir="${ts[i].attrGet('dir') || 'auto'}">`
md.renderer.rules.table_close = () => '</table></div>'
md.renderer.rules.fence = md.renderer.rules.code_block = (ts, i) => {
  const lang = ts[i].info?.trim().split(/\s+/)[0] || '', code = ts[i].content.replace(/\n$/, '')
  const l = lang === 'html' ? 'xml' : lang
  const html = hl?.getLanguage(l) && code.length < 40_000 ? hl.highlight(code, { language: l, ignoreIllegals: true }).value : esc(code)
  if (lang && !hl) wantHl()
  return `<div class="ait-c" dir="ltr"><header><span>${esc(lang)}</span><button type="button" data-copy>${L('انسخ', 'Copy')}</button></header><pre><code>${html}</code></pre></div>`
}
let hl: any = null, asked = false
const waiting = new Set<() => void>()
function wantHl() { if (asked) return; asked = true; import('highlight.js/lib/common').then((m) => { hl = m.default; waiting.forEach((f) => f()) }).catch(() => { asked = false }) }

/** While words are still coming, a link or a bold word that has no end yet is shown without its signs. */
function tidy(s: string): string {
  const at = s.lastIndexOf('\n') + 1
  let l = s.slice(at)
  if ((s.match(/^\s*(```|~~~)/gm)?.length || 0) % 2) return s
  l = l.replace(/⟦\d*$/, '').replace(/!?\[([^\]\n]*)(?:\](?:\([^)\n]*)?)?$/, '$1').replace(/^\s*[-*+]\s*$|^\s*\d+[.)]?$|^\s*#+\s*$/, '')
  for (const m of ['**', '`']) if (l.split(m).length % 2 === 0) l = l.endsWith(m) ? l.slice(0, -m.length) : l + m
  return s.slice(0, at) + l
}
function toHtmlOf(s: string, src: AiSrc[] | undefined, live: boolean): string {
  return md.render(live ? tidy(s) : s).replace(MARK, (_m, n) => { const x = src?.[+n - 1]; return x ? `<a class="ait-n" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" data-tip="${esc(x.title || x.url)}">${n}</a>` : '' })
}
export const TextV = memo(function TextV({ s, src, live }: { s: string; src?: AiSrc[]; live?: boolean }) {
  const [v, setV] = useState(0), box = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = () => setV((n) => n + 1); waiting.add(f); return () => { waiting.delete(f) } }, [])
  const html = useMemo(() => toHtmlOf(s, src, !!live), [s, src, live, v])
  const maths = html.includes('data-math') || html.includes('class="equation"')
  const click = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest('a[data-p]') as HTMLElement | null, c = (e.target as Element).closest('[data-copy]') as HTMLElement | null
    if (a) { e.preventDefault(); openPage(a.dataset.p!, e) }
    if (c) copyText(c.closest('.ait-c')!.querySelector('code')!.textContent || '').then((ok) => { if (ok) { c.textContent = L('اتنسخ', 'Copied'); setTimeout(() => { c.textContent = L('انسخ', 'Copy') }, 1500) } })
  }
  return <div className="ait" ref={box} dir={lean(s)} onClick={click} onAuxClick={(e) => { const a = (e.target as Element).closest('a[data-p]') as HTMLElement | null; if (a && e.button === 1) { e.preventDefault(); openPage(a.dataset.p!, e) } }}>
    <div dangerouslySetInnerHTML={{ __html: html }} />{maths && <Maths box={box} html={html} />}
  </div>
})
/** Equations are drawn after the text around them is on screen. */
function Maths({ box, html }: { box: React.RefObject<HTMLDivElement | null>; html: string }) {
  const kx: any = useKatex()
  useEffect(() => {
    if (!kx) return
    for (const e of box.current?.querySelectorAll<HTMLElement>('[data-math], figure.equation') || []) try { kx.render(e.dataset.math ?? e.textContent ?? '', e, { displayMode: e.tagName === 'FIGURE', throwOnError: false }) } catch { /* shown as it was written */ }
  }, [kx, html])
  return null
}
/** An answer as it can stand elsewhere: without the numbers of its sources, and with the whole address of the pages it names. */
export const apart = (s: string) => s.replace(MARK, '').replace(/(\]\(<?)(?=\/p\/[0-9a-z])/g, '$1' + location.origin)
export async function copyAnswer(s: string) {
  if (await copySoon(import('./editor/clip.ts').then((m) => m.mdTexts(apart(s))))) toast(L('اتنسخ', 'Copied'))
}
