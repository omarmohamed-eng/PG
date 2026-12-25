// Pages as finished HTML documents: for the HTML export, and for the PDF that the browser prints.
// The class names follow Notion's own export, so whatever reads those files reads ours, our importer included.
import katex from 'katex'
import hljs from 'highlight.js/lib/common'
import type { AggFn, Cover, DateVal, FileVal, Icon, PlaceVal, Prop, Row } from '../../shared/types.ts'
import { cellText, computedText, optOf, rawValue, type Env } from '../../shared/engine.ts'
import { fmtDate, wallTime, toWall } from '../../shared/dates.ts'
import { ICON_SVG, KIND_SVG } from '../../shared/iconsvg.ts'
import { GRADS } from '../../shared/covers.ts'
import { calloutIcon, esc, headsOf, HEX, HEXB, plain } from '../../shared/render.ts'
import { dirOf, docText, safeLink, type J } from '../../shared/schema.ts'

/** A page id as the 32 digits that programs reading Notion exports look for. */
export const hex32 = (id: string) => (/^[0-9a-f]{32}$/.test(id) ? id : Buffer.from(id).toString('hex').padEnd(32, '0').slice(0, 32))
export const uuid = (id: string) => hex32(id).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

export interface PageO {
  lang: 'ar' | 'en'
  env: Env
  /** Where a page lives in the output, and whether that is a place of its own. No address means it is not in there and cannot be opened. */
  page: (id: string) => { title: string; icon?: Icon; href?: string; db?: boolean; own?: boolean } | null
  /** Where a file of the app lives in the output. */
  file: (src: string) => string
  sync?: (id: string) => J | null
  user: (id: string, text: string) => string
  /** The database block at this place, drawn. */
  table?: (id: string, block: J) => string
  heads?: J[]
}
const FG: Record<string, string> = { gray: '#8f8880', brown: '#9a6b4c', orange: '#d9772b', yellow: '#cf9a1c', green: '#3f9d6d', blue: '#4a83dd', purple: '#8f63cf', pink: '#cf5a93', red: '#d8534a' }
const svg = (inner: string, c = 'currentColor', cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
/** An icon, with what it is written beside it so our importer can bring back the same one. */
export function iconHtml(i: Icon | undefined, o: Pick<PageO, 'file'>, kind: 'page' | 'db' | '' = '', cls = 'icon'): string {
  if (i?.t === 'emoji') return `<span class="${cls}">${esc(i.v)}</span>`
  if (i?.t === 'img') return `<span class="${cls}"><img class="${cls}" src="${esc(o.file(i.v))}" alt=""></span>`
  if (i?.t === 'icon' && ICON_SVG[i.v]) return `<span class="${cls}" data-icon="${esc(i.v + (i.c ? ':' + i.c : ''))}">${svg(ICON_SVG[i.v], FG[i.c || ''] || '#7d756d')}</span>`
  return kind ? `<span class="${cls} faint">${svg(KIND_SVG[kind === 'db' ? '_db' : '_page'])}</span>` : ''
}
const TYPE_CLASS: Record<string, string> = { title: 'Title', text: 'Text', number: 'Number', multi: 'MultipleSelect', select: 'Select', status: 'Status', date: 'Date', person: 'Person', files: 'File', checkbox: 'Checkbox', url: 'Url', email: 'Email', phone: 'PhoneNumber', formula: 'Formula', relation: 'Relation', rollup: 'Rollup', created_time: 'CreatedAt', created_by: 'CreatedBy', edited_time: 'LastEditedTime', edited_by: 'LastEditedBy', uid: 'UniqueId', button: 'Button', place: 'Place', verification: 'Verification' }
export const propHead = (p: Prop) => `<span class="icon property-icon">${svg(KIND_SVG[p.type] || KIND_SVG.text, 'currentColor', 'types' + (TYPE_CLASS[p.type] || 'Text'))}</span>${esc(p.name)}`
export const tex = (t: string, block = false) => { try { return katex.renderToString(t, { displayMode: block, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false }) } catch { return `<code>${esc(t)}</code>` } }
export const code = (t: string, lang: string) => { try { return hljs.getLanguage(lang) ? hljs.highlight(t, { language: lang, ignoreIllegals: true }).value : esc(t) } catch { return esc(t) } }
const when = (d: DateVal, text: string) => `<time datetime="${esc(d.s)}"${d.e ? ` data-end="${esc(d.e)}"` : ''}>${esc(text)}</time>`

/* ---------- text ---------- */
const lineOf = (b: J) => b.content?.find((x) => x.type === 'line')?.content || []
const kidsOf = (b: J): J[] => (b.content || []).filter((x) => x.type === 'kids').flatMap((x) => x.content || [])
export function inline(xs: J[], o: PageO): string {
  return xs.map((x) => {
    const a = x.attrs || {}
    let s = ''
    switch (x.type) {
      case 'br': return '<br>'
      case 'text': s = esc(x.text); break
      case 'imath': s = tex(a.tex || ''); break
      case 'emoji': s = `<img class="cemoji" src="${esc(o.file(a.src))}" alt="${esc(a.name)}">`; break
      case 'mention':
        if (a.k === 'user') s = `<span class="user">@${esc(o.user(a.id, a.text))}</span>`
        else if (a.k === 'date') s = a.d?.s ? when(a.d, '@' + (fmtDate(a.d, o.env.now, o.lang) || a.text)) : esc(a.text)
        else if (a.k === 'page' || a.k === 'db') { const p = o.page(a.id); s = p?.href ? `<a class="pg-l" href="${esc(p.href)}">${iconHtml(p.icon, o, p.db ? 'db' : 'page')}${esc(p.title)}</a>` : esc(p?.title || a.text) } else s = a.k === 'url' ? `<a href="${esc(safeLink(a.id))}">${esc(a.text || a.id)}</a>` : esc(a.text)
        break
      default: return ''
    }
    for (const m of x.marks || []) {
      const c = m.attrs?.c
      switch (m.type) {
        case 'b': s = `<strong>${s}</strong>`; break
        case 'i': s = `<em>${s}</em>`; break
        case 'u': s = `<u>${s}</u>`; break
        case 's': s = `<del>${s}</del>`; break
        case 'code': s = `<code>${s}</code>`; break
        case 'link': s = `<a href="${esc(safeLink(m.attrs?.href))}">${s}</a>`; break
        case 'fg': s = `<mark class="highlight-${esc(c)}">${s}</mark>`; break
        case 'bg': s = `<mark class="highlight-${esc(c)}_background">${s}</mark>`; break
        case 'del': return ''
      }
    }
    return s
  }).join('')
}

/* ---------- blocks ---------- */
const bc = (c?: string | null, more = '') => { const l = [more, c ? 'block-color-' + c : ''].filter(Boolean).join(' '); return l ? ` class="${esc(l)}"` : '' }
const cap = (c?: string) => (c ? `<figcaption dir="auto">${esc(c)}</figcaption>` : '')
const LIST: Record<string, string> = { bullet: 'bulleted_list', number: 'numbered_list', todo: 'to-do-list' }
export const isImg = (f: { name?: string; mime?: string; url?: string; src?: string }) => /^image\//.test(f.mime || '') || /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test((f.name || f.url || f.src || '').split(/[?#]/)[0])
const mb = (n: number, lang: string) => (n > 1e6 ? `${(n / 1048576).toFixed(1)} ${lang === 'ar' ? 'ميجا' : 'MB'}` : n > 0 ? `${Math.max(1, Math.round(n / 1024))} ${lang === 'ar' ? 'كيلو' : 'KB'}` : '')

export function blocks(bs: J[], o: PageO): string {
  let out = ''
  o.heads ||= headsOf(bs)
  const under = (b: J) => { const k = kidsOf(b); return k.length ? `<div class="indented">${blocks(k, o)}</div>` : '' }
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i], a = b.attrs || {}
    if (b.type === 'blk') {
      const t = a.t as string, al = a.al ? ` style="text-align:${esc(a.al)}"` : ''
      if (LIST[t]) {
        // A run of items of one kind is one list. A number that starts again starts another.
        let items = ''
        const from = i
        for (; i < bs.length && bs[i].type === 'blk' && bs[i].attrs!.t === t && (i === from || bs[i].attrs!.st == null); i++) {
          const x = bs[i], k = kidsOf(x), text = inline(lineOf(x), o)
          items += `<li dir="auto"${bc(x.attrs!.c)}>${t === 'todo' ? `<div class="checkbox checkbox-${x.attrs!.chk ? 'on' : 'off'}">${x.attrs!.chk ? svg(KIND_SVG._check, '#fff') : ''}</div><span class="to-do${x.attrs!.chk ? ' done' : ''}">${text}</span>` : text}${k.length ? blocks(k, o) : ''}</li>`
        }
        i--
        const tag = t === 'number' ? 'ol' : 'ul'
        out += `<${tag} class="${LIST[t]}"${t === 'number' && a.st != null && +a.st !== 1 ? ` start="${+a.st}"` : ''}>${items}</${tag}>`
        continue
      }
      const text = inline(lineOf(b), o)
      if (t === 'toggle' || a.tog) out += `<details open${bc(a.c)}><summary dir="auto">${/^h\d$/.test(t) ? `<${t} id="${esc(a.id)}">${text}</${t}>` : text}</summary>${under(b)}</details>`
      else if (/^h[1-4]$/.test(t)) out += `<${t} id="${esc(a.id)}" dir="auto"${bc(a.c)}${al}>${text}</${t}>${under(b)}`
      else if (t === 'quote') out += `<blockquote dir="auto"${bc(a.c)}>${text}${kidsOf(b).length ? blocks(kidsOf(b), o) : ''}</blockquote>`
      else if (t === 'callout') { const ic = calloutIcon(a.icon), k = kidsOf(b), way = dirOf(plain(lineOf(b)) || docText({ type: 'doc', content: k.slice(0, 1) })); out += `<figure${way ? ` dir="${way}"` : ''}${bc(a.c || 'gray_background', 'callout')}>${ic ? `<div class="ci">${iconHtml(ic, o)}</div>` : ''}<div class="ct">${text || !k.length ? `<p dir="auto">${text}</p>` : ''}${k.length ? blocks(k, o) : ''}</div></figure>` }
      else out += `<p dir="auto"${bc(a.c)}${al}>${text}</p>${under(b)}`
      continue
    }
    switch (b.type) {
      case 'pre': { const src = (b.content || []).map((x) => x.text || '').join(''); out += `<figure class="cb"><pre class="code"><code class="language-${esc(a.lang || 'plain')}">${code(src, a.lang)}</code></pre>${cap(a.cap)}</figure>`; break }
      case 'divider': out += '<hr>'; break
      case 'math': if (a.tex) out += `<figure class="equation"><div class="equation-container">${tex(a.tex, true)}</div></figure>`; break
      case 'media': {
        if (!a.src) break
        const src = esc(o.file(a.src)), side = a.al ? ` style="text-align:${esc(a.al)}"` : ''
        if (a.k === 'image') out += `<figure class="image"${side}><img src="${src}" alt="${esc(a.alt || a.cap || '')}"${a.w ? ` style="width:${+a.w}px"` : ''}>${cap(a.cap)}</figure>`
        else if (a.k === 'video' || a.k === 'audio') out += `<figure class="${a.k}"><${a.k} controls preload="metadata" src="${src}"></${a.k}>${cap(a.cap)}</figure>`
        else out += `<figure class="file"><div class="source"><a href="${src}">${svg(KIND_SVG._file)}<span dir="auto">${esc(a.name || (o.lang === 'ar' ? 'ملف' : 'File'))}</span><small>${mb(+a.size || 0, o.lang)}</small></a></div>${cap(a.cap)}</figure>`
        break
      }
      case 'bookmark': if (a.url) out += `<figure><a class="bookmark" href="${esc(safeLink(a.url))}"><div class="bookmark-info"><div class="bookmark-title" dir="auto">${esc(a.title || a.url)}</div>${a.desc ? `<div class="bookmark-description" dir="auto">${esc(a.desc)}</div>` : ''}<div class="bookmark-href">${a.fav ? `<img class="bookmark-icon" src="${esc(o.file(a.fav))}" alt="">` : ''}<bdi>${esc(a.url)}</bdi></div></div>${a.img ? `<img class="bookmark-image" src="${esc(o.file(a.img))}" alt="">` : ''}</a>${cap(a.cap)}</figure>`; break
      case 'embed': if (a.url) out += `<figure class="embed"><div class="source"><a href="${esc(safeLink(a.url))}">${svg(KIND_SVG.url)}<bdi>${esc(a.url)}</bdi></a></div>${cap(a.cap)}</figure>`; break
      case 'toc': { const min = Math.min(4, ...o.heads.map((h) => +h.attrs!.t[1])); if (o.heads.length) out += `<nav class="table_of_contents">${o.heads.map((h) => `<div class="toc-${+h.attrs!.t[1] - min}"><a href="#${esc(h.attrs!.id)}" dir="auto">${esc(plain(lineOf(h)))}</a></div>`).join('')}</nav>`; break }
      case 'crumbs': out += '<nav class="breadcrumbs"></nav>'; break
      case 'page': { const p = a.pid ? o.page(a.pid) : null; if (p) out += pageLink(p, o); break }
      case 'db': { const p = a.db ? o.page(a.db) : null; if (p) out += o.table?.(a.db, b) || pageLink(p, o); break }
      case 'synced': { const d = a.sid ? o.sync?.(a.sid) : null; if (d) out += `<div class="synced">${blocks(d.content || [], o)}</div>`; break }
      case 'cols': { const l = b.content || [], sum = l.reduce((n, c) => n + (+c.attrs?.w || 1), 0); out += `<div class="column-list">${l.map((c) => `<div class="column" style="width:${(((+c.attrs?.w || 1) / sum) * 100).toFixed(3)}%">${blocks(c.content || [], o)}</div>`).join('')}</div>`; break }
      case 'tabs': out += `<div class="tabs">${(b.content || []).map((t) => `<section class="tab" data-label="${esc(t.attrs?.label)}"><h4 class="tab-title" dir="auto">${esc(t.attrs?.label)}</h4>${blocks(t.content || [], o)}</section>`).join('')}</div>`; break
      case 'table': {
        const rows = (b.content || []).map((r, y) => `<tr>${(r.content || []).map((c, x) => {
          const h = (a.head && !y) || (a.hcol && !x), ca = c.attrs || {}, ls = (c.content || []).map((l) => inline(l.content || [], o))
          return `<${h ? 'th' : 'td'} dir="auto"${ca.colspan > 1 ? ` colspan="${+ca.colspan}"` : ''}${ca.rowspan > 1 ? ` rowspan="${+ca.rowspan}"` : ''}${bc(ca.bg ? ca.bg + '_background' : '')}${ca.al ? ` style="text-align:${esc(ca.al)}"` : ''}>${ls.length > 1 ? ls.map((l) => `<p dir="auto">${l}</p>`).join('') : ls[0] || ''}</${h ? 'th' : 'td'}>`
        }).join('')}</tr>`)
        out += `<div class="tw"><table class="simple-table${a.fit ? ' fit' : ''}">${a.head ? `<thead class="simple-table-header">${rows.shift() || ''}</thead>` : ''}<tbody>${rows.join('')}</tbody></table></div>`
        break
      }
      case 'button': if (a.label) out += `<p><span class="btnb">${esc(a.label)}</span></p>`; break
    }
  }
  return out
}
const pageLink = (p: { title: string; icon?: Icon; href?: string; db?: boolean }, o: PageO) => `<figure class="block-page link-to-page">${p.href ? `<a href="${esc(p.href)}">` : '<span>'}${iconHtml(p.icon, o, p.db ? 'db' : 'page')}<span dir="auto">${esc(p.title)}</span>${p.href ? '</a>' : '</span>'}</figure>`

/* ---------- databases ---------- */
/** What is in one cell, looking the way it looks in the app. */
export function cell(p: Prop, r: Row, env: Env, o: PageO, big = false): string {
  const v = rawValue(p, r), t = () => cellText(p, r, env)
  if (v == null || v === '') return ''
  switch (p.type) {
    case 'select': { const x = optOf(p, v); return x ? `<span class="selected-value select-value-color-${x.color || 'default'}">${esc(x.name)}</span>` : '' }
    case 'status': { const x = optOf(p, v); return x ? `<span class="status-value select-value-color-${x.color || 'default'}"><span class="status-dot status-dot-color-${x.color || 'default'}"></span>${esc(x.name)}</span>` : '' }
    case 'multi': return (v as string[]).map((id) => optOf(p, id)).filter(Boolean).map((x) => `<span class="selected-value select-value-color-${x!.color || 'default'}">${esc(x!.name)}</span>`).join('')
    case 'checkbox': return box(!!v)
    case 'verification': return v ? `<span class="verified">${svg(KIND_SVG.verification, '#3f9d6d')} ${o.lang === 'ar' ? 'موثقة' : 'Verified'}</span>` : ''
    case 'date': return when(v as DateVal, t())
    case 'created_time': case 'edited_time': return when({ s: wallTime(toWall(v.ts, env.tz)) }, t())
    case 'person': case 'created_by': case 'edited_by': return (v as string[]).map((id) => env.user(id)?.name).filter(Boolean).map((n) => `<span class="user">${esc(n)}</span>`).join('')
    case 'files': return (v as FileVal[]).map((f) => (big && isImg(f) ? `<a class="thumb" href="${esc(o.file(f.url))}"><img src="${esc(o.file(f.url))}" alt="${esc(f.name)}"></a>` : `<a class="fv" href="${esc(o.file(f.url))}">${svg(KIND_SVG._file)}<span>${esc(f.name)}</span></a>`)).join('')
    case 'url': return `<a class="url-value" href="${esc(safeLink(String(v)))}"><bdi>${esc(String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</bdi></a>`
    case 'email': return `<a href="mailto:${esc(v)}"><bdi>${esc(v)}</bdi></a>`
    case 'phone': return `<a href="tel:${esc(String(v).replace(/[^\d+]/g, ''))}"><bdi>${esc(v)}</bdi></a>`
    case 'relation': return (v as string[]).map((id) => o.page(id)).filter(Boolean).map((x) => (x!.href ? `<a class="rel" href="${esc(x!.href)}">${iconHtml(x!.icon, o, 'page')}${esc(x!.title)}</a>` : `<span class="rel">${esc(x!.title)}</span>`)).join('')
    case 'place': { const w = v as PlaceVal; return Number.isFinite(w.lat) ? `<a href="https://www.openstreetmap.org/?mlat=${w.lat}&amp;mlon=${w.lon}#map=16/${w.lat}/${w.lon}">${svg(KIND_SVG.place)} ${esc(w.name || w.addr)}</a>` : esc(w.name || w.addr) }
    case 'number': return meter(p, v, t())
    case 'formula': case 'rollup': {
      if (typeof v === 'boolean') return box(v)
      if (typeof v === 'number') return meter(p, v, t())
      if (v.k === 'date') { const text = computedText(v, env); return text ? `<time>${esc(text)}</time>` : '' }
      const far = p.far?.opts
      if (far && Array.isArray(v)) return v.map((n) => { const x = far.find((q) => q.id === n || q.name === n); return x ? `<span class="selected-value select-value-color-${x.color || 'default'}">${esc(x.name)}</span>` : esc(computedText(n, env)) }).join(' ')
      return esc(computedText(v, env)).replace(/\n/g, '<br>')
    }
    default: return esc(t()).replace(/\n/g, '<br>')
  }
}
const box = (on: boolean) => `<div class="checkbox checkbox-${on ? 'on' : 'off'}">${on ? svg(KIND_SVG._check, '#fff') : ''}</div>`
function meter(p: Prop, v: number, text: string): string {
  const s = p.num?.show || p.rollup?.show
  if (s !== 'bar' && s !== 'ring') return `<bdi class="nv">${esc(text)}</bdi>`
  const max = p.num?.max || p.rollup?.max || (p.num?.fmt === 'percent' || p.rollup?.fn.startsWith('percent') ? 1 : 100)
  return `<span class="meter"><bdi class="nv">${esc(text)}</bdi><span class="mt"><i style="width:${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%;background:${FG[p.num?.color || p.rollup?.color || ''] || '#d9772b'}"></i></span></span>`
}
export interface TableO { id: string; title: string; icon?: Icon; href?: string; props: Prop[]; rows: Row[]; env: Env; groups?: { name: string; color?: string; rows: Row[] }[]; calc?: Record<string, AggFn>; sum?: (p: Prop, rows: Row[]) => string; more?: number; own?: boolean; whole?: boolean }
export function dbTable(t: TableO, o: PageO): string {
  const NUM = new Set(['number', 'uid'])
  const row = (r: Row) => `<tr id="${uuid(r.id)}">${t.props.map((p) => { if (p.type !== 'title') return `<td${NUM.has(p.type) ? ' class="n"' : ''}>${cell(p, r, t.env, o)}</td>`; const x = o.page(r.id), name = esc(r.title) || (o.lang === 'ar' ? 'من غير عنوان' : 'Untitled'), ic = r.icon ? iconHtml(r.icon, o) : ''; return `<td class="cell-title" dir="auto">${ic}${x?.own && x.href ? `<a href="${esc(x.href)}">${name}</a>` : name}</td>` }).join('')}</tr>`
  const total = (rows: Row[], cls = '') => (t.sum && t.calc && Object.values(t.calc).some((f) => f !== 'none') ? `<tr class="tot${cls}">${t.props.map((p) => `<th${NUM.has(p.type) ? ' class="n"' : ''}>${esc(t.sum!(p, rows))}</th>`).join('')}</tr>` : '')
  const body = t.groups ? t.groups.map((g) => `<tr class="grp"><th colspan="${t.props.length}"><span class="selected-value select-value-color-${g.color || 'default'}">${esc(g.name)}</span> <small>${g.rows.length}</small></th></tr>${g.rows.map(row).join('')}${total(g.rows, ' sub')}`).join('') : t.rows.map(row).join('')
  const table = `<table class="collection-content${t.props.length > 7 ? ' many' : ''}" data-db="${hex32(t.id)}"><thead><tr>${t.props.map((p) => `<th${NUM.has(p.type) ? ' class="n"' : ''}>${propHead(p)}</th>`).join('')}</tr></thead><tbody>${body}</tbody>${!t.groups && total(t.rows) ? `<tfoot>${total(t.rows)}</tfoot>` : ''}</table>`
  if (t.whole) return table
  return `<div class="collection-content"${t.own ? ' data-own="1"' : ''}><h4 class="collection-title" dir="auto">${iconHtml(t.icon, o, 'db')}${t.href ? `<a href="${esc(t.href)}">${esc(t.title)}</a>` : esc(t.title)}</h4><div class="tw">${table}</div>${t.more ? `<p class="more">${o.lang === 'ar' ? `وفي ${t.more} كمان` : `and ${t.more} more`}</p>` : ''}</div>`
}

/* ---------- the page around it ---------- */
export interface PageDoc { id: string; title: string; icon?: Icon; cover?: Cover; desc?: string; dir: 'rtl' | 'ltr'; font?: string; small?: boolean; full?: boolean; nums?: boolean; props?: { props: Prop[]; row: Row }; crumbs?: string; anchor?: string; db?: boolean }
export function article(d: PageDoc, body: string, o: PageO): string {
  const c = d.cover, cover = !c ? '' : c.t === 'img' ? `<img class="page-cover-image" src="${esc(o.file(c.v))}" alt="" style="object-position:center ${+(c.y ?? 50)}%">` : `<div class="page-cover-image" data-cover="${esc(c.v)}" style="background:${GRADS[c.v] || GRADS.sand}"></div>`
  const props = d.props ? d.props.props.map((p) => { const v = cell(p, d.props!.row, o.env, o, true); return v || p.type === 'checkbox' ? `<tr class="property-row property-row-${TYPE_CLASS[p.type][0].toLowerCase() + TYPE_CLASS[p.type].slice(1)}"><th>${propHead(p)}</th><td>${v || box(false)}</td></tr>` : '' }).join('') : ''
  const cls = ['page', d.font === 'serif' || d.font === 'mono' ? d.font : 'sans', d.small && 'small', (d.full || d.db) && 'full', d.nums && 'nums'].filter(Boolean).join(' ')
  return `<article id="${uuid(d.id)}" class="${cls}" dir="${d.dir}"><header>${d.anchor ? `<a id="${esc(d.anchor)}"></a>` : ''}${d.crumbs ? `<div class="pcr">${d.crumbs}</div>` : ''}${cover}${d.icon ? `<div class="page-header-icon${cover ? ' over' : ''}">${iconHtml(d.icon, o)}</div>` : ''}<h1 class="page-title" dir="auto">${esc(d.title)}</h1>${d.desc ? `<p class="page-description" dir="auto">${esc(d.desc).replace(/\n/g, '<br>')}</p>` : ''}${props ? `<table class="properties"><tbody>${props}</tbody></table>` : ''}</header><div class="page-body">${body}</div></article>`
}
const cols = (f: (k: string, fg: string, bg: string) => string) => Object.keys(HEX).map((k) => f(k, HEX[k], HEXB[k])).join('')
export const CSS = `:root{--ink:#2b2724;--mut:#7d756d;--line:#e9e4de;--soft:#f8f6f3;--acc:#bf5426}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,"IBM Plex Sans Arabic","Segoe UI",-apple-system,BlinkMacSystemFont,Roboto,"Noto Sans Arabic",Tahoma,Arial,sans-serif}
.serif{font-family:Georgia,"Noto Naskh Arabic","Times New Roman",serif}.mono{font-family:ui-monospace,"Cascadia Mono",Menlo,Consolas,monospace}
.page{max-width:820px;margin:0 auto;padding:40px 36px 90px}.page.full{max-width:1280px}.page.small{font-size:14px}[dir=rtl]{line-height:1.8}
.page-cover-image{display:block;width:100%;height:220px;object-fit:cover;border-radius:14px;margin:0 0 20px}
.page-header-icon{font-size:52px;line-height:1.15;margin:0 0 10px}.page-header-icon.over{margin-top:-52px}.page-header-icon .icon,.page-header-icon img{display:inline-block;width:60px;height:60px;object-fit:contain;border-radius:10px}.page-header-icon svg{width:56px;height:56px}
.page-title{font-size:2.35em;line-height:1.3;font-weight:700;letter-spacing:-.015em;margin:0 0 .35em}[dir=rtl] .page-title{letter-spacing:0;line-height:1.45}
.page-description{color:var(--mut);margin:0 0 1em}.pcr{font-size:13px;color:var(--mut);margin:0 0 10px}.pcr a{color:inherit;text-decoration:none}
h1,h2,h3,h4{line-height:1.35;font-weight:650;margin:1.5em 0 .35em}h1{font-size:1.8em}h2{font-size:1.42em}h3{font-size:1.18em}h4{font-size:1.03em}.page-body>:first-child{margin-top:.2em}
p{margin:.45em 0;min-height:1em}a{color:inherit;text-decoration:underline;text-decoration-color:#cdc5bc;text-underline-offset:3px}a:hover{text-decoration-color:var(--acc)}
ul,ol{margin:.4em 0;padding-inline-start:1.6em}li{margin:.2em 0;padding-inline-start:.2em}li::marker{color:#a59c92}
.to-do-list{list-style:none;padding-inline-start:0}.to-do-list .to-do-list{padding-inline-start:1.7em}.to-do.done{color:var(--mut);text-decoration:line-through;text-decoration-color:#cfc8c0}
.checkbox{display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border:1.6px solid #b9b0a6;border-radius:5px;vertical-align:-3px;margin-inline-end:9px;font-size:12px}.checkbox-on{background:var(--acc);border-color:var(--acc)}td .checkbox{margin:0}
.indented{padding-inline-start:1.6em}details>summary{cursor:pointer}details>summary>h1,details>summary>h2,details>summary>h3,details>summary>h4{display:inline}details>.indented{padding-inline-start:1.3em}
blockquote{margin:.8em 0;padding:.1em 0;padding-inline-start:1em;border-inline-start:3px solid #d8d0c7}
hr{border:0;border-top:1px solid var(--line);margin:1.6em 0}
code{font:.87em/1.5 ui-monospace,"Cascadia Mono",Menlo,Consolas,monospace;background:#f3f0ec;border-radius:5px;padding:.15em .38em;color:#a5431c}
pre.code{direction:ltr;text-align:left;background:#f8f6f3;border:1px solid var(--line);border-radius:12px;padding:16px 18px;overflow:auto;margin:0;white-space:pre-wrap;overflow-wrap:anywhere}pre.code code{background:none;padding:0;color:inherit;font-size:.85em;line-height:1.6}
.hljs-comment,.hljs-quote{color:#968d83;font-style:italic}.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-type{color:#b1477c}.hljs-string,.hljs-regexp,.hljs-addition{color:#2f7f56}.hljs-number,.hljs-symbol,.hljs-bullet{color:#b0590f}.hljs-title,.hljs-section,.hljs-name{color:#2f6bc4}.hljs-attr,.hljs-attribute,.hljs-variable,.hljs-template-variable,.hljs-built_in{color:#7a4ebf}.hljs-deletion{color:#c2413a}
figure{margin:1em 0}figcaption{color:var(--mut);font-size:.86em;margin-top:.45em}figure.image img{max-width:100%;height:auto;border-radius:10px}video{max-width:100%;border-radius:10px}audio{width:100%}
.callout{display:flex;gap:12px;padding:14px 16px;border-radius:12px;background:var(--soft)}.callout .ci{font-size:1.25em;line-height:1.4;flex:none}.callout .ci .icon img,.callout .ci img{width:22px;height:22px;border-radius:5px}.ct{min-width:0;flex:1}.ct>:first-child{margin-top:0}.ct>:last-child{margin-bottom:0}
.source a,.link-to-page a,.link-to-page>span{display:inline-flex;align-items:center;gap:9px;max-width:100%;text-decoration:none;font-weight:500}.source a{border:1px solid var(--line);border-radius:10px;padding:9px 14px;overflow-wrap:anywhere}.source small{color:var(--mut);font-weight:400;white-space:nowrap}.source svg{flex:none;color:var(--mut)}.link-to-page{margin:.3em 0}.link-to-page a>span:last-child{text-decoration:underline;text-decoration-color:#cdc5bc;text-underline-offset:3px}
.icon{display:inline-flex;align-items:center;justify-content:center;vertical-align:-.12em}.icon img{width:1.2em;height:1.2em;object-fit:contain;border-radius:3px}.icon.faint{color:#a59c92}.pg-l .icon,.rel .icon,.cell-title>.icon{margin-inline-end:.35em}.pg-l{font-weight:500}
.bookmark{display:flex;border:1px solid var(--line);border-radius:12px;overflow:hidden;text-decoration:none}.bookmark-info{flex:1;min-width:0;padding:13px 16px}.bookmark-title{font-weight:600}.bookmark-description{color:var(--mut);font-size:.87em;margin:.25em 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.bookmark-href{font-size:.8em;color:var(--mut);display:flex;gap:7px;align-items:center;overflow-wrap:anywhere}.bookmark-icon{width:15px;height:15px}.bookmark-image{width:32%;object-fit:cover;max-height:150px}
.table_of_contents{margin:1em 0}.table_of_contents a{text-decoration:none;color:var(--mut)}.toc-1{padding-inline-start:20px}.toc-2{padding-inline-start:40px}.toc-3{padding-inline-start:60px}.breadcrumbs{display:none}
.column-list{display:flex;gap:30px}.column{min-width:0}.column>:first-child{margin-top:.2em}
.tab{border:1px solid var(--line);border-radius:12px;padding:12px 18px;margin:.8em 0}.tab-title{margin:.1em 0 .5em;color:var(--acc)}
.tw{overflow-x:auto}table{border-collapse:collapse;font-size:.92em}th,td{text-align:start;vertical-align:top}
.simple-table{width:100%;margin:.4em 0}.simple-table.fit{width:auto}.simple-table th,.simple-table td{border:1px solid var(--line);padding:8px 12px}.simple-table th{background:var(--soft);font-weight:600}.simple-table p{margin:.15em 0}
div.collection-content{margin:1.4em 0}.collection-title{display:flex;align-items:center;gap:.45em;font-size:1.12em;margin:0 0 .5em}.collection-title a{text-decoration:none}
table.collection-content{width:100%;margin:0}table.collection-content>thead th{color:var(--mut);font-weight:500;font-size:.92em;border-bottom:1px solid #d9d2ca;padding:7px 10px;white-space:nowrap}.property-icon{margin-inline-end:.45em;opacity:.75}
table.collection-content td{border-bottom:1px solid var(--line);padding:8px 10px;overflow-wrap:break-word;min-width:64px}.cell-title{font-weight:550;min-width:170px!important}.cell-title a{text-decoration-color:#e2dcd5}td.n,th.n{text-align:end}.nv{font-variant-numeric:tabular-nums;white-space:nowrap}td time{white-space:nowrap}
.many{font-size:.84em}.grp th{padding:16px 10px 6px;font-weight:600;border-bottom:1px solid var(--line)}.grp small{color:var(--mut);font-weight:400}.tot th{padding:8px 10px;font-weight:650;font-variant-numeric:tabular-nums}.tot.sub th{font-size:.95em;color:var(--mut)}tfoot .tot th{border-top:1.5px solid #d9d2ca}.more{color:var(--mut);font-size:.9em}
.selected-value,.status-value{display:inline-flex;align-items:center;gap:6px;border-radius:7px;padding:1px 9px;margin:1px 0;margin-inline-end:5px;background:#efece8;white-space:nowrap;font-size:.95em}.status-value{border-radius:20px}.status-dot{width:7px;height:7px;border-radius:50%;background:#8f8880}
.user{display:inline-block;margin-inline-end:8px}td .user{white-space:nowrap}.page-body p .user{color:var(--mut);margin:0}.rel,.fv{margin-inline-end:10px}.fv svg,td svg{vertical-align:-.12em}.verified{color:#2f7f56;white-space:nowrap}
.thumb img{width:96px;height:72px;object-fit:cover;border-radius:8px;margin-inline-end:8px;border:1px solid var(--line)}.meter{display:inline-flex;align-items:center;gap:9px}.mt{display:inline-block;width:70px;height:6px;border-radius:4px;background:#ece7e1;overflow:hidden}.mt i{display:block;height:100%;border-radius:4px}
.properties{margin:.6em 0 1.2em;width:100%;font-size:.95em}.properties th{font-weight:400;color:var(--mut);width:190px;padding:5px 0;white-space:nowrap}.properties td{padding:5px 0;overflow-wrap:anywhere}header>.properties{border-bottom:1px solid var(--line)}
.btnb{display:inline-block;border:1px solid var(--line);border-radius:9px;padding:5px 14px;font-weight:500}.cemoji{height:1.25em;vertical-align:-.25em}mark{background:none;color:inherit;border-radius:3px}.equation{text-align:center;overflow-x:auto}math{font-size:1.08em}
${cols((k, f, b) => `.highlight-${k},.block-color-${k}{color:${f}}.highlight-${k}_background{background:${b};padding:.05em .15em}.block-color-${k}_background{background:${b}}p.block-color-${k}_background,h1.block-color-${k}_background,h2.block-color-${k}_background,h3.block-color-${k}_background,h4.block-color-${k}_background{border-radius:7px;padding:3px 9px}.select-value-color-${k}{background:${b};color:${f}}.status-dot-color-${k}{background:${FG[k]}}`)}
@media(max-width:700px){.page{padding:22px 18px 60px}.column-list{flex-direction:column;gap:0}.column{width:100%!important}.page-title{font-size:1.85em}.properties th{width:120px;white-space:normal}.bookmark-image{display:none}.page-cover-image{height:150px}}
@media print{.page{max-width:none!important;padding:0}.tw{overflow:visible}figure,.callout,tr,.bookmark,pre.code,.tab,img{break-inside:avoid}h1,h2,h3,h4,.collection-title,.grp{break-after:avoid}thead{display:table-header-group}pre.code{break-inside:auto}a{text-decoration-color:#ddd6ce}.cell-title{min-width:120px!important}table.collection-content>thead th{white-space:normal}}
`
export const page = (title: string, dir: string, lang: string, body: string, more = '') => `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="generator" content="DigiTell Docs"><title>${esc(title)}</title><style>${CSS}${more}</style></head><body>${body}</body></html>`
