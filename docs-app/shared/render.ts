// Pages as plain Markdown and as clean HTML: for copying into other programs, exporting, and search engines.
import type { Icon } from './types.ts'
import { LISTY, safeLink, type J } from './schema.ts'

export interface RenderO {
  /** Where a page or database lives in the output, and what it is called. */
  page?: (id: string) => { title: string; href?: string; icon?: Icon; sub?: string } | null
  file?: (src: string) => string
  db?: (id: string, block: J) => string | null
  sync?: (id: string) => J | null
  date?: (d: any) => string
  user?: (id: string, text: string) => string
  heads?: J[]
}
export const HEX: Record<string, string> = { gray: '#7b746c', brown: '#93603f', orange: '#c4611c', yellow: '#a97a08', green: '#2f7f56', blue: '#2f6bc4', purple: '#7a4ebf', pink: '#b5407c', red: '#c2413a' }
export const HEXB: Record<string, string> = { gray: '#f1efec', brown: '#f5ece5', orange: '#fcecdf', yellow: '#fbf2d8', green: '#e6f3ec', blue: '#e5eefb', purple: '#f0eafa', pink: '#fbe9f2', red: '#fce9e7' }
export const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const colorCss = (c?: string | null) => (!c ? '' : c.endsWith('_background') ? `background:${HEXB[c.slice(0, -11)] || ''}` : `color:${HEX[c] || ''}`)
const lineOf = (b: J) => b.content?.find((x) => x.type === 'line')?.content || []
const kidsOf = (b: J): J[] => (b.content || []).filter((x) => x.type === 'kids').flatMap((x) => x.content || [])
/** A callout keeps its icon as an emoji, an address, or one of the drawn ones; "none" means the person took it off. */
export const calloutIcon = (i: any): Icon => (!i || i === 'none' ? null : typeof i !== 'string' ? i : /^(\/|https?:|data:)/.test(i) ? { t: 'img', v: i } : { t: 'emoji', v: i })
const iconText = (i: any) => { const c = calloutIcon(i); return c?.t === 'emoji' ? c.v : '' }
export const plain = (xs: J[], o: RenderO = {}): string => xs.map((x) => (x.type === 'text' ? x.text : x.type === 'br' ? '\n' : x.type === 'mention' ? mention(x, o).text : x.type === 'imath' ? x.attrs?.tex : x.type === 'emoji' ? `:${x.attrs?.name}:` : '')).join('')
function mention(x: J, o: RenderO): { text: string; href?: string } {
  const a = x.attrs || {}
  if (a.k === 'user') return { text: '@' + (o.user?.(a.id, a.text) ?? a.text ?? '') }
  if (a.k === 'date') return { text: o.date?.(a.d) || a.text || a.d?.s || '' }
  if (a.k === 'page' || a.k === 'db') { const p = o.page?.(a.id); return { text: p?.title || a.text || '', href: p?.href } }
  return { text: a.text || '', href: a.k === 'url' ? a.id : undefined }
}

/* ---------- HTML ---------- */
export function inlineHtml(xs: J[], o: RenderO = {}): string {
  return xs.map((x) => {
    let s = ''
    if (x.type === 'text') s = esc(x.text)
    else if (x.type === 'br') return '<br>'
    else if (x.type === 'imath') s = `<span class="tex">$${esc(x.attrs?.tex)}$</span>`
    else if (x.type === 'emoji') s = `<img class="cemoji" src="${esc(o.file?.(x.attrs?.src) ?? x.attrs?.src)}" alt="${esc(x.attrs?.name)}" style="height:1.2em">`
    else if (x.type === 'mention') { const m = mention(x, o); s = m.href ? `<a href="${esc(m.href)}">${esc(m.text)}</a>` : `<span class="ment">${esc(m.text)}</span>` } else return ''
    for (const m of x.marks || []) {
      const a = m.attrs || {}
      s = m.type === 'b' ? `<strong>${s}</strong>` : m.type === 'i' ? `<em>${s}</em>` : m.type === 'u' ? `<u>${s}</u>` : m.type === 's' ? `<s>${s}</s>` : m.type === 'code' ? `<code>${s}</code>` : m.type === 'link' ? `<a href="${esc(safeLink(a.href))}">${s}</a>` : m.type === 'fg' ? `<span style="color:${HEX[a.c] || 'inherit'}">${s}</span>` : m.type === 'bg' ? `<span style="background:${HEXB[a.c] || 'none'}">${s}</span>` : m.type === 'del' ? '' : s
    }
    return s
  }).join('')
}
const fig = (inner: string, cap?: string, cls = '') => `<figure${cls ? ` class="${cls}"` : ''}>${inner}${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`
export function toHtml(bs: J[], o: RenderO = {}): string {
  let out = ''
  o.heads ||= headsOf(bs)
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i], a = b.attrs || {}
    const st = colorCss(a.c), sty = st ? ` style="${st}"` : ''
    if (b.type === 'blk') {
      const t = a.t as string
      const text = inlineHtml(lineOf(b), o)
      const ks = kidsOf(b)
      const under = ks.length ? toHtml(ks, o) : ''
      if (LISTY.has(t) && t !== 'toggle') {
        // A run of the same kind of item becomes one list.
        const tag = t === 'number' ? 'ol' : 'ul'
        let items = ''
        const st0 = t === 'number' && a.st > 1 ? ` start="${+a.st}"` : ''
        for (; i < bs.length && bs[i].type === 'blk' && bs[i].attrs!.t === t && !(items && t === 'number' && bs[i].attrs!.st != null); i++) { const x = bs[i], xs = colorCss(x.attrs!.c), kk = kidsOf(x); items += `<li dir="auto"${xs ? ` style="${xs}"` : ''}>${t === 'todo' ? `<input type="checkbox" disabled${x.attrs!.chk ? ' checked' : ''}> ` : ''}${inlineHtml(lineOf(x), o)}${kk.length ? toHtml(kk, o) : ''}</li>` }
        i--
        out += `<${tag}${st0}${t === 'todo' ? ' class="todo" style="list-style:none"' : ''}>${items}</${tag}>`
      } else if (t === 'toggle' || a.tog) out += `<details${sty}><summary dir="auto">${/^h\d$/.test(t) ? `<${t} style="display:inline">${text}</${t}>` : text}</summary>${under}</details>`
      else if (/^h[1-4]$/.test(t)) out += `<${t} id="${esc(a.id)}" dir="auto"${sty}>${text}</${t}>${under}`
      else if (t === 'quote') out += `<blockquote dir="auto"${sty}>${text}${under}</blockquote>`
      else if (t === 'callout') out += `<aside class="callout" dir="auto" style="${colorCss(a.c || 'gray_background')};padding:12px 16px;border-radius:10px">${iconText(a.icon) ? `<span class="ci">${iconText(a.icon)}</span> ` : ''}${text}${under}</aside>`
      else out += `<p dir="auto"${sty}>${text || '&nbsp;'}</p>${under ? `<div class="in" style="margin-inline-start:24px">${under}</div>` : ''}`
      continue
    }
    switch (b.type) {
      case 'pre': out += fig(`<pre><code class="language-${esc(a.lang)}">${esc((b.content || []).map((x) => x.text || '').join(''))}</code></pre>`, a.cap); break
      case 'divider': out += '<hr>'; break
      case 'math': out += `<p class="tex">$$${esc(a.tex)}$$</p>`; break
      case 'media': { const src = esc(o.file?.(a.src) ?? a.src); if (!a.src) break; out += fig(a.k === 'image' ? `<img src="${src}" alt="${esc(a.alt || a.cap || a.name)}"${a.w ? ` style="width:${+a.w}px;max-width:100%"` : ''}>` : a.k === 'video' ? `<video controls src="${src}"></video>` : a.k === 'audio' ? `<audio controls src="${src}"></audio>` : `<a href="${src}">${esc(a.name || 'file')}</a>`, a.cap, a.k); break }
      case 'bookmark': if (a.url) out += fig(`<a href="${esc(safeLink(a.url))}"><b>${esc(a.title || a.url)}</b>${a.desc ? `<br><small>${esc(a.desc)}</small>` : ''}</a>`, a.cap, 'bookmark'); break
      case 'embed': if (a.url) out += fig(`<a href="${esc(safeLink(a.url))}">${esc(a.url)}</a>`, a.cap, 'embed'); break
      case 'toc': { const min = Math.min(4, ...o.heads.map((h) => +h.attrs!.t[1])); out += `<nav class="toc">${o.heads.map((h) => `<a href="#${esc(h.attrs!.id)}" style="display:block;margin-inline-start:${(+h.attrs!.t[1] - min) * 20}px">${esc(plain(lineOf(h), o))}</a>`).join('')}</nav>`; break }
      case 'page': { const p = a.pid ? o.page?.(a.pid) : null; if (p) out += `<p class="pagelink">${iconText(p.icon) ? iconText(p.icon) + ' ' : ''}${p.href ? `<a href="${esc(p.href)}">${esc(p.title)}</a>` : esc(p.title)}</p>`; break }
      case 'db': { const h = o.db?.(a.db, b); if (h) out += h; else { const p = a.db ? o.page?.(a.db) : null; if (p) out += `<p class="pagelink">${p.href ? `<a href="${esc(p.href)}">${esc(p.title)}</a>` : esc(p.title)}</p>` } break }
      case 'synced': { const d = a.sid ? o.sync?.(a.sid) : null; if (d) out += toHtml(d.content || [], o); break }
      case 'cols': { const sum = (b.content || []).reduce((n, c) => n + (+c.attrs?.w || 1), 0); out += `<div class="cols" style="display:flex;gap:24px">${(b.content || []).map((c) => `<div style="flex:${((+c.attrs?.w || 1) / sum).toFixed(4)};min-width:0">${toHtml(c.content || [], o)}</div>`).join('')}</div>`; break }
      case 'tabs': out += (b.content || []).map((t) => `<section><h4 dir="auto">${esc(t.attrs?.label)}</h4>${toHtml(t.content || [], o)}</section>`).join(''); break
      case 'table': out += `<table>${(b.content || []).map((r, y) => `<tr>${(r.content || []).map((c, x) => { const h = (a.head && !y) || (a.hcol && !x), ca = c.attrs || {}; return `<${h ? 'th' : 'td'} dir="auto"${ca.colspan > 1 ? ` colspan="${ca.colspan}"` : ''}${ca.rowspan > 1 ? ` rowspan="${ca.rowspan}"` : ''}${ca.bg ? ` style="background:${HEXB[ca.bg] || ''}"` : ''}>${(c.content || []).map((l) => inlineHtml(l.content || [], o)).join('<br>')}</${h ? 'th' : 'td'}>` }).join('')}</tr>`).join('')}</table>`; break
      case 'button': out += `<p><span class="btnb">${esc(a.label)}</span></p>`; break
    }
  }
  return out
}
export function headsOf(bs: J[]): J[] { const out: J[] = []; const w = (l: J[]) => l.forEach((b) => { if (b.type === 'blk' && /^h[1-4]$/.test(b.attrs!.t) && plain(lineOf(b)).trim()) out.push(b); if (b.content) w(b.content.flatMap((c) => (['kids', 'col', 'tab'].includes(c.type) ? c.content || [] : []))) }); w(bs); return out }

/* ---------- Markdown ---------- */
const mdEsc = (s: string) => s.replace(/([\\`*_[\]])/g, '\\$1').replace(/^(\s*)([#>+-]|\d+\.)(\s)/, '$1\\$2$3')
export function inlineMd(xs: J[], o: RenderO = {}): string {
  return xs.map((x) => {
    if (x.type === 'br') return '  \n'
    if (x.type === 'imath') return `$${x.attrs?.tex}$`
    if (x.type === 'emoji') return `:${x.attrs?.name}:`
    if (x.type === 'mention') { const m = mention(x, o); return m.href ? `[${mdEsc(m.text)}](${m.href})` : m.text }
    if (x.type !== 'text') return ''
    const ms = x.marks || []
    if (ms.some((m) => m.type === 'del')) return ''
    let s = x.text || ''
    if (ms.some((m) => m.type === 'code')) s = '`' + s + '`'; else {
      // Spaces stay outside the marks, otherwise Markdown does not read them.
      const [, a, t, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!
      s = mdEsc(t)
      if (s) { if (ms.some((m) => m.type === 'i')) s = `*${s}*`; if (ms.some((m) => m.type === 'b')) s = `**${s}**`; if (ms.some((m) => m.type === 's')) s = `~~${s}~~`; if (ms.some((m) => m.type === 'u')) s = `<u>${s}</u>` }
      s = a + s + z
    }
    const l = ms.find((m) => m.type === 'link')
    return l ? `[${s}](${l.attrs?.href})` : s
  }).join('')
}
export function toMd(bs: J[], o: RenderO = {}, pad = ''): string {
  const out: string[] = []
  let n = 0
  let was = ''
  const ind = (s: string, by: string) => s.split('\n').map((l) => (l ? by + l : l)).join('\n')
  o.heads ||= headsOf(bs)
  for (const b of bs) {
    const a = b.attrs || {}
    let s = '', list = false
    if (b.type === 'blk') {
      const t = a.t as string
      const text = inlineMd(lineOf(b), o)
      const ks = kidsOf(b)
      list = LISTY.has(t)
      n = t === 'number' ? (a.st != null ? +a.st : was === 'number' ? n + 1 : 1) : 0
      const mark = t === 'bullet' || t === 'toggle' ? '- ' : t === 'number' ? `${n}. ` : t === 'todo' ? `- [${a.chk ? 'x' : ' '}] ` : ''
      if (list) s = mark + text.replace(/\n/g, '\n' + ' '.repeat(mark.length > 3 ? 4 : mark.length))
      else if (/^h[1-4]$/.test(t)) s = '#'.repeat(+t[1]) + ' ' + text
      else if (t === 'quote') s = ind(text || ' ', '> ')
      else if (t === 'callout') s = ind((iconText(a.icon) ? iconText(a.icon) + ' ' : '') + text, '> ')
      else s = text
      if (ks.length) { const k = toMd(ks, o); s += list ? '\n' + ind(k, '    ') : t === 'quote' || t === 'callout' ? '\n>\n' + ind(k, '> ') : '\n\n' + (t === 'p' ? ind(k, '    ') : k) }
      was = t
    } else {
      was = b.type
      switch (b.type) {
        case 'pre': s = '```' + (a.lang === 'plain' ? '' : a.lang) + '\n' + (b.content || []).map((x) => x.text || '').join('') + '\n```'; break
        case 'divider': s = '---'; break
        case 'math': s = `$$\n${a.tex}\n$$`; break
        case 'media': if (a.src) { const u = o.file?.(a.src) ?? a.src; s = a.k === 'image' ? `![${a.cap || a.alt || a.name || ''}](${u})` : `[${a.name || a.k}](${u})` } break
        case 'bookmark': s = a.url ? `[${a.title || a.url}](${a.url})` : ''; break
        case 'embed': s = a.url ? `[${a.cap || a.url}](${a.url})` : ''; break
        case 'toc': s = o.heads.map((h) => '  '.repeat(+h.attrs!.t[1] - 1) + '- ' + plain(lineOf(h), o)).join('\n'); break
        case 'page': { const p = a.pid ? o.page?.(a.pid) : null; s = p ? (p.href ? `[${p.title}](${p.href})` : p.title) : ''; break }
        case 'db': { const h = o.db?.(a.db, b); const p = h == null && a.db ? o.page?.(a.db) : null; s = h ?? (p ? (p.href ? `[${p.title}](${p.href})` : p.title) : ''); break }
        case 'synced': { const d = a.sid ? o.sync?.(a.sid) : null; s = d ? toMd(d.content || [], o) : ''; break }
        case 'cols': s = (b.content || []).map((c) => toMd(c.content || [], o)).join('\n\n'); break
        case 'tabs': s = (b.content || []).map((t) => `#### ${t.attrs?.label || ''}\n\n${toMd(t.content || [], o)}`).join('\n\n'); break
        case 'table': { const rows = (b.content || []).map((r) => (r.content || []).map((c) => (c.content || []).map((l) => inlineMd(l.content || [], o)).join('<br>').replace(/\|/g, '\\|').replace(/\s*\n/g, '<br>'))); const w = Math.max(...rows.map((r) => r.length)); s = rows.map((r, i) => '| ' + Array.from({ length: w }, (_, k) => r[k] || ' ').join(' | ') + ' |' + (i ? '' : '\n|' + ' --- |'.repeat(w))).join('\n'); break }
        case 'button': s = ''; break
      }
    }
    if (!s && b.type !== 'blk') continue
    // List items sit together; everything else gets a blank line between.
    const prev = out.length ? out[out.length - 1] : null
    if (prev != null) out.push(list && lastList ? '\n' : '\n\n')
    out.push(s)
    lastList = list
  }
  lastList = false
  return ind(out.join(''), pad)
}
let lastList = false
