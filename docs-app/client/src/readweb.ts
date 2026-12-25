// Reads a page of the web the way a person does: the words and pictures of the article, without the menus and ads around it.
import { Readability } from '@mozilla/readability'
import { cleanDoc, docText, type J } from '../../shared/schema.ts'
import { blocksOf, fromDom } from '../../shared/html2blocks.ts'

export interface Web {
  title: string; site: string; desc: string; by: string; /** The day it came out, as the page says it. */ at: string
  /** The picture the page shows of itself when it is shared, its small icon, and one big enough for a page here. */
  img: string; fav: string; icon: string
  blocks: J[]; words: number; pics: number
}

/* ---------- the page as it was sent ---------- */
const LATE = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-original-src', 'data-actualsrc', 'data-hi-res-src', 'data-url', 'data-image']
const VIDEOS = /\/\/([\w-]+\.)*(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com|dailymotion\.com|loom\.com|spotify\.com|soundcloud\.com|figma\.com|codepen\.io|miro\.com|twitch\.tv|google\.[a-z.]+\/maps)/i
/** The part of the page that says what it is about, whatever name a site gives it. */
const said = (d: Document, ...names: string[]) => { for (const n of names) { const v = d.querySelector(`meta[property="${n}" i], meta[name="${n}" i], meta[itemprop="${n}" i]`)?.getAttribute('content')?.replace(/\s+/g, ' ').trim(); if (v) return v } return '' }
/** The biggest of the sizes a picture comes in, short of the ones made for printing. */
function widest(set: string): string {
  let best = '', n = 0, least = '', m = Infinity
  for (const [, u, k, x] of set.matchAll(/(\S*[^\s,])(?:\s+([\d.]+)([wx]))?\s*(?:,|$)/g)) {
    const w = k ? +k * (x === 'x' ? 1000 : 1) : 1000
    if (w <= 2400 && w > n) { best = u; n = w }
    if (w < m) { least = u; m = w }
  }
  return best || least
}
const low = (s?: string | null) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** "Title | Site" without the site. */
function bare(t: string, heads: string[], ...sites: string[]): string {
  const m = /^(.*\S)\s+[|\-–—·•»:]{1,2}\s+(\S[^|–—·•»]*)$/.exec(t), tail = low(m?.[2])
  return m && tail && (sites.some((s) => low(s) === tail || low(s).startsWith(tail)) || heads.includes(low(m[1]))) ? bare(m[1], heads, ...sites) : t
}
const swap = (e: Element, html: string) => { const t = e.ownerDocument.createElement('template'); t.innerHTML = html; const n = t.content.firstElementChild!; e.replaceWith(n); return n }

/** Makes every address whole and puts back what the page only shows when someone scrolls. */
function ready(d: Document | DocumentFragment, base: string) {
  const abs = (u?: string | null) => { try { const x = new URL((u || '').trim(), base); return u && /^https?:$/.test(x.protocol) ? x.href : '' } catch { return '' } }
  const all = (q: string) => [...d.querySelectorAll<HTMLElement>(q)]
  all('.ad, .ads, .advert, .advertisement, .adsbygoogle, .ad-container, .ad-wrapper, [class*="ad-slot"], [id^="div-gpt-ad"], dialog, [role=dialog], [aria-modal=true], .sr-only, .visually-hidden, .screen-reader-text, .mw-editsection, .noprint, .navbox, sup.reference, .reflist, .mw-jump-link, wbr, nav, [role=navigation], [role=search], [role=banner], [role=contentinfo], body > footer').forEach((e) => e.remove())
  // A picture that opens bigger on a press often sits inside a button.
  for (const b of all('button')) if (b.querySelector('img, picture')) b.replaceWith(...b.childNodes); else b.remove()
  // Formulas carry what they were written from; the drawn letters are of no use elsewhere.
  for (const e of all('.katex, .MathJax, mjx-container, .mwe-math-element, math')) {
    if (!e.isConnected && !d.contains(e)) continue
    const tex = e.querySelector('annotation[encoding*="tex" i]')?.textContent || e.getAttribute('alttext') || e.querySelector('[alttext]')?.getAttribute('alttext') || ''
    const own = /^\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}$/.exec(tex.trim())?.[1] ?? tex
    if (own.trim()) { const s = document.createElement('span'); s.dataset.math = own.trim(); s.textContent = own.trim(); e.replaceWith(s) }
  }
  for (const p of all('picture')) { const i = p.querySelector('img'); if (!i) { p.remove(); continue } if (!i.getAttribute('srcset') && !i.getAttribute('data-srcset')) { const s = [...p.querySelectorAll('source')].map((x) => x.getAttribute('srcset') || x.getAttribute('data-srcset') || '').find((x) => x && !/\.(webp|avif)\b/.test(x)); if (s) i.setAttribute('srcset', s) } p.replaceWith(i) }
  for (const i of all('img')) {
    const own = i.getAttribute('src') || '', late = LATE.map((k) => i.getAttribute(k)).find((v) => v && !v.startsWith('data:') && abs(v)), alt = i.getAttribute('alt') || ''
    const src = abs(widest(i.getAttribute('srcset') || i.getAttribute('data-srcset') || i.getAttribute('data-lazy-srcset') || '')) || abs(late) || (own.startsWith('data:image/') && own.length > 4000 ? own : abs(own))
    const w = +(i.getAttribute('width') || NaN), h = +(i.getAttribute('height') || NaN), emoji = /\p{Extended_Pictographic}/u.test(alt) && alt.length < 12
    // A dot that counts visits, a small sign beside a word, or the face of the writer.
    if (!src || (!emoji && ((w < 60 && h < 60) || /\b(pixel|spacer|blank|1x1|beacon|avatar|gravatar)\b/i.test(src.split('?')[0] + ' ' + i.className)))) { i.remove(); continue }
    for (const a of [...i.attributes]) if (!['alt', 'width', 'height'].includes(a.name)) i.removeAttribute(a.name)
    i.setAttribute('src', src)
  }
  for (const f of all('lite-youtube[videoid]')) swap(f, `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(f.getAttribute('videoid')!)}"></iframe>`)
  for (const f of all('iframe')) { const s = abs(f.getAttribute('src')) || abs(f.getAttribute('data-src')) || abs(f.getAttribute('data-lazy-src')); if (s) f.setAttribute('src', s); else f.remove() }
  for (const m of all('video, audio, source')) { const s = abs(m.getAttribute('src')); if (s) m.setAttribute('src', s); else m.removeAttribute('src') }
  for (const a of all('a')) { const s = a.getAttribute('href') || '', to = /^(mailto|tel):/i.test(s) ? s : s.startsWith('#') ? '' : abs(s); if (to) a.setAttribute('href', to); else a.removeAttribute('href') }
  // A date in the text is part of a sentence here, not a date to be reminded of.
  for (const t of all('time')) t.replaceWith(t.textContent || '')
  codes(all('pre'))
}
/** Code keeps its lines and its language, and loses the numbers and buttons a site draws beside it. */
function codes(l: HTMLElement[]) {
  for (const p of l) {
    if (!p.parentElement) continue
    if (p.parentElement.closest('.gutter, td[class*="gutter"], td[class*="lineno"], td[class*="line-num"]')) { p.remove(); continue }
    const near = [p.querySelector('code'), p, p.parentElement, p.parentElement.parentElement, p.closest('figure, .highlight')].filter((e): e is HTMLElement => !!e)
    const names = near.flatMap((e) => [e.dataset.lang, e.dataset.language, ...(e.className?.toString() || '').split(/[\s;]+/)]).filter((x): x is string => !!x)
    const lang = near.map((e) => e.dataset.lang || e.dataset.language).find(Boolean) || names.map((n) => /^(?:language|lang|highlight-source|highlight-text|brush:?|sourceCode)[-:]?([\w#+-]{1,20})$/i.exec(n)?.[1]).find((x) => x && !/^(none|plaintext)$/i.test(x)) || ''
    p.querySelectorAll('button, .line-numbers-rows, .gutter, .linenos, .lineno, .ln, .hljs-ln-numbers, .copy, .code-toolbar .toolbar').forEach((e) => e.remove())
    p.querySelectorAll('br').forEach((e) => e.replaceWith('\n'))
    if (!(p.textContent || '').trim().includes('\n')) p.querySelectorAll('div, li, .line, .token-line').forEach((e) => { if (e.nextSibling) e.append('\n') })
    const c = document.createElement('code')
    if (lang) c.className = 'language-' + lang.toLowerCase()
    c.textContent = (p.textContent || '').replace(/^\n+|\s+$/g, '')
    p.replaceChildren(c)
    // Some sites lay the numbers and the code out as two cells of a table.
    const t = p.closest('table')
    if (t && t.querySelectorAll('tr').length === 1 && t.querySelectorAll('pre').length === 1) t.replaceWith(p)
  }
}

/* ---------- what is kept ---------- */
const KEEP = new Set(['href', 'src', 'alt', 'colspan', 'rowspan', 'start', 'type', 'checked', 'data-math'])
function blocksFrom(root: Element | DocumentFragment): J[] {
  for (const e of root.querySelectorAll<HTMLElement>('*')) {
    const code = e.localName === 'code' ? /\blanguage-[\w#+-]+/.exec(e.className)?.[0] : ''
    for (const a of [...e.attributes]) if (!KEEP.has(a.name)) e.removeAttribute(a.name)
    if (code) e.className = code
  }
  const turn = (e: Element, tag: string) => { const b = document.createElement(tag); b.append(...e.childNodes); e.replaceWith(b); return b }
  // Several pictures under one caption are pictures of their own.
  for (const f of [...root.querySelectorAll('figure')].reverse()) if (f.querySelectorAll('img').length > 1 || f.querySelector('figure, table')) turn(f, 'div')
  for (const c of root.querySelectorAll('figcaption')) if (!c.closest('figure')) turn(c, 'p')
  for (const c of root.querySelectorAll('table > caption')) { const p = turn(c, 'p'); p.closest('table')!.before(p) }
  // A list of meanings with nothing to explain is text a site pushed inwards.
  for (const l of root.querySelectorAll('dl')) if (!l.querySelector('dt')) { l.querySelectorAll('dd').forEach((x) => turn(x, 'p')); turn(l, 'div') }
  for (const p of root.querySelectorAll('p')) if (p.querySelector('p, div, iframe, video, audio, pre, table, ul, ol, blockquote, figure, h1, h2, h3, h4, h5, h6')) turn(p, 'div')
  const bs = (cleanDoc(blocksOf(fromDom(root))).content || []).map((b): J => {
    const l = b.type === 'blk' && b.attrs?.t === 'p' && b.content?.length === 1 ? b.content[0].content || [] : []
    return l.length === 1 && l[0].type === 'imath' ? { type: 'math', attrs: { id: b.attrs!.id, tex: l[0].attrs!.tex } } : b
  })
  const seen = new Set<string>()
  return bs.filter((b) => {
    if (b.type === 'media') { const s = String(b.attrs?.src || ''); if (!s || seen.has(s)) return false; seen.add(s) }
    return b.type !== 'blk' || !!b.content?.some((x) => x.content?.length)
  })
}
const pictures = (bs: J[]): number => bs.reduce((n, b) => n + (b.type === 'media' && b.attrs?.k === 'image' ? 1 : 0) + pictures(b.content || []), 0)
const count = (bs: J[]) => { const t = docText({ type: 'doc', content: bs }); return (t.match(/[\p{L}\p{N}]+(?:[\p{M}'’\p{L}\p{N}]*)/gu) || []).length }
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

/** The part of a page someone had selected. */
export function readPart(html: string, url: string): { blocks: J[]; words: number; pics: number } {
  const d = parse(html)
  ready(d, url)
  d.querySelectorAll('script, style, noscript, form, nav').forEach((e) => e.remove())
  const blocks = blocksFrom(d.body)
  return { blocks, words: count(blocks), pics: pictures(blocks) }
}
export function readWeb(html: string, url: string): Web {
  const d = parse(html)
  let base = url
  try { base = new URL(d.querySelector('base[href]')?.getAttribute('href') || '', url).href } catch { /* the address of the page itself */ }
  d.querySelectorAll('base').forEach((e) => e.remove())
  const abs = (u?: string | null) => { try { return u ? new URL(u, base).href : '' } catch { return '' } }
  const host = new URL(url).hostname.replace(/^www\./, '')
  const heads = [...d.querySelectorAll('h1')].map((h) => low(h.textContent)).filter(Boolean), site = said(d, 'og:site_name', 'application-name')
  const icons = [...d.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i], link[rel="apple-touch-icon-precomposed" i]')].map((l) => ({ u: abs(l.getAttribute('href')), t: /apple/i.test(l.getAttribute('rel') || ''), n: /svg/.test((l.getAttribute('type') || '') + (l.getAttribute('href') || '')) ? 512 : parseInt(l.getAttribute('sizes') || '0') || 0 })).filter((x) => /^https?:/.test(x.u))
  const big = icons.filter((x) => x.t || x.n >= 96).sort((a, b) => Number(b.t) - Number(a.t) || b.n - a.n)[0]
  const out: Web = {
    title: said(d, 'og:title', 'twitter:title') || (d.title || '').replace(/\s+/g, ' ').trim(), site: site || host, desc: said(d, 'og:description', 'twitter:description', 'description').slice(0, 500), by: '',
    at: /^\d{4}-\d\d-\d\d/.exec(said(d, 'article:published_time', 'datePublished', 'date') || d.querySelector('time[datetime]')?.getAttribute('datetime') || '')?.[0] || '',
    img: abs(said(d, 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')), fav: icons.find((x) => !x.t)?.u || abs('/favicon.ico'), icon: big?.u || '', blocks: [], words: 0, pics: 0,
  }
  ready(d, base)
  let a: ReturnType<Readability<Element>['parse']> = null
  try { a = new Readability<Element>(d, { keepClasses: true, charThreshold: 250, allowedVideoRegex: VIDEOS, serializer: (n) => n as Element }).parse() } catch { /* a page it cannot make sense of is kept as a link */ }
  const name = (t: string) => bare(t.replace(/\s+/g, ' ').trim(), heads, site, host)
  out.title = name(out.title)
  if (!a?.content) return out
  out.title = name(a.title || '') || out.title
  const by = (a.byline || '').replace(/\s+/g, ' ').replace(/^(by|written by|بقلم|كتب|كتبت)\s*:?\s+/i, '').trim()
  if (by && by.length < 70 && !/^https?:|@/.test(by)) out.by = by
  out.at ||= /^\d{4}-\d\d-\d\d/.exec(a.publishedTime || '')?.[0] || ''
  // The title and the name of the writer are kept beside the text, so the text does not say them again.
  const again = (t: string) => { const x = low(t); return x === low(out.title) || (!!out.by && x.endsWith(low(out.by)) && x.length < low(out.by).length + 14) }
  out.blocks = blocksFrom(a.content).filter((b, i) => !(i < 3 && b.type === 'blk' && again(docText(b))))
  out.words = count(out.blocks); out.pics = pictures(out.blocks)
  return out
}
