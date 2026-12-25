// Word files, written directly: real headings, lists, tables, links, equations and page numbers, in Arabic and English.
import fs from 'node:fs'
import sharp from 'sharp'
import type { FileVal, Icon, Prop, Row } from '../../shared/types.ts'
import { cellText, optOf, rawValue } from '../../shared/engine.ts'
import { fmtDate } from '../../shared/dates.ts'
import { ICON_SVG } from '../../shared/iconsvg.ts'
import { GRADS } from '../../shared/covers.ts'
import { calloutIcon, headsOf, HEX, HEXB, plain } from '../../shared/render.ts'
import { dirOf, docText, safeLink, type J } from '../../shared/schema.ts'
import { pages, users } from '../store.ts'
import { safeFetch } from '../rpc.ts'
import type { ZipOut } from '../zip.ts'
import { code, hex32, type PageDoc } from './html.ts'
import { omml } from './math.ts'
import { fileAt, head, inlineDb } from './pack.ts'
import type { Leaf, Table, Take } from './take.ts'

/** Characters XML cannot hold are dropped. */
const x = (s: any) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const hx = (c: string) => c.replace('#', '').toUpperCase()
const lineOf = (b: J) => b.content?.find((k) => k.type === 'line')?.content || []
const kidsOf = (b: J): J[] => (b.content || []).filter((k) => k.type === 'kids').flatMap((k) => k.content || [])

/* ---------- text: Word wants right-to-left and left-to-right words in separate runs ---------- */
const R = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, L = /[A-Za-z\u00c0-\u02af\u0370-\u052f\u1e00-\u1fff]/, EMO = /\p{Extended_Pictographic}/u
export function pieces(s: string, base: boolean): { t: string; k: 'r' | 'l' | 'e' }[] {
  const cs = [...s], k: ('r' | 'l' | 'e' | null)[] = cs.map((c) => (R.test(c) ? 'r' : L.test(c) ? 'l' : null))
  for (let i = 0; i < cs.length; i++) {
    if (EMO.test(cs[i]) && !/[\d#*]/.test(cs[i]) && (cs[i].codePointAt(0)! > 0x2190)) { k[i] = 'e'; while (i + 1 < cs.length && /[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}\u20e3]/u.test(cs[i + 1]) || (cs[i] === '\u200d' && i + 1 < cs.length)) k[++i] = 'e' }
  }
  // A number belongs to the letters before it; what stands between two words of one direction belongs to them.
  let last: 'r' | 'l' = base ? 'r' : 'l'
  for (let i = 0; i < cs.length; i++) { if (k[i] === 'r' || k[i] === 'l') last = k[i] as any; else if (!k[i] && /\d/.test(cs[i])) k[i] = last }
  for (let i = 0; i < cs.length; i++) {
    if (k[i]) continue
    let j = i
    while (j < cs.length && !k[j]) j++
    const a = i ? (k[i - 1] === 'e' ? null : k[i - 1]) : null, b = j < cs.length && k[j] !== 'e' ? k[j] : null
    const to = a && a === b ? a : base ? 'r' : 'l'
    for (; i < j; i++) k[i] = to
    i--
  }
  const out: { t: string; k: 'r' | 'l' | 'e' }[] = []
  cs.forEach((c, i) => { const l = out[out.length - 1]; if (l && l.k === k[i]) l.t += c; else out.push({ t: c, k: k[i]! }) })
  return out
}
interface Ink { b?: boolean; i?: boolean; u?: boolean; s?: boolean; code?: boolean; color?: string; back?: string; size?: number; link?: boolean; font?: string }
/** Text with its looks. The order of the parts is the one Word insists on. */
function runs(s: string, ink: Ink, rtl: boolean): string {
  if (!s) return ''
  // A number on its own reads left to right everywhere, or its minus and percent signs change sides.
  if (rtl && !R.test(s) && /\d/.test(s)) rtl = false
  return pieces(s, rtl).map(({ t, k }) => {
    const f = ink.code ? 'Consolas' : k === 'e' ? 'Segoe UI Emoji' : ink.font
    const p = [ink.link ? '<w:rStyle w:val="Hyperlink"/>' : '', f ? `<w:rFonts w:ascii="${f}" w:hAnsi="${f}"${k === 'e' ? ` w:eastAsia="${f}" w:cs="${f}"` : ''}/>` : '', ink.b ? '<w:b/><w:bCs/>' : '', ink.i ? '<w:i/><w:iCs/>' : '', ink.s ? '<w:strike/>' : '', ink.code ? '<w:noProof/>' : '', ink.color ? `<w:color w:val="${hx(ink.color)}"/>` : '', ink.size ? `<w:sz w:val="${ink.size}"/><w:szCs w:val="${ink.size}"/>` : '', ink.u ? '<w:u w:val="single"/>' : '', ink.back ? `<w:shd w:val="clear" w:color="auto" w:fill="${hx(ink.back)}"/>` : '', k === 'r' ? '<w:rtl/>' : ''].join('')
    return `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}${t.split('\n').map((l, i) => (i ? '<w:br/>' : '') + (l ? `<w:t xml:space="preserve">${x(l)}</w:t>` : '')).join('')}</w:r>`
  }).join('')
}

const tick = (on: boolean, size: number) => `<w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/><w:color w:val="${on ? 'BF5426' : 'A59C92'}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t>${on ? '☑' : '☐'}</w:t></w:r>`

/* ---------- paragraphs ---------- */
interface PO { style?: string; num?: [number, number]; rtl: boolean; ind?: number; jc?: string; shade?: string; bar?: string; keep?: boolean; brk?: boolean; after?: number; before?: number; line?: number; top?: boolean }
const STEP = 400
function para(inner: string, o: PO, sect = ''): string {
  const jc = o.jc === 'center' ? 'center' : o.jc === 'right' || o.jc === 'end' ? (o.rtl && o.jc === 'right' ? '' : 'right') : o.jc === 'left' && o.rtl ? 'right' : ''
  const sp = o.after != null || o.before != null || o.line ? `<w:spacing${o.before != null ? ` w:before="${o.before}"` : ''}${o.after != null ? ` w:after="${o.after}"` : ''}${o.line ? ` w:line="${o.line}" w:lineRule="auto"` : ''}/>` : ''
  const p = [o.style ? `<w:pStyle w:val="${o.style}"/>` : '', o.keep ? '<w:keepNext/>' : '', o.brk ? '<w:pageBreakBefore/>' : '', o.num ? `<w:numPr><w:ilvl w:val="${Math.min(8, o.num[1])}"/><w:numId w:val="${o.num[0]}"/></w:numPr>` : '', o.bar ? `<w:pBdr><w:${o.rtl ? 'right' : 'left'} w:val="single" w:sz="18" w:space="10" w:color="${hx(o.bar)}"/></w:pBdr>` : o.top ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="E3DDD6"/></w:pBdr>' : '', o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hx(o.shade)}"/>` : '', o.rtl ? '<w:bidi/>' : '', sp, o.ind && !o.num ? `<w:ind w:left="${o.ind}"/>` : '', jc ? `<w:jc w:val="${jc}"/>` : '', sect].join('')
  return `<w:p>${p ? `<w:pPr>${p}</w:pPr>` : ''}${inner}</w:p>`
}
interface Cx { rtl: boolean; lvl: number; w: number; ink: Ink; ind: number }

class Word {
  t: Take
  rels: string[] = []
  media = new Map<string, { id: string; w: number; h: number; name: string } | null>()
  parts: { name: string; data: Buffer }[] = []
  nums: string[] = []
  n = 0
  marks = 0
  wide = false
  has: Set<string>
  heads: J[] = []
  constructor(t: Take, has: Set<string>) { this.t = t; this.has = has }
  rel(type: string, to: string, out = false): string { const id = `rId${this.rels.length + 20}`; this.rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${x(to)}"${out ? ' TargetMode="External"' : ''}/>`); return id }
  list(kind: number, lvl: number, from?: number | null): number {
    // Each numbered list counts for itself.
    if (kind !== 2) return kind
    const id = 10 + this.nums.length
    this.nums.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="${Math.min(8, lvl)}"><w:startOverride w:val="${Math.max(0, Math.floor(from ?? 1))}"/></w:lvlOverride></w:num>`)
    return id
  }
  mark(name: string): string { const i = ++this.marks; return `<w:bookmarkStart w:id="${i}" w:name="${name}"/><w:bookmarkEnd w:id="${i}"/>` }
  link(href: string, inner: string): string { return !href ? inner : href.startsWith('#') ? `<w:hyperlink w:anchor="${x(href.slice(1))}" w:history="1">${inner}</w:hyperlink>` : `<w:hyperlink r:id="${this.rel('hyperlink', href, true)}" w:history="1">${inner}</w:hyperlink>` }
  to(id: string): { text: string; href: string } | null {
    const p = pages.get(id)
    if (!p || p.trashed || !this.t.sees(id)) return null
    const own = this.has.has(id)
    return { text: (p.icon?.t === 'emoji' ? p.icon.v + ' ' : '') + this.t.name(p), href: own ? '#p_' + hex32(id) : this.t.all.has(id) ? '' : this.t.origin + '/p/' + id }
  }

  /* ---------- pictures ---------- */
  async bytes(src: string): Promise<Buffer | null> {
    try {
      const m = /^data:image\/[\w+.-]+;base64,(.+)$/s.exec(src)
      if (m) return Buffer.from(m[1], 'base64')
      const f = src.startsWith('/') ? fileAt(this.t, src) : null
      if (f) return f.size < 6e7 ? await fs.promises.readFile(f.path) : null
      if (!/^https?:/.test(src)) return null
      const r = await safeFetch(src, { max: 1e7, ms: 8000, headers: { accept: 'image/*' } })
      return r.status === 200 ? r.body : null
    } catch { return null }
  }
  /** Word reads PNG and JPEG everywhere. Everything else is turned into one of them, upright and at a sensible size. */
  async pic(key: string, src: string | Buffer, o: { max?: number; crop?: [number, number, number] } = {}) {
    if (this.media.has(key)) return this.media.get(key)!
    let r: { id: string; w: number; h: number; name: string } | null = null
    const b = typeof src === 'string' ? await this.bytes(src) : src
    if (b) try {
      let s = sharp(b, { density: 200, limitInputPixels: 2e8 }).rotate()
      if (o.crop) { const m = await sharp(b).rotate().toBuffer({ resolveWithObject: true }), [w, h, y] = o.crop, k = Math.max(w / m.info.width, h / m.info.height), rh = Math.round(m.info.height * k), rw = Math.round(m.info.width * k); s = sharp(m.data).resize(rw, rh, { fit: 'fill' }).extract({ left: Math.max(0, Math.floor((rw - w) / 2)), top: Math.max(0, Math.min(rh - h, Math.round((rh - h) * (y / 100)))), width: Math.min(w, rw), height: Math.min(h, rh) }) } else s = s.resize({ width: o.max || 1600, withoutEnlargement: true })
      const meta = await sharp(b).metadata()
      const out = await (meta.hasAlpha ? s.png() : s.flatten({ background: '#fff' }).jpeg({ quality: 84 })).toBuffer({ resolveWithObject: true })
      const name = `image${++this.n}.${meta.hasAlpha ? 'png' : 'jpeg'}`
      this.parts.push({ name: 'word/media/' + name, data: out.data })
      r = { id: this.rel('image', 'media/' + name), w: out.info.width, h: out.info.height, name }
    } catch { r = null }
    this.media.set(key, r)
    return r
  }
  draw(p: { id: string; w: number; h: number; name: string }, cx: number, alt = ''): string {
    const w = Math.max(1, Math.round(cx)), h = Math.max(1, Math.round((cx * p.h) / p.w)), id = ++this.n
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${x(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${x(p.name)}" descr="${x(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${p.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  /** An icon as text when it is an emoji, and as a small picture when it is drawn. */
  async icon(i: Icon | undefined, px: number, rtl: boolean): Promise<string> {
    if (i?.t === 'emoji') return runs(i.v, { size: Math.round(px * 1.5) }, rtl)
    const p = i?.t === 'icon' && ICON_SVG[i.v] ? await this.pic(`i:${i.v}:${i.c}`, Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${HEX[i.c || ''] || '#7d756d'}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICON_SVG[i.v]}</svg>`)) : i?.t === 'img' ? await this.pic(i.v, i.v, { max: 200 }) : null
    return p ? this.draw(p, px * 9525) : ''
  }

  /* ---------- text ---------- */
  async inline(xs: J[], c: Cx): Promise<string> {
    let out = ''
    for (const n of xs) {
      const a = n.attrs || {}, ink: Ink = { ...c.ink }
      let href = ''
      for (const m of n.marks || []) {
        const k = m.attrs?.c
        if (m.type === 'b') ink.b = true; else if (m.type === 'i') ink.i = true; else if (m.type === 'u') ink.u = true; else if (m.type === 's') ink.s = true
        else if (m.type === 'code') { ink.code = true; ink.back = '#F3F0EC'; ink.color = '#A5431C' } else if (m.type === 'fg') ink.color = HEX[k]; else if (m.type === 'bg') ink.back = HEXB[k]; else if (m.type === 'link') href = safeLink(m.attrs?.href); else if (m.type === 'del') href = '\0'
      }
      if (href === '\0') continue
      if (/^[/#]/.test(href)) href = href.startsWith('/') ? this.t.origin + href : ''
      if (href) ink.link = true
      let s = ''
      if (n.type === 'text') s = runs(n.text || '', ink, c.rtl)
      else if (n.type === 'br') s = '<w:r><w:br/></w:r>'
      else if (n.type === 'imath') s = omml(a.tex || '')
      else if (n.type === 'emoji') { const p = await this.pic(a.src, a.src, { max: 96 }); s = p ? this.draw(p, 16 * 9525, a.name) : runs(`:${a.name}:`, ink, c.rtl) } else if (n.type === 'mention') {
        if (a.k === 'user') s = runs('@' + this.t.user(a.id, a.text), { ...ink, color: '#7D756D' }, c.rtl)
        else if (a.k === 'date') s = runs('@' + (fmtDate(a.d, this.t.env.now, this.t.env.lang) || a.text), { ...ink, color: '#7D756D' }, c.rtl)
        else if (a.k === 'page' || a.k === 'db') { const p = this.to(a.id); s = p ? this.link(p.href, runs(p.text, { ...ink, link: !!p.href }, c.rtl)) : runs(a.text || '', ink, c.rtl) } else s = a.k === 'url' && a.id ? this.link(safeLink(a.id), runs(a.text || a.id, { ...ink, link: true }, c.rtl)) : runs(a.text || '', ink, c.rtl)
      }
      out += href && n.type !== 'mention' ? this.link(href, s) : s
    }
    return out
  }
  /** Each paragraph runs the way its own first word does. */
  way(xs: J[], c: Cx): boolean { const d = dirOf(plain(xs)); return d ? d === 'rtl' : c.rtl }

  /* ---------- blocks ---------- */
  async blocks(bs: J[], c: Cx): Promise<string> {
    let out = ''
    let num = 0
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], a = b.attrs || {}
      if (b.type !== 'blk' || a.t !== 'number') num = 0
      if (b.type === 'blk') {
        const t = a.t as string, xs = lineOf(b), rtl = this.way(xs, c), bg = a.c?.endsWith('_background') ? HEXB[a.c.slice(0, -11)] : '', ink: Ink = { ...c.ink, ...(a.c && !bg ? { color: HEX[a.c] } : {}) }
        const k = kidsOf(b), deep: Cx = { ...c, rtl, lvl: c.lvl + 1, ind: c.ind + STEP, ink: { ...c.ink } }
        const base: PO = { rtl, ind: c.ind || undefined, jc: a.al, shade: bg || undefined }
        const done = t === 'todo' && a.chk
        const text = async (more: Ink = {}) => this.inline(xs, { ...c, rtl, ink: { ...ink, ...more } })
        if (t === 'callout') { out += await this.callout(b, { ...c, rtl }); continue }
        if (t === 'bullet') out += para(await text(), { ...base, num: [this.list(1, c.lvl), c.lvl], style: 'ListParagraph' })
        else if (t === 'number') { if (!num || a.st != null) num = this.list(2, c.lvl, a.st); out += para(await text(), { ...base, num: [num, c.lvl], style: 'ListParagraph' }) }
        else if (t === 'todo') out += para(await text(done ? { s: true, color: '#8F8880' } : {}), { ...base, num: [done ? 4 : 3, c.lvl], style: 'ListParagraph' })
        else if (/^h[1-4]$/.test(t)) out += para(this.mark('h_' + String(a.id).replace(/\W/g, '')) + (await text()), { ...base, style: 'Heading' + t[1] })
        else if (t === 'toggle') out += para(await text(), { ...base, num: [this.list(5, c.lvl), c.lvl], style: 'ListParagraph', keep: k.length > 0 })
        else if (t === 'quote') { out += para(await text(), { ...base, bar: '#D8D0C7', ind: c.ind + 160 }); if (k.length) out += await this.blocks(k, { ...c, rtl, ind: c.ind + STEP }); continue }
        else out += para(await text(), base)
        if (k.length) out += await this.blocks(k, /^h/.test(t) ? { ...c, rtl } : deep)
        continue
      }
      const rtl = c.rtl, line = (inner: string, o: Partial<PO> = {}) => para(inner, { rtl, ind: c.ind || undefined, ...o })
      const cap = async () => (a.cap ? line(runs(a.cap, { color: '#7D756D', size: 18 }, rtl), { after: 160 }) : '')
      switch (b.type) {
        case 'pre': out += this.code((b.content || []).map((n) => n.text || '').join(''), a.lang, c) + (await cap()); break
        case 'divider': out += line('', { top: true, after: 200 }); break
        case 'math': if (a.tex) out += line(`<m:oMathPara>${omml(a.tex)}</m:oMathPara>`); break
        case 'media': {
          if (!a.src) break
          const p = a.k === 'image' ? await this.pic(a.src, a.src) : null
          if (p) { const full = Math.min(c.w, this.w()) * 635; out += line(this.draw(p, Math.min(full, a.w ? (+a.w / 720) * this.w() * 635 : p.w * 9525), a.alt || a.cap), { jc: a.al || undefined, after: a.cap ? 60 : 160 }) } else out += line(runs('📎 ', c.ink, rtl) + this.link(a.src.startsWith('/') ? this.t.origin + a.src : safeLink(a.src), runs(a.name || a.k, { ...c.ink, link: true }, rtl)))
          out += await cap()
          break
        }
        case 'bookmark': case 'embed': if (a.url) { out += line(this.link(safeLink(a.url), runs(a.title || a.url, { ...c.ink, link: true, b: !!a.title }, dirOf(a.title || a.url) === 'rtl')) + (a.desc ? `<w:r><w:br/></w:r>${runs(a.desc, { color: '#7D756D', size: 18 }, rtl)}` : '')); out += await cap() } break
        case 'toc': { const min = Math.min(4, ...this.heads.map((h) => +h.attrs!.t[1])); for (const h of this.heads) out += line(this.link('#h_' + String(h.attrs!.id).replace(/\W/g, ''), runs(plain(lineOf(h)), { color: '#5F584F' }, rtl)), { ind: c.ind + (+h.attrs!.t[1] - min) * 300, after: 40 }); break }
        case 'page': { const p = a.pid ? this.to(a.pid) : null; if (p) out += line(this.link(p.href, runs(p.text, { ...c.ink, b: true, link: !!p.href }, rtl))); break }
        case 'db': { const v = a.db ? this.t.view(a.db, a.link ? b.attrs!.id : a.db, 1000) : null; if (v) out += line(this.mark('p_' + hex32(a.db) + (a.link ? '_' + ++this.marks : '')) + runs(v.title, { b: true, size: 24 }, rtl), { keep: true, before: 200, after: 80 }) + (await this.grid(v, c)); break }
        case 'synced': { const d = a.sid ? this.t.synced(a.sid) : null; if (d) out += await this.blocks(d.content || [], c); break }
        case 'cols': { const l = b.content || [], sum = l.reduce((n, q) => n + (+q.attrs?.w || 1), 0), ws = l.map((q) => Math.floor(c.w * ((+q.attrs?.w || 1) / sum))); const cs: string[] = []; for (const [n, q] of l.entries()) cs.push(`<w:tc><w:tcPr><w:tcW w:w="${ws[n]}" w:type="dxa"/></w:tcPr>${end(await this.blocks(q.content || [], { ...c, w: ws[n] - 220, ind: 0, lvl: 0 }))}</w:tc>`); out += table(ws, `<w:tr>${cs.join('')}</w:tr>`, rtl, { line: false }) + gap(rtl); break }
        case 'tabs': for (const q of b.content || []) out += line(runs(q.attrs?.label || '', { b: true, color: '#BF5426', size: 24 }, rtl), { keep: true, before: 200 }) + (await this.blocks(q.content || [], c)); break
        case 'table': out += (await this.simple(b, c)) + gap(rtl); break
        case 'button': break
      }
    }
    return out
  }
  w() { return this.wide ? 14570 : 9638 }
  async callout(b: J, c: Cx): Promise<string> {
    const a = b.attrs!, col = String(a.c || 'gray_background').replace('_background', ''), i = calloutIcon(a.icon)
    const w = c.w - c.ind, xs = lineOf(b), k = kidsOf(b), rtl = (dirOf(plain(xs) || docText({ type: 'doc', content: k.slice(0, 1) })) || (c.rtl ? 'rtl' : 'ltr')) === 'rtl', ic = i ? await this.icon(i, 18, rtl) : '', inner = { ...c, rtl, ind: 0, lvl: 0, w: w - 400 - (ic ? 560 : 0) }
    const body = (xs.length || !k.length ? para(await this.inline(xs, inner), { rtl, after: k.length ? undefined : 0 }) : '') + (k.length ? await this.blocks(k, inner) : '')
    const fill = `<w:shd w:val="clear" w:color="auto" w:fill="${hx(HEXB[col] || HEXB.gray)}"/>`, mar = '<w:tcMar><w:top w:w="120" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/></w:tcMar>'
    const cells = [...(ic ? [`<w:tc><w:tcPr><w:tcW w:w="560" w:type="dxa"/>${fill}${mar}</w:tcPr>${para(ic, { rtl, after: 0 })}</w:tc>`] : []), `<w:tc><w:tcPr><w:tcW w:w="${ic ? w - 560 : w}" w:type="dxa"/>${fill}${mar}</w:tcPr>${end(body)}</w:tc>`]
    return table(ic ? [560, w - 560] : [w], `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.join('')}</w:tr>`, rtl, { line: false, ind: c.ind }) + gap(rtl)
  }
  code(src: string, lang: string, c: Cx): string {
    const w = c.w - c.ind, C: Record<string, string> = { comment: '#968D83', quote: '#968D83', keyword: '#B1477C', literal: '#B1477C', type: '#B1477C', 'selector-tag': '#B1477C', string: '#2F7F56', regexp: '#2F7F56', addition: '#2F7F56', number: '#B0590F', symbol: '#B0590F', bullet: '#B0590F', title: '#2F6BC4', section: '#2F6BC4', name: '#2F6BC4', attr: '#7A4EBF', attribute: '#7A4EBF', variable: '#7A4EBF', built_in: '#7A4EBF', deletion: '#C2413A' }
    const st: string[] = []
    let out = ''
    const plainOf = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
    for (const m of code(src, lang).matchAll(/<span class="hljs-([\w-]+)[^"]*">|<\/span>|<span[^>]*>|([^<]+)/g)) { if (m[2] != null) out += runs(plainOf(m[2]).replace(/\t/g, '    '), { code: true, size: 18, color: C[st.findLast((k) => C[k]) || ''] }, false); else if (m[0] === '</span>') st.pop(); else st.push(m[1] || '') }
    return table([w], `<w:tr><w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F8F6F3"/><w:tcMar><w:top w:w="120" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${para(out, { rtl: false, after: 0, line: 270 })}</w:tc></w:tr>`, false, { line: false, ind: c.ind }) + gap(c.rtl)
  }
  async simple(b: J, c: Cx): Promise<string> {
    const a = b.attrs!, rows = b.content || [], n = Math.max(1, ...rows.map((r) => (r.content || []).reduce((s, q) => s + (+q.attrs?.colspan || 1), 0)))
    const set = Array.from({ length: n }, () => 0)
    for (const r of rows) { let k = 0; for (const q of r.content || []) { const cw = q.attrs?.colwidth; if (Array.isArray(cw)) cw.forEach((v: number, i: number) => { if (v) set[k + i] = v }); k += +q.attrs?.colspan || 1 } }
    const total = set.reduce((s, v) => s + (v || 160), 0), W = c.w - c.ind, ws = set.map((v) => Math.floor((W * (v || 160)) / total))
    // Word draws a cell that spans rows as one cell in each row, tied together.
    const down: { left: number; span: number; bg: string }[] = []
    let out = ''
    for (const [y, r] of rows.entries()) {
      let k = 0, tr = ''
      const cells = [...(r.content || [])]
      while (k < n) {
        const d = down[k]
        const cw = (from: number, s: number) => ws.slice(from, from + s).reduce((p, v) => p + v, 0)
        if (d?.left) { tr += `<w:tc><w:tcPr><w:tcW w:w="${cw(k, d.span)}" w:type="dxa"/>${d.span > 1 ? `<w:gridSpan w:val="${d.span}"/>` : ''}<w:vMerge/>${d.bg}</w:tcPr>${para('', { rtl: c.rtl, after: 0 })}</w:tc>`; d.left--; k += d.span; continue }
        const q = cells.shift()
        if (!q) { tr += `<w:tc><w:tcPr><w:tcW w:w="${ws[k]}" w:type="dxa"/></w:tcPr>${para('', { rtl: c.rtl, after: 0 })}</w:tc>`; k++; continue }
        const ca = q.attrs || {}, s = Math.min(n - k, +ca.colspan || 1), v = +ca.rowspan || 1, h = (a.head && !y) || (a.hcol && !k)
        const fill = ca.bg ? HEXB[ca.bg] : h ? '#F8F6F3' : '', bg = fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hx(fill)}"/>` : ''
        if (v > 1) down[k] = { left: v - 1, span: s, bg }
        let ls = ''
        for (const l of q.content || []) { const xs = l.content || [], rtl = this.way(xs, c); ls += para(await this.inline(xs, { ...c, rtl, ink: { ...c.ink, ...(h ? { b: true } : {}) } }), { rtl, after: 0, jc: ca.al }) }
        tr += `<w:tc><w:tcPr><w:tcW w:w="${cw(k, s)}" w:type="dxa"/>${s > 1 ? `<w:gridSpan w:val="${s}"/>` : ''}${v > 1 ? '<w:vMerge w:val="restart"/>' : ''}${bg}</w:tcPr>${ls || para('', { rtl: c.rtl, after: 0 })}</w:tc>`
        k += s
      }
      out += `<w:tr><w:trPr><w:cantSplit/>${a.head && !y ? '<w:tblHeader/>' : ''}</w:trPr>${tr}</w:tr>`
    }
    return table(ws, out, c.rtl, { line: true, ind: c.ind })
  }

  /* ---------- databases ---------- */
  async cell(p: Prop, r: Row, rtl: boolean, size: number): Promise<string> {
    const v = rawValue(p, r) as any, env = this.t.env, text = cellText(p, r, env)
    if (v == null) return ''
    const tag = (o: { name: string; color?: string } | undefined) => (o ? runs(` ${o.name} `, { size, back: HEXB[o.color || ''] || '#EFECE8', color: HEX[o.color || ''] || '#2B2724' }, rtl) : '')
    const sp = '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
    switch (p.type) {
      case 'title': { const to = this.to(r.id); return (r.icon ? (await this.icon(r.icon, 14, rtl)) + sp : '') + this.link(to?.href.startsWith('#') ? to.href : '', runs(r.title || (env.lang === 'ar' ? 'من غير عنوان' : 'Untitled'), { size, b: true }, rtl)) }
      case 'select': case 'status': return tag(optOf(p, v))
      case 'multi': return (v as string[]).map((o) => tag(optOf(p, o))).filter(Boolean).join(sp)
      case 'checkbox': case 'verification': return tick(!!v, size + 4)
      case 'url': return this.link(safeLink(String(v)), runs(String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), { size, link: true }, false))
      case 'email': return this.link('mailto:' + v, runs(String(v), { size, link: true }, false))
      case 'files': return (v as FileVal[]).map((f) => this.link(f.url.startsWith('/') ? this.t.origin + f.url : safeLink(f.url), runs(f.name, { size, link: true }, rtl))).join(sp)
      case 'relation': return (v as string[]).map((id) => this.to(id)).filter(Boolean).map((q) => this.link(q!.href, runs(q!.text, { size, link: !!q!.href }, rtl))).join(sp)
      case 'formula': case 'rollup': if (typeof v === 'boolean') return tick(!!v, size + 4)
    }
    return runs(text, { size }, rtl)
  }
  async grid(v: Table, c: Cx): Promise<string> {
    const N: Partial<Record<string, number>> = { title: 3, text: 2.6, checkbox: 0.7, number: 1.1, uid: 0.9, date: 1.5, multi: 1.9, files: 1.8, relation: 1.8, person: 1.6, url: 1.7, email: 1.9 }
    const W = c.w - c.ind, k = v.props.map((p) => N[p.type] || 1.4), sum = k.reduce((a, b) => a + b, 0), ws = k.map((q) => Math.floor((W * q) / sum)), size = v.props.length > 9 ? 14 : v.props.length > 6 ? 16 : 18
    const td = (inner: string, i: number, rtl: boolean, o: { fill?: string; end?: boolean } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${ws[i]}" w:type="dxa"/>${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}</w:tcPr>${para(inner, { rtl, after: 0, line: 252, ...(o.end ? { jc: 'end' } : {}) })}</w:tc>`
    const num = (p: Prop) => p.type === 'number' || p.type === 'uid'
    let out = `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${v.props.map((p, i) => td(runs(p.name, { size, color: '#6B645C', b: true }, c.rtl), i, c.rtl, { fill: 'F8F6F3', end: num(p) })).join('')}</w:tr>`
    const lines = async (rows: Row[]) => { for (const r of rows) { const cs: string[] = []; for (const [i, p] of v.props.entries()) { const d = dirOf(cellText(p, r, v.env)), rtl = p.type === 'title' || p.type === 'text' ? (d ? d === 'rtl' : c.rtl) : c.rtl; cs.push(td(await this.cell(p, r, rtl, size), i, rtl, { end: num(p) })) } out += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cs.join('')}</w:tr>` } }
    const total = (rows: Row[]) => { if (v.sum && Object.values(v.calc || {}).some((f) => f !== 'none')) out += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${v.props.map((p, i) => td(runs(v.sum!(p, rows), { size, b: true }, c.rtl), i, c.rtl, { end: num(p) })).join('')}</w:tr>` }
    if (v.groups) for (const g of v.groups) { out += `<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${ws.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${v.props.length > 1 ? `<w:gridSpan w:val="${v.props.length}"/>` : ''}</w:tcPr>${para(runs(` ${g.name} `, { b: true, size: size + 2, back: HEXB[g.color || ''] || '#EFECE8', color: HEX[g.color || ''] || '#2B2724' }, c.rtl) + runs(`  ${g.rows.length}`, { size, color: '#8F8880' }, c.rtl), { rtl: c.rtl, before: 120, after: 40, keep: true })}</w:tc></w:tr>`; await lines(g.rows); total(g.rows) } else { await lines(v.rows); total(v.rows) }
    return table(ws, out, c.rtl, { line: 'rows', ind: c.ind }) + (v.more ? para(runs(v.env.lang === 'ar' ? `وفي ${v.more} كمان` : `and ${v.more} more`, { color: '#7D756D', size: 18 }, c.rtl), { rtl: c.rtl }) : gap(c.rtl))
  }

  /* ---------- one page of the app ---------- */
  async page(l: Leaf, d: PageDoc, first: boolean, brk: boolean): Promise<string> {
    const rtl = d.dir === 'rtl', c: Cx = { rtl, lvl: 0, w: this.w(), ink: d.font === 'serif' ? { font: 'Georgia' } : d.font === 'mono' ? { font: 'Consolas' } : {}, ind: 0 }
    const mark = this.mark('p_' + hex32(l.p.id))
    let out = '', b = brk
    const cv = d.cover
    if (cv) {
      const g = cv.t === 'grad' ? [...(GRADS[cv.v] || GRADS.sand).matchAll(/#[0-9a-f]{6}/g)].map((m) => m[0]) : null
      const p = await this.pic(`c:${cv.v}:${this.wide}`, g ? Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="380"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0.5">${g.map((s, i) => `<stop offset="${i / (g.length - 1)}" stop-color="${s}"/>`).join('')}</linearGradient></defs><rect width="1600" height="380" fill="url(#g)"/></svg>`) : cv.v, { crop: [1600, 380, (cv.t === 'img' ? cv.y : null) ?? 50] })
      if (p) { out += para(this.draw(p, this.w() * 635), { rtl, after: 160, brk: b }); b = false }
    }
    const up: string[] = []
    for (let q = l.up; q; q = q.up) up.unshift(this.t.name(q.p))
    if (up.length && !first) { out += para(runs(up.join(' / '), { size: 17, color: '#8F8880' }, rtl), { rtl, after: 60, brk: b }); b = false }
    const ic = d.icon ? await this.icon(d.icon, d.icon.t === 'emoji' ? 34 : 40, rtl) : ''
    if (ic) { out += para(ic, { rtl, after: 60, brk: b, keep: true }); b = false }
    out += para(mark + runs(d.title, {}, dirOf(d.title) ? dirOf(d.title) === 'rtl' : rtl), { rtl: dirOf(d.title) ? dirOf(d.title) === 'rtl' : rtl, style: first ? 'Title' : 'PageTitle', brk: b })
    if (d.desc) out += para(runs(d.desc, { color: '#7D756D' }, rtl), { rtl })
    if (d.props) {
      const { props, row } = d.props, W = this.w(), rows: string[] = []
      for (const p of props) { const v = await this.cell(p, row, rtl, 20); if (v) rows.push(`<w:tr><w:tc><w:tcPr><w:tcW w:w="2300" w:type="dxa"/></w:tcPr>${para(runs(p.name, { color: '#7D756D', size: 20 }, rtl), { rtl, after: 0 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${W - 2300}" w:type="dxa"/></w:tcPr>${para(v, { rtl, after: 0 })}</w:tc></w:tr>`) }
      if (rows.length) out += table([2300, W - 2300], rows.join(''), rtl, { line: false }) + para('', { rtl, top: true, after: 160 })
    }
    if (d.db) { const v = this.t.view(l.p.id, l.p.id, 3000); if (v) out += await this.grid(v, c) } else { const body = this.t.body(l.p.id); this.heads = headsOf(body); out += await this.blocks(body, c) }
    return out
  }
}
/** A cell has to close with a paragraph. */
const end = (s: string) => (/<\/w:p>$/.test(s) ? s : s + para('', { rtl: false, after: 0 }))
const gap = (rtl: boolean) => para('', { rtl, after: 0, line: 160 })
function table(ws: number[], rows: string, rtl: boolean, o: { line: boolean | 'rows'; ind?: number }): string {
  const b = (n: string, on: boolean) => `<w:${n} w:val="${on ? 'single' : 'nil'}"${on ? ' w:sz="4" w:space="0" w:color="E3DDD6"' : ''}/>`, all = o.line === true, r = !!o.line
  return `<w:tbl><w:tblPr>${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="${ws.reduce((a, c) => a + c, 0)}" w:type="dxa"/>${o.ind ? `<w:tblInd w:w="${o.ind}" w:type="dxa"/>` : ''}<w:tblBorders>${b('top', r)}${b('left', all)}${b('bottom', r)}${b('right', all)}${b('insideH', r)}${b('insideV', all)}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${ws.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`
}

/* ---------- the file ---------- */
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const style = (id: string, name: string, o: { on?: string; next?: string; p?: string; r?: string; ui?: string }) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${o.on ? `<w:basedOn w:val="${o.on}"/>` : ''}${o.next ? `<w:next w:val="${o.next}"/>` : ''}${o.ui || ''}<w:qFormat/>${o.p ? `<w:pPr>${o.p}</w:pPr>` : ''}${o.r ? `<w:rPr>${o.r}</w:rPr>` : ''}</w:style>`
const hd = (n: number, size: number, before: number) => style('Heading' + n, 'heading ' + n, { on: 'Normal', next: 'Normal', p: `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, r: `<w:b/><w:bCs/><w:color w:val="2B2724"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` })
const STYLES = `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Arial"/><w:color w:val="2B2724"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${style('Title', 'Title', { on: 'Normal', next: 'Normal', p: '<w:keepNext/><w:spacing w:before="0" w:after="160" w:line="264" w:lineRule="auto"/><w:outlineLvl w:val="0"/>', r: '<w:b/><w:bCs/><w:sz w:val="48"/><w:szCs w:val="48"/>' })}${style('PageTitle', 'Page Title', { on: 'Normal', next: 'Normal', p: '<w:keepNext/><w:spacing w:before="0" w:after="140" w:line="264" w:lineRule="auto"/><w:outlineLvl w:val="0"/>', r: '<w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/>' })}${hd(1, 34, 360)}${hd(2, 28, 300)}${hd(3, 25, 240)}${hd(4, 22, 200)}${style('ListParagraph', 'List Paragraph', { on: 'Normal', p: '<w:spacing w:after="60"/><w:contextualSpacing/>' })}${style('Footer', 'footer', { on: 'Normal', p: '<w:spacing w:after="0"/><w:jc w:val="center"/>', r: '<w:color w:val="968D83"/><w:sz w:val="17"/><w:szCs w:val="17"/>' })}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="BF5426"/><w:u w:val="single" w:color="E3C3B2"/></w:rPr></w:style></w:styles>`
function numbering(nums: string[]): string {
  const lv = (id: number, f: (i: number) => [string, string, string]) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, i) => { const [fmt, text, font] = f(i); return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * STEP}" w:hanging="340"/></w:pPr>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}" w:hint="default"/><w:color w:val="8F8880"/></w:rPr>` : ''}</w:lvl>` }).join('')}</w:abstractNum>`
  return `${XML}<w:numbering ${NS}>${lv(1, (i) => ['bullet', ['•', '◦', '▪'][i % 3], 'Arial'])}${lv(2, (i) => [['decimal', 'lowerLetter', 'lowerRoman'][i % 3], `%${i + 1}.`, ''])}${lv(3, () => ['bullet', '☐', 'Segoe UI Symbol'])}${lv(4, () => ['bullet', '☑', 'Segoe UI Symbol'])}${lv(5, () => ['bullet', '▾', 'Segoe UI Symbol'])}${[1, 3, 4, 5].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n}"/></w:num>`).join('')}${nums.join('')}</w:numbering>`
}
const sect = (wide: boolean, rtl: boolean, size: string) => { const [w, h] = size === 'Letter' ? [12240, 15840] : [11906, 16838], m = 1134; return `<w:sectPr><w:footerReference w:type="default" r:id="rId5"/><w:type w:val="nextPage"/><w:pgSz w:w="${wide ? h : w}" w:h="${wide ? w : h}"${wide ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="1134" w:right="${m}" w:bottom="1134" w:left="${m}" w:header="600" w:footer="520" w:gutter="0"/><w:cols w:space="708"/>${rtl ? '<w:bidi/>' : ''}</w:sectPr>` }

export async function docxZip(t: Take, roots: Leaf[], z: ZipOut, o: { size: string; by: string }) {
  const list: Leaf[] = []
  const go = (l: Leaf) => { if (l.own && !(l.up && l.p.kind === 'db' && inlineDb(t, l.p.id))) list.push(l); l.kids.forEach(go) }
  roots.forEach(go)
  const w = new Word(t, new Set(list.map((l) => l.p.id)))
  await z.add('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`)
  await z.add('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`)
  let body = ''
  for (const [i, l] of list.entries()) {
    const d = head(t, l), wide = l.p.kind === 'db' && (t.view(l.p.id, l.p.id)?.props.length || 0) > 6, turn = i > 0 && wide !== w.wide
    // Paper turns sideways for a wide table, and back again after it.
    if (turn) body += para('', { rtl: false, after: 0 }, sect(w.wide, t.dir(list[i - 1].p) === 'rtl', o.size))
    w.wide = wide
    body += await w.page(l, d, i === 0, i > 0 && !turn)
    for (const p of w.parts.splice(0)) await z.add(p.name, p.data)
    await new Promise<void>((ok) => setImmediate(ok))
  }
  const rtl = t.dir(roots[0].p) === 'rtl', now = new Date().toISOString().slice(0, 19) + 'Z', title = t.name(roots[0].p)
  await z.add('word/document.xml', `${XML}<w:document ${NS}><w:body>${body}${/<\/w:tbl>$/.test(body) ? para('', { rtl, after: 0 }) : ''}${sect(w.wide, rtl, o.size)}</w:body></w:document>`)
  await z.add('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${w.rels.join('')}</Relationships>`)
  await z.add('word/styles.xml', STYLES)
  await z.add('word/numbering.xml', numbering(w.nums))
  await z.add('word/settings.xml', `${XML}<w:settings ${NS}><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="en-US" w:bidi="ar-SA"/></w:settings>`)
  await z.add('word/footer1.xml', `${XML}<w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`)
  await z.add('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dc:creator>${x(users.get(o.by)?.name || '')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`)
  await z.add('docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>DigiTell Docs</Application></Properties>`)
}
