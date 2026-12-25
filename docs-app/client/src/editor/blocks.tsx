// Every block that is more than text: pictures, links, files, code, formulas, pages, buttons, tables and the rest.
import { createElement, memo, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Node } from 'prosemirror-model'
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Bell, Captions, ChevronDown, ChevronLeft, ChevronRight, Code, Copy, Download, Eraser, ExternalLink, Eye, FileText, GripHorizontal, GripVertical, Image as ImageI, Link2, Maximize2, MessageSquare, MoreHorizontal, MousePointerClick, Music, Paintbrush, PanelTop, Pencil, Plus, RefreshCw, Settings2, SquareSplitVertical, Trash2, Unlink, Upload, Video, WrapText, X } from 'lucide-react'
import { CellSelection, TableMap, addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, moveTableColumn, moveTableRow } from 'prosemirror-tables'
import { schema, safeLink } from '../../../shared/schema.ts'
import { resolve, stays, sugOf, waits } from '../../../shared/suggest.ts'
import { fmtDate, parseWall, startOfDay } from '../../../shared/dates.ts'
import { plain } from '../../../shared/render.ts'
import type { DateVal } from '../../../shared/types.ts'
import { call, copyText, pickFiles } from '../api.ts'
import { fname, iso, L, lang, rtl, size } from '../i18n.ts'
import { env, nameOf, oops, person, refOf, S, toast, tryIt, UNTITLED, useT } from '../store.ts'
import { cx, drag, Face, Grow, Ib, menu, modal, PIcon, pop, Safe, Spin, touch, type Item } from '../ui.tsx'
import { DatePick, pickIcon, colorItems, cname } from '../pickers.tsx'
import { copyLink, pageItems } from '../actions.tsx'
import { agentPath, go, openPage } from '../route.ts'
import { caretIn, find, fresh as freshNode, fromJ, lineOf, newBlk } from './pm.ts'
import { openTab, runs, tabAt, VIEWS, type BP, type Ed } from './ed.ts'
import { LANGS } from './code.ts'
import { embedOf, fullUrl, isUrl, mediaOf, NAMES } from './embeds.ts'
import { sendInto } from './clip.ts'
import { isBot } from '../../../shared/agents.ts'

export const useEd = (ed: Ed, t: Parameters<Ed['on']>[0]) => useSyncExternalStore((f) => ed.on(t, f), () => ed.ver(t))
/** Blocks that were just added open their own question ("which file?") by themselves. */
export const justMade = new Set<string>()
const once = (id: string) => justMade.delete(id)
/** Whether anything about a block may change. While somebody suggests, that is so for the blocks they are only suggesting to add. */
const free = (ed: Ed, n: Node) => !ed.o.offer || sugOf(n)?.ins?.by === S.me?.id

/* ---------- drawing them all ---------- */
const One = memo(({ ed, p }: { ed: Ed; p: any; v: number; /** What this person may do here. */ e: string }) => createElement(p.C, { ed, node: ed.shown(p.node), id: p.node.attrs.id, pos: p.pos, sel: p.sel, set: (a: any) => { const at = p.pos(); if (at < 0) return; ed.edit((tr) => { const n = tr.doc.nodeAt(at); if (!n) return false; tr.setNodeMarkup(at, null, { ...n.attrs, ...a }, n.marks); return true }) } }))
export function Portals({ ed }: { ed: Ed }) {
  useEd(ed, 'ports')
  const e = [ed.o.edit, ed.o.offer, ed.agreed].map(Number).join('')
  return <>{[...ed.portals.values()].map((p) => createPortal(<Safe><One ed={ed} p={p} v={p.v} e={e} /></Safe>, p.dom, p.key))}</>
}

/* ---------- shared pieces ---------- */
/** The grey box of a block that has nothing in it yet. */
export function Blank({ icon, text, onClick, open, busy }: { icon: ReactNode; text: string; onClick: (el: HTMLElement) => void; open?: boolean; busy?: boolean }) {
  const r = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open && r.current) { const t = setTimeout(() => r.current && onClick(r.current), 30); return () => clearTimeout(t) } }, [])
  return <button ref={r} className="blankb" data-go onClick={(e) => onClick(e.currentTarget)}>{busy ? <Spin /> : icon}<span>{text}</span></button>
}
export function LinkForm({ go, place, yes, note }: { go: (u: string) => void; place?: string; yes: string; note?: string }) {
  const [v, setV] = useState('')
  return <form className="pform" onSubmit={(e) => { e.preventDefault(); if (isUrl(v)) go(fullUrl(v)) }}><input className="inp" autoFocus dir="ltr" value={v} placeholder={place || 'https://'} onChange={(e) => setV(e.target.value)} onPaste={(e) => { const t = e.clipboardData.getData('text/plain').trim(); if (isUrl(t)) { e.preventDefault(); go(fullUrl(t)) } }} /><button className="btn main" disabled={!isUrl(v)}>{yes}</button>{note && <small className="dim ctr">{note}</small>}</form>
}
function Caption({ v, set, edit, show }: { v: string; set: (s: string) => void; edit: boolean; show: boolean }) {
  const [t, setT] = useState(v)
  useEffect(() => setT(v), [v])
  if (!v && !(show && edit)) return null
  return <figcaption>{edit ? <Grow value={t} placeholder={L('اكتب شرح', 'Write a caption')} onChange={(e: any) => setT(e.target.value.replace(/\n/g, ' '))} onBlur={() => t !== v && set(t)} onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() } }} autoFocus={show && !v} /> : <span dir="auto">{v}</span>}</figcaption>
}
const comment = (ed: Ed, id: string) => { import('../comments.tsx').then((m) => m.newThread(ed, { block: id })) }
const kill = (ed: Ed, id: string): Item => ({ text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: () => ed.remove([id]) })

/* ---------- pictures, video, sound and files ---------- */
const MI: Record<string, [ReactNode, string, string]> = { image: [<ImageI size={19} />, 'ضيف صورة', 'Add an image'], video: [<Video size={19} />, 'ضيف فيديو', 'Add a video'], audio: [<Music size={19} />, 'ضيف ملف صوت', 'Add an audio file'], file: [<Upload size={19} />, 'ارفع ملف', 'Upload a file'], pdf: [<FileText size={19} />, 'ضيف ملف PDF', 'Add a PDF'] }
const ACC: Record<string, string> = { image: 'image/*', video: 'video/*', audio: 'audio/*', pdf: 'application/pdf', file: '' }
export function askMedia(ed: Ed, id: string, k: string, el: HTMLElement) {
  const up = async () => { const [f] = await pickFiles(ACC[k]); if (f) sendInto(ed, id, f) }
  if (k === 'file' || !ed.o.edit) { up(); return }
  pop(el, (close) => <MediaAsk k={k} up={() => { close(); up() }} drop={(f) => { close(); sendInto(ed, id, f) }} link={(u) => { close(); const e = k === 'video' && embedOf(u); if (e && e.kind) { ed.edit((tr) => { const f = find(tr.doc, id); if (f) tr.setNodeMarkup(f.pos, schema.nodes.embed, { id, url: u, kind: e.kind, sug: stays(f.node) }) }) } else ed.attrs(id, { src: u, k: mediaOf(u) || k, name: decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() || '') }) }} />, { w: 360, side: 'bottom' })
}
function MediaAsk({ k, up, link, drop }: { k: string; up: () => void; link: (u: string) => void; drop: (f: File) => void }) {
  const [t, setT] = useState<'u' | 'l'>('u')
  return <div onPaste={(e) => { const f = [...e.clipboardData.files][0]; if (f) { e.preventDefault(); drop(f) } }}><div className="mtabs"><button className={cx(t === 'u' && 'on')} onClick={() => setT('u')}>{L('رفع', 'Upload')}</button><button className={cx(t === 'l' && 'on')} onClick={() => setT('l')}>{L('لينك', 'Link')}</button></div>
    {t === 'u' ? <div className="updrop low" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) drop(f) }}><button className="btn main wide" onClick={up}><Upload size={16} />{L('اختار ملف من جهازك', 'Choose a file')}</button><small>{L('أو اسحبه هنا، أو الصقه', 'Or drop it here, or paste it')}</small></div>
      : <LinkForm go={link} yes={k === 'image' ? L('حط الصورة', 'Embed image') : L('حط اللينك', 'Embed link')} note={k === 'video' ? L('شغال مع يوتيوب وفيميو وغيرهم', 'Works with YouTube, Vimeo and more') : undefined} />}</div>
}
function Media({ ed, node, id, set, sel }: BP) {
  useEd(ed, 'ups')
  const a = node.attrs, up = ed.ups.get(id), edit = ed.o.edit
  const [cap, setCap] = useState(false)
  const box = useRef<HTMLElement>(null)
  const [w, setW] = useState<number | null>(null)
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [a.src])
  const src = up?.url || a.src
  if (!src && !up) { if (!edit) return null; const [i, ar, en] = MI[a.k] || MI.file; return <Blank icon={i} text={L(ar, en)} open={once(id)} onClick={(el) => askMedia(ed, id, a.k, el)} /> }
  const resize = (e: React.PointerEvent, left: boolean) => {
    e.preventDefault(); e.stopPropagation()
    const f = box.current!.querySelector('.md-in') as HTMLElement, w0 = f.offsetWidth, max = box.current!.offsetWidth
    const k = a.al === 'left' || a.al === 'right' ? 1 : 2
    let now = w0
    drag(e, (dx) => { now = Math.round(Math.max(80, Math.min(max, w0 + (left ? -dx : dx) * k))); setW(now) }, (moved) => { setW(null); if (moved) set({ w: now >= max - 6 ? null : now }) }, 1)
  }
  const more: Item[] = [
    { text: L('بدّل الملف', 'Replace'), icon: <RefreshCw />, off: !edit, f: () => setTimeout(() => askMedia(ed, id, a.k, box.current!)) },
    { text: a.cap || cap ? L('غيّر الشرح', 'Edit caption') : L('ضيف شرح', 'Add caption'), icon: <Captions />, off: !edit, f: () => { setCap(true); setTimeout(() => box.current?.querySelector('textarea')?.focus(), 30) } },
    ...(a.k === 'image' ? [{ text: L('وصف للصورة لقارئ الشاشة', 'Alt text'), icon: <Eye />, off: !edit, f: async () => { const { askText } = await import('../ui.tsx'); const v = await askText({ title: L('وصف الصورة', 'Alt text'), value: a.alt, text: L('بيتقري للناس اللي مابتشوفش الصورة.', 'Read out to people who cannot see the image.') }); if (v != null) set({ alt: v }) } }] : []),
    { sep: true },
    { text: L('افتح الأصل', 'View original'), icon: <ExternalLink />, f: () => { window.open(a.src, '_blank', 'noopener') } },
    { text: L('نزّله', 'Download'), icon: <Download />, f: () => dl(a.src) },
    { text: L('انسخ لينك الملف', 'Copy file link'), icon: <Link2 />, f: () => { copyText(new URL(a.src, location.href).href) } },
    ...(edit ? [{ sep: true }, kill(ed, id)] : []),
  ]
  const tools = !up && <div className="b-tools">{ed.o.comment && <Ib tip={L('علّق', 'Comment')} onClick={() => comment(ed, id)}><MessageSquare size={15} /></Ib>}
    {edit && ['image', 'video'].includes(a.k) && <Ib tip={L('مكانه في الصفحة', 'Alignment')} onClick={(e: any) => menu(e.currentTarget, [['left', L('شمال', 'Left'), <AlignLeft />], [null, L('في النص', 'Centre'), <AlignCenter />], ['right', L('يمين', 'Right'), <AlignRight />]].map(([v, t, i]) => ({ text: t as string, icon: i as any, on: (a.al || null) === v, f: () => set({ al: v }) })), { w: 170 })}>{a.al === 'left' ? <AlignLeft size={15} /> : a.al === 'right' ? <AlignRight size={15} /> : <AlignCenter size={15} />}</Ib>}
    {a.k === 'image' && <Ib tip={L('كبّر الصورة', 'Full screen')} onClick={() => gallery(ed, id)}><Maximize2 size={15} /></Ib>}
    <Ib tip={L('نزّله', 'Download')} onClick={() => dl(a.src)}><Download size={15} /></Ib>
    <Ib tip={L('خيارات', 'More')} onClick={(e: any) => menu(e.currentTarget, more, { w: 230 })}><MoreHorizontal size={15} /></Ib></div>
  const bar = up && <span className="up-bar"><i style={{ width: Math.round(up.p * 100) + '%' }} /></span>
  if (a.k === 'image' || a.k === 'video') return (
    <figure ref={box} className="md" data-al={a.al || 'center'}>
      <div className="md-in" style={{ width: w ?? a.w ?? undefined }}>
        {bad ? <div className="blankb still"><ImageI size={19} /><span>{L('الصورة دي مش راضية تفتح', 'This image could not be loaded')}</span></div> : a.k === 'image' ? <img src={src} alt={a.alt || a.cap || ''} draggable={false} onError={() => setBad(true)} onDoubleClick={() => gallery(ed, id)} onClick={() => { if (!edit) gallery(ed, id) }} /> : <video src={src} controls playsInline preload="metadata" />}
        {bar}{tools}
        {edit && !up && <><i className="rs s" onPointerDown={(e) => resize(e, !rtl())} /><i className="rs e" onPointerDown={(e) => resize(e, rtl())} /></>}
      </div>
      <Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} />
    </figure>)
  if (a.k === 'audio') return <figure ref={box} className="md aud"><div className="aud-in"><audio src={src} controls preload="metadata" />{bar}{tools}</div><Caption v={a.cap || a.name} set={(c) => set({ cap: c })} edit={edit} show={cap} /></figure>
  if (a.k === 'pdf' && a.src) return <figure ref={box} className="md pdf"><Framed src={a.src} h={a.w && a.w > 200 ? a.w : 620} setH={edit ? (h) => set({ w: h }) : undefined} />{tools}<Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} /></figure>
  return <figure ref={box} className="md fl"><a className="filerow" href={a.src ? a.src + '?dl' : undefined} onClick={(e) => { if (!a.src) e.preventDefault() }}><FileText size={20} /><b className="ell" dir="auto">{a.name ? fname(a.name) : L('ملف', 'File')}</b><small>{a.size ? size(a.size) : ''}</small>{bar}</a>{tools}<Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} /></figure>
}
export const dl = (src: string) => { const a = document.createElement('a'); a.href = src.startsWith('/f/') ? src + '?dl' : src; a.download = ''; a.target = '_blank'; a.rel = 'noopener'; a.click() }
/** A frame people can make taller or shorter by pulling its lower edge. */
function Framed({ src, r, h, setH, sandbox = true, title }: { src: string; r?: number; h?: number; setH?: (h: number) => void; sandbox?: boolean; title?: string }) {
  const [now, setNow] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const hh = now ?? h
  return <div ref={box} className="framed" style={hh ? { height: hh } : { aspectRatio: String(r || 16 / 9) }}><iframe src={src} title={title || 'embed'} loading="lazy" allow="fullscreen; clipboard-write; encrypted-media; picture-in-picture; autoplay" referrerPolicy="strict-origin-when-cross-origin" {...(sandbox && !src.startsWith('/f/') ? { sandbox: 'allow-scripts allow-same-origin allow-popups allow-forms allow-presentation allow-popups-to-escape-sandbox' } : {})} style={now != null ? { pointerEvents: 'none' } : undefined} />
    {setH && <i className="rs b" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); const h0 = box.current!.offsetHeight; let v = h0; drag(e, (_x, dy) => { v = Math.round(Math.max(100, h0 + dy)); setNow(v) }, (m) => { if (m) setH(v); setNow(null) }, 1) }} />}</div>
}
/** Pictures of the page one after the other, full screen. */
export function gallery(ed: Ed, id: string) {
  const l: { id: string; src: string; cap: string }[] = []
  ed.state.doc.descendants((n) => { if (n.type.name === 'media' && n.attrs.k === 'image' && n.attrs.src) l.push({ id: n.attrs.id, src: n.attrs.src, cap: n.attrs.cap }); return !n.isTextblock })
  lightbox(l, Math.max(0, l.findIndex((x) => x.id === id)))
}
export function lightbox(l: { src: string; cap?: string }[], at = 0) { if (l.length) modal((close) => <Light l={l} at={at} close={close} />, { cls: 'light' }) }
function Light({ l, at, close }: { l: { src: string; cap?: string }[]; at: number; close: () => void }) {
  const [i, setI] = useState(at)
  const go = (d: number) => setI((n) => (n + d + l.length) % l.length)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(rtl() ? -1 : 1); if (e.key === 'ArrowLeft') go(rtl() ? 1 : -1) }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  return <div className="light-in" onClick={(e) => { if (e.target === e.currentTarget) close() }}><img src={l[i].src} alt={l[i].cap || ''} />{l[i].cap && <p dir="auto">{l[i].cap}</p>}<div className="light-b"><button onClick={() => dl(l[i].src)} aria-label={L('نزّل', 'Download')}><Download size={18} /></button><button onClick={close} aria-label={L('إغلاق', 'Close')}><X size={18} /></button></div>{l.length > 1 && <><button className="light-n p" onClick={() => go(-1)} aria-label={L('اللي فاتت', 'Previous')}>{rtl() ? <ChevronRight /> : <ChevronLeft />}</button><button className="light-n n" onClick={() => go(1)} aria-label={L('اللي بعدها', 'Next')}>{rtl() ? <ChevronLeft /> : <ChevronRight />}</button><small>{i + 1} / {l.length}</small></>}</div>
}

/* ---------- links as cards, and other sites inside the page ---------- */
const asked = new Set<string>()
function Bookmark({ ed, node, id, set }: BP) {
  const a = node.attrs, edit = ed.o.edit
  const [busy, setBusy] = useState(false)
  const [cap, setCap] = useState(false)
  const may = edit && free(ed, node)
  useEffect(() => { if (!a.url || a.title || !may || asked.has(id + a.url)) return; asked.add(id + a.url); setBusy(true); call('link.meta', { url: a.url }).then((m) => { if (!ed.dead) set({ title: m.title || new URL(a.url).hostname, desc: m.desc || '', img: m.img || '', fav: m.fav || '' }) }).catch(() => { if (!ed.dead) set({ title: a.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] }) }).finally(() => setBusy(false)) }, [a.url, may])
  if (!a.url) return edit ? <Blank icon={<Link2 size={19} />} text={L('ضيف لينك موقع', 'Add a web bookmark')} open={once(id)} onClick={(el) => pop(el, (close) => <LinkForm yes={L('اعمل كارت للينك', 'Create bookmark')} go={(url) => { close(); set({ url }) }} />, { w: 360, side: 'bottom' })} /> : null
  const items: Item[] = [{ text: L('شرح', 'Caption'), icon: <Captions />, f: () => setCap(true) }, { text: L('حدّث البيانات', 'Refresh details'), icon: <RefreshCw />, off: !may, f: () => { asked.delete(id + a.url); set({ title: '', desc: '', img: '', fav: '' }) } }, { text: L('حوّله لعرض مباشر', 'Turn into embed'), icon: <PanelTop />, f: () => ed.edit((tr) => { const f = find(tr.doc, id); if (f) tr.setNodeMarkup(f.pos, schema.nodes.embed, { id, url: a.url, kind: embedOf(a.url).kind, cap: a.cap, sug: stays(f.node) }) }) }, { text: L('انسخ اللينك', 'Copy link'), icon: <Copy />, f: () => { copyText(a.url) } }, { sep: true }, kill(ed, id)]
  return <figure className="md bm"><a className="bmk" href={safeLink(a.url)} target="_blank" rel="noopener noreferrer"><span className="bmk-t"><b className="ell" dir="auto">{a.title || (busy ? L('بنجيب البيانات', 'Loading details') : a.url)}</b>{a.desc && <span className="bmk-d" dir="auto">{a.desc}</span>}<span className="bmk-u" dir="ltr">{a.fav && <img src={a.fav} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<span className="ell">{a.url}</span></span></span>{a.img && <img className="bmk-i" src={a.img} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}</a>
    {edit && <div className="b-tools"><Ib tip={L('خيارات', 'More')} onClick={(e: any) => menu(e.currentTarget, items, { w: 210 })}><MoreHorizontal size={15} /></Ib></div>}<Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} /></figure>
}
function Embed({ ed, node, id, set }: BP) {
  const a = node.attrs, edit = ed.o.edit
  const [cap, setCap] = useState(false)
  if (!a.url) return edit ? <Blank icon={<Code size={19} />} text={a.kind && NAMES[a.kind] ? L(`ضيف لينك ${NAMES[a.kind]}`, `Embed ${NAMES[a.kind]}`) : L('اعرض أي موقع هنا: خرايط، فيجما، يوتيوب', 'Embed anything: maps, Figma, YouTube')} open={once(id)} onClick={(el) => pop(el, (close) => <LinkForm yes={L('اعرضه هنا', 'Embed link')} note={L('PDF، خرايط جوجل، جوجل درايف، يوتيوب وغيرهم', 'PDFs, Google Drive, Google Maps, YouTube and more')} go={(url) => { close(); const k = mediaOf(url); if (k) ed.edit((tr) => { const f = find(tr.doc, id); if (f) tr.setNodeMarkup(f.pos, schema.nodes.media, { id, k, src: url, name: url.split('/').pop(), sug: stays(f.node) }) }); else set({ url, kind: embedOf(url).kind }) }} />, { w: 360, side: 'bottom' })} /> : null
  const e = embedOf(a.url)
  return <figure className="md emb"><Framed src={e.src} r={e.r} h={a.h || e.h} setH={edit ? (h) => set({ h }) : undefined} title={NAMES[e.kind] || a.url} />
    <div className="b-tools">{ed.o.comment && <Ib tip={L('علّق', 'Comment')} onClick={() => comment(ed, id)}><MessageSquare size={15} /></Ib>}<Ib tip={L('افتح الأصل', 'Open original')} onClick={() => window.open(safeLink(a.url), '_blank', 'noopener')}><ExternalLink size={15} /></Ib>{edit && <Ib tip={L('خيارات', 'More')} onClick={(ev: any) => menu(ev.currentTarget, [{ text: L('شرح', 'Caption'), icon: <Captions />, f: () => setCap(true) }, { text: L('حوّله لكارت لينك', 'Turn into bookmark'), icon: <Link2 />, f: () => ed.edit((tr) => { const f = find(tr.doc, id); if (f) tr.setNodeMarkup(f.pos, schema.nodes.bookmark, { id, url: a.url, cap: a.cap, sug: stays(f.node) }) }) }, { text: L('انسخ اللينك', 'Copy link'), icon: <Copy />, f: () => { copyText(a.url) } }, { sep: true }, kill(ed, id)], { w: 210 })}><MoreHorizontal size={15} /></Ib>}</div>
    <Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} /></figure>
}

/* ---------- formulas ---------- */
let kx: any = null
let kxP: Promise<any> | null = null
export function useKatex() { const [, r] = useState(0); useEffect(() => { if (!kx) (kxP ||= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => (kx = (m as any).default || m))).then(() => r(1)) }, []); return kx }
export const texHtml = (k: any, tex: string, big: boolean) => { try { return k.renderToString(tex, { displayMode: big, throwOnError: false, output: 'html', strict: false }) } catch { return '' } }
export function TexEdit({ v, set, close }: { v: string; set: (s: string) => void; close: () => void }) {
  const [t, setT] = useState(v)
  return <form className="texed" onSubmit={(e) => { e.preventDefault(); set(t); close() }}><textarea autoFocus dir="ltr" rows={3} value={t} placeholder={'E = mc^2'} onChange={(e) => { setT(e.target.value) }} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); set(t); close() } }} /><button className="btn main sm">{L('تم', 'Done')}</button></form>
}
function MathB({ ed, node, id, set }: BP) {
  const k = useKatex(), tex = node.attrs.tex
  const r = useRef<HTMLButtonElement>(null)
  const open = () => { if (ed.o.edit) pop(r.current, (close) => <TexEdit v={tex} set={(t) => set({ tex: t })} close={close} />, { w: 420, side: 'bottom' }) }
  useEffect(() => { if (once(id)) setTimeout(open, 30) }, [])
  return <button ref={r} className={cx('mathb', !tex && 'blankb')} data-go onClick={open} dir="ltr">{tex ? (k ? <span dangerouslySetInnerHTML={{ __html: texHtml(k, tex, true) }} /> : tex) : <><span>√x</span><span>{L('ضيف معادلة', 'Add an equation')}</span></>}</button>
}
function MathI({ ed, node, set }: BP) {
  const k = useKatex(), tex = node.attrs.tex
  return <span className={cx('mathi', !tex && 'ph')} dir="ltr" data-go onClick={(e) => { if (ed.o.edit) pop(e.currentTarget, (close) => <TexEdit v={tex} set={(t) => set({ tex: t })} close={close} />, { w: 340, side: 'bottom' }) }}>{tex ? (k ? <span dangerouslySetInnerHTML={{ __html: texHtml(k, tex, false) }} /> : tex) : L('معادلة', 'equation')}</span>
}

/* ---------- contents list, path, and pages inside pages ---------- */
/** The headings as this person reads them: without what is suggested for those who only read, and with it for others. */
export function headings(ed: Ed): { id: string; l: number; text: string }[] {
  const o: { id: string; l: number; text: string }[] = [], doc = ed.state.doc
  ;(waits(doc) ? resolve(doc, () => (ed.agreed ? 'no' : 'yes')) : doc).descendants((n) => { if (n.type.name === 'blk' && /^h\d$/.test(n.attrs.t)) { const t = plain(lineOf(n).toJSON().content || []); if (t.trim()) o.push({ id: n.attrs.id, l: +n.attrs.t[1], text: t }) } return !n.isTextblock })
  const min = Math.min(...o.map((x) => x.l), 4)
  return o.map((x) => ({ ...x, l: x.l - min }))
}
export function jump(ed: Ed, id: string) {
  const f = find(ed.state.doc, id)
  if (!f) return false
  // Opens whatever hides the block first.
  const $p = ed.state.doc.resolve(f.pos)
  for (let d = 1; d <= $p.depth; d++) { const n = $p.node(d); if (n.type.name === 'blk') ed.fold(n.attrs.id, true); if (n.type.name === 'tabs') openTab(ed, n.attrs.id, $p.index(d)) }
  const e = ed.el(id)
  if (!e) return false
  e.scrollIntoView({ block: 'start', behavior: 'smooth' })
  e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash')
  setTimeout(() => e.classList.remove('flash'), 1800)
  return true
}
function Toc({ ed, node }: BP) {
  useEd(ed, 'doc')
  const l = headings(ed)
  const c = node.attrs.c
  return <nav className={cx('tocb', c && (c.endsWith('_background') ? 'bg-' + c.slice(0, -11) : 'fg-' + c))}>{l.length ? l.map((x) => <a key={x.id} dir="auto" href={'#' + x.id} style={{ marginInlineStart: x.l * 22 }} onClick={(e) => { e.preventDefault(); jump(ed, x.id) }}>{x.text}</a>) : <span className="dim">{L('العناوين اللي في الصفحة هتظهر هنا', 'Headings on this page will show here')}</span>}</nav>
}
export function pathOf(id: string): { id: string; title: string; icon?: any; kind?: string }[] { const o: any[] = []; let p = refOf(id); for (let n = 0; p && n < 20; n++) { o.unshift(p); p = p.parent ? refOf(p.parent) : undefined } return o.filter((x) => !x.none) }
function CrumbsB({ ed }: BP) {
  useT('page:' + ed.id); useT('refs')
  return <nav className="crumbs in">{pathOf(ed.id).map((p, i) => <span key={p.id} className="row">{i > 0 && <span className="sep">/</span>}<button onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} kind={p.kind} s={16} /><span className="ell" dir="auto">{p.title || UNTITLED()}</span></button></span>)}</nav>
}
function PageB({ ed, node, id }: BP) {
  const { pid, link } = node.attrs
  useT('page:' + pid)
  const p = pid ? refOf(pid) : undefined
  if (!pid) return <Blank icon={<Link2 size={19} />} text={L('اختار صفحة', 'Choose a page')} open={once(id)} onClick={async (el) => { const { PagePick } = await import('../pickers.tsx'); pop(el, (close) => <PagePick close={close} pick={(x) => ed.attrs(id, { pid: x.id, link: true })} />, { w: 340 }) }} />
  const gone = p?.none || (p as any)?.trashed
  const items = () => [...(link || gone ? [] : pageItems(pid, ed.el(id)!)), ...(link ? [{ text: L('انسخ اللينك', 'Copy link'), icon: <Copy />, f: () => { copyLink(pid) } }, ...(ed.o.edit ? [kill(ed, id)] : [])] : gone && ed.o.edit ? [kill(ed, id)] : [])] as Item[]
  return <div className={cx('pageb', gone && 'gone')} data-go role="link" tabIndex={-1} dir="auto" onClick={(e) => { if (!gone) openPage(pid, e) }} onAuxClick={(e) => { if (e.button === 1 && !gone) { e.preventDefault(); openPage(pid, e) } }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); menu({ x: e.clientX, y: e.clientY }, items(), { w: 230 }) }}>
    <span className="pageb-i"><PIcon icon={p?.icon} kind={p?.kind} s={20} empty={!(p as any)?.kids} />{link && <ArrowUpRight size={11} className="ln" />}</span><span className="pageb-t">{!p ? '…' : p.none ? L('صفحة مش متاحة ليك', 'A page you cannot open') : p.title || UNTITLED()}</span>{(p as any)?.trashed && <small className="dim">{L('في المهملات', 'In trash')}</small>}</div>
}

/* ---------- people, pages and dates inside a sentence ---------- */
function Mention({ ed, node, set }: BP) {
  const a = node.attrs
  if (a.k === 'user') return <UserM id={a.id} text={a.text} />
  if (a.k === 'date') return <DateM d={a.d} text={a.text} edit={ed.o.edit} set={(d) => set({ d, text: fmtDate(d, env().now, lang) })} />
  return <PageM id={a.id} text={a.text} />
}
function UserM({ id, text }: { id: string; text: string }) { useT('team'); const p = person(id); return <button className={cx('ment', id === S.me?.id && 'me')} tabIndex={-1} onClick={(e) => { if (p) pop(e.currentTarget, () => <PersonCard id={id} />, { w: 260 }) }}>@{p?.name || text || L('شخص', 'Someone')}</button> }
export function PersonCard({ id }: { id: string }) { const p = person(id); if (!p) return null; if (isBot(id)) return <BotCard id={id} />; return <div className="pcard"><Face id={id} s={48} tip={false} /><b>{p.name}</b><small className="dim">{p.email}</small></div> }
/** An agent somebody mentioned: what it does, whose it is, and a way to talk to it. */
function BotCard({ id }: { id: string }) {
  useT('team')
  const b = S.bots.get(id)
  return <div className="pcard is-bot"><Face id={id} s={48} tip={false} /><b><bdi>{nameOf(id)}</bdi></b>{b ? <>{b.about && <p dir="auto">{b.about}</p>}<small className="dim">{b.on ? L(`بيشتغل بصلاحيات ${iso(nameOf(b.by))}`, `Works with the access of ${iso(nameOf(b.by))}`) : L('متوقف دلوقتي', 'Switched off at the moment')}</small>
    <div className="row">{b.on && b.call && <button className="btn sm main" onClick={() => go('/ai?agent=' + encodeURIComponent(id))}><MessageSquare size={14} />{L('كلّمه', 'Talk to it')}</button>}<button className="btn sm" onClick={() => go(agentPath(id))}>{L('صفحته', 'Its page')}</button></div></> : <small className="dim">{L('مساعد خاص بحد تاني', 'An agent of somebody else')}</small>}</div>
}
export function PageM({ id, text, plain: pl }: { id: string; text?: string; plain?: boolean }) {
  useT('page:' + id)
  const p = refOf(id)
  const off = p?.none || (p as any)?.trashed
  return <a className={cx('pment', off && 'gone')} href={'/p/' + id} tabIndex={-1} onClick={(e) => { e.preventDefault(); if (!off && !pl) openPage(id, e) }}><PIcon icon={p?.icon} kind={p?.kind} s={17} /><span dir="auto">{!p ? text || '…' : p.none ? text || L('صفحة مش متاحة', 'Page not available') : p.title || UNTITLED()}</span></a>
}
function DateM({ d, text, edit, set }: { d: DateVal | null; text: string; edit: boolean; set: (d: DateVal) => void }) {
  useT('minute')
  const e = env()
  const at = d ? parseWall(d.s) : null
  const late = !!d?.rem && at != null && at < e.now, soon = !!d?.rem && at != null && startOfDay(at) - startOfDay(e.now) <= 864e5
  return <button className={cx('dment', late ? 'late' : soon && 'soon')} tabIndex={-1} onClick={(ev) => { if (edit) pop(ev.currentTarget, (close) => <DatePick value={d} set={(v) => v && set(v)} close={close} clear={false} />) }}><span className="at">@</span><bdi>{d ? fmtDate(d, e.now, lang) : text}</bdi>{d?.rem && <Bell size={13} />}</button>
}

/* ---------- buttons ---------- */
function ButtonB({ ed, node, id, set }: BP) {
  const a = node.attrs
  const [busy, setBusy] = useState(false)
  const r = useRef<HTMLDivElement>(null)
  const settings = () => import('../db/acts.tsx').then((m) => m.buttonWin({ label: a.label, icon: a.icon, c: a.c, acts: a.acts, page: ed.id }, (v) => set(v)))
  useEffect(() => { if (once(id)) settings() }, [])
  const run = async () => { if (!a.acts?.length) { if (ed.o.edit && !ed.o.offer) settings(); return } setBusy(true); await (await import('../db/cells.tsx')).runActs(a.acts, { page: ed.id, block: id }); setBusy(false) }
  return <div className="btnb" ref={r}><button className={cx('btn line c-' + (a.c || 'default'), a.c && a.c !== 'default' && 'tint')} data-go disabled={busy} onClick={run}>{busy ? <Spin size={16} /> : a.icon ? <PIcon icon={a.icon} s={17} /> : <MousePointerClick size={16} />}<span dir="auto">{a.label || L('زرار جديد', 'New button')}</span></button>{ed.o.edit && !ed.o.offer && <Ib className="b-set" tip={L('إعدادات الزرار', 'Edit button')} onClick={settings}><Settings2 size={15} /></Ib>}</div>
}

/* ---------- one block shown in several places ---------- */
function Synced({ ed, node, id }: BP) {
  const sid = node.attrs.sid
  const [n, setN] = useState<any[] | null>(null)
  const [B, setB] = useState<any>(null)
  useEffect(() => { import('./body.tsx').then((m) => setB(() => m.Body)) }, [])
  // A block inside itself would never end.
  let up: Ed | null | undefined = ed, loop = false
  while (up) { if (up.id === sid) loop = true; up = up.o.nested }
  if (!sid || loop) return <div className="broken"><bdi>{L('البلوك المتزامن ده ماينفعش يتعرض هنا.', 'This synced block cannot be shown here.')}</bdi></div>
  const unsync = async () => { const j = await tryIt(call('page.body', { id: sid })); if (!j) return; ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; tr.replaceWith(f.pos, f.pos + f.node.nodeSize, fromJ(j.content || []).map(freshNode)); return true }) }
  const copy = async () => { const { copySynced } = await import('./menus.tsx'); copySynced(sid) }
  return <div className="syncb" data-live><div className="sync-t"><button className="btn sm" onClick={copy}><Copy size={14} />{L('انسخ وزامن', 'Copy and sync')}</button><button className="btn sm" onClick={(e) => { const el = e.currentTarget; call('page.places', { id: sid }).then((l) => { setN(l); menu(el, l.length ? l.map((p: any) => ({ text: p.title || UNTITLED(), icon: <PIcon icon={p.icon} kind={p.kind} />, f: () => openPage(p.id) })) : [{ text: L('هنا بس', 'Only here'), off: true }], { w: 260 }) }).catch(oops) }}><bdi>{n ? L(`في ${n.length} مكان`, `${n.length} places`) : L('موجود فين؟', 'Where else?')}</bdi></button>{ed.o.edit && !ed.o.offer && <Ib tip={L('فك المزامنة', 'Unsync')} onClick={unsync}><Unlink size={14} /></Ib>}</div>
    {B ? <B id={sid} edit={ed.o.edit && !ed.o.offer} comment={false} nested={ed} dir={ed.o.dir} /> : <Spin />}</div>
}

/* ---------- code ---------- */
let mm: any = null, mn = 0
function Mermaid({ code }: { code: string }) {
  const [h, setH] = useState<{ svg?: string; err?: string }>({})
  useT('look')
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => {
      if (!code.trim()) { setH({}); return }
      try { mm ||= (await import('mermaid')).default; const { isDark } = await import('../look.ts'); mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark() ? 'dark' : 'neutral', fontFamily: 'inherit' }); const r = await mm.render('mm' + ++mn, code); if (live) setH({ svg: r.svg }) } catch (e: any) { document.getElementById('dmm' + mn)?.remove(); if (live) setH({ err: String(e?.message || e).split('\n')[0] }) }
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [code])
  return h.err ? <div className="broken" dir="ltr">{h.err}</div> : h.svg ? <div className="mmd" dangerouslySetInnerHTML={{ __html: h.svg }} /> : <div className="mmd dim">{code.trim() ? <Spin /> : L('اكتب الرسم في الكود، زي: graph TD; A-->B', 'Write a diagram, for example: graph TD; A-->B')}</div>
}
function LiveHtml({ ed, id, code }: { ed: Ed; id: string; code: string }) {
  // Someone's own HTML runs from a separate address with no access to the app.
  const [v, setV] = useState(0)
  useEffect(() => { const t = setTimeout(() => setV((n) => n + 1), 1600); return () => clearTimeout(t) }, [code])
  return <Framed src={`/x/${ed.id}/${id}?v=${v}`} h={340} sandbox={false} title="HTML" />
}
function CodeHead({ ed, node, id, set }: BP) {
  const a = node.attrs, edit = ed.o.edit
  const live = runs(node)
  const [cap, setCap] = useState(false)
  const text = node.textContent
  const shown = useDefer(text)
  // Someone who can only read sees what the code makes, not the tools around it.
  const bare = !edit && live && a.view === 'preview'
  return <>{!bare && <div className="code-t"><button className="lang" onClick={(e) => { if (edit) menu(e.currentTarget, LANGS.map(([k, t]) => ({ id: k, text: k === 'plain' ? L('نص عادي', 'Plain text') : t, find: k, on: a.lang === k, f: () => { set({ lang: k, ...(k === 'mermaid' ? { view: 'split' } : {}) }); try { localStorage.setItem('dt:lang', k) } catch { /* private window */ } } })), { search: L('ابحث عن لغة', 'Search languages'), w: 220 }) }}>{LANGS.find(([k]) => k === a.lang)?.[1] || a.lang}{edit && <ChevronDown size={13} />}</button><span className="sp" />{a.lang === 'html' && !live && a.view !== 'code' && <small className="dim">{L('هيشتغل بعد الموافقة', 'Runs once it is accepted')}</small>}
    {live && edit && <Ib tip={L('طريقة العرض', 'View')} onClick={(e: any) => menu(e.currentTarget, ([['code', L('الكود', 'Code')], ['preview', L('النتيجة', 'Preview')], ['split', L('الاتنين', 'Split')]] as const).map(([k, t]) => ({ text: t, icon: k === 'code' ? <Code /> : k === 'preview' ? <Eye /> : <SquareSplitVertical />, on: a.view === k, f: () => set({ view: k }) })), { w: 170 })}>{a.view === 'preview' ? <Eye size={15} /> : a.view === 'split' ? <SquareSplitVertical size={15} /> : <Code size={15} />}</Ib>}
    <Ib tip={L('انسخ الكود', 'Copy code')} onClick={async () => { if (await copyText(text)) toast(L('الكود اتنسخ', 'Code copied')) }}><Copy size={15} /></Ib>
    {edit && <Ib tip={L('خيارات', 'More')} onClick={(e: any) => menu(e.currentTarget, [{ text: L('لف السطور الطويلة', 'Wrap long lines'), icon: <WrapText />, sw: a.wrap, f: () => set({ wrap: !a.wrap }) }, { text: L('شرح', 'Caption'), icon: <Captions />, f: () => setCap(true) }, { sep: true }, kill(ed, id)], { w: 220 })}><MoreHorizontal size={15} /></Ib>}</div>}
    {live && a.view !== 'code' && (a.lang === 'mermaid' ? <Mermaid code={shown} /> : <LiveHtml ed={ed} id={id} code={shown} />)}
    {(a.cap || cap) && <div className="code-c" dir="auto"><Caption v={a.cap} set={(c) => set({ cap: c })} edit={edit} show={cap} /></div>}</>
}
function useDefer<T>(v: T, ms = 400): T { const [s, setS] = useState(v); useEffect(() => { const t = setTimeout(() => setS(v), ms); return () => clearTimeout(t) }, [v]); return s }

/* ---------- tabs ---------- */
function TabsHead({ ed, node, id }: BP) {
  useEd(ed, 'state')
  const at = Math.min(tabAt.get(id) || 0, node.childCount - 1), edit = ed.o.edit
  const [name, setName] = useState(-1)
  const setTab = (i: number, a: any) => ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; let p = f.pos + 1; for (let k = 0; k < i; k++) p += f.node.child(k).nodeSize; tr.setNodeMarkup(p, null, { ...f.node.child(i).attrs, ...a }); return true })
  const add = () => { ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; tr.insert(f.pos + f.node.nodeSize - 1, schema.nodes.tab.create({ label: L(`تاب ${node.childCount + 1}`, `Tab ${node.childCount + 1}`) }, newBlk())); return true }); openTab(ed, id, node.childCount); setName(node.childCount) }
  const swapT = (i: number, d: number) => { ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; const l: any[] = []; f.node.forEach((c) => { l.push(c) }); const [x] = l.splice(i, 1); l.splice(i + d, 0, x); tr.replaceWith(f.pos + 1, f.pos + f.node.nodeSize - 1, l); return true }); openTab(ed, id, i + d) }
  const drop = (i: number) => { if (node.childCount === 1) { ed.remove([id]); return } ed.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; let p = f.pos + 1; for (let k = 0; k < i; k++) p += f.node.child(k).nodeSize; tr.delete(p, p + f.node.child(i).nodeSize); return true }); openTab(ed, id, Math.max(0, i - 1)) }
  const tabs: any[] = []
  node.forEach((c, _o, i) => { tabs.push([c.attrs, i]) })
  const opts = (i: number, el: any) => menu(el, [...(!free(ed, node) ? [] : [{ text: L('غيّر الاسم', 'Rename'), icon: <Pencil />, f: () => setName(i) }, { text: L('أيقونة', 'Icon'), icon: <ImageI />, f: () => setTimeout(() => pickIcon(el, (icon) => setTab(i, { icon }))) }]), { text: L('قدّمه', 'Move earlier'), icon: rtl() ? <ArrowRight /> : <ArrowLeft />, off: !i, f: () => swapT(i, -1) }, { text: L('أخّره', 'Move later'), icon: rtl() ? <ArrowLeft /> : <ArrowRight />, off: i === tabs.length - 1, f: () => swapT(i, 1) }, { sep: true }, { text: L('امسح التاب', 'Delete tab'), icon: <Trash2 />, danger: true, f: () => drop(i) }], { w: 190 })
  return <div className="tabs-h" role="tablist">{tabs.map(([a, i]) => i === name ? <input key={i} className="inp sm" autoFocus defaultValue={a.label} dir="auto" onFocus={(e) => e.target.select()} onBlur={(e) => { setTab(i, { label: e.target.value }); setName(-1) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} /> : <button key={i} role="tab" aria-selected={i === at} className={cx(i === at && 'on')} onClick={(e) => { if (i === at && edit) opts(i, e.currentTarget); else openTab(ed, id, i) }} onContextMenu={(e) => { if (edit) { e.preventDefault(); opts(i, e.currentTarget) } }}>{a.icon && <PIcon icon={a.icon} s={16} />}<span dir="auto">{a.label || L('تاب', 'Tab')}</span></button>)}{edit && <Ib tip={L('تاب جديد', 'Add tab')} onClick={add}><Plus size={15} /></Ib>}</div>
}

/* ---------- simple tables ---------- */
function Grid({ ed, node, id, set, pos }: BP) {
  const r = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ r: number; c: number; row: DOMRect; col: DOMRect; box: DOMRect } | null>(null)
  const hold = useRef(false)
  const edit = ed.o.edit
  useEffect(() => {
    if (!edit) return
    const g = r.current!.closest('.gridb') as HTMLElement
    const mv = (e: PointerEvent) => {
      if (hold.current || (e.buttons && !touch)) return
      const td = (e.target as Element).closest('td') as HTMLTableCellElement | null
      if (!td || td.closest('.gridb') !== g) return
      const tr = td.parentElement as HTMLTableRowElement
      const row = [...tr.parentElement!.children].indexOf(tr)
      const map = TableMap.get(ed.state.doc.nodeAt(pos())!)
      let p = 0
      try { p = ed.view.posAtDOM(td, 0) - pos() - 2 } catch { return }
      const q = map.map.indexOf(p)
      const col = q >= 0 ? q % map.width : [...tr.children].indexOf(td)
      setAt({ r: row, c: col, row: tr.getBoundingClientRect(), col: td.getBoundingClientRect(), box: g.getBoundingClientRect() })
    }
    const out = () => { if (!hold.current) setAt(null) }
    if (touch) {
      // A finger has no hover: the handles come with a tap on a cell, and go with a tap elsewhere.
      const tap = (e: PointerEvent) => { if (g.contains(e.target as Element)) mv(e); else if (!(e.target as Element).closest?.('.pop, .phone-t')) setAt(null) }
      document.addEventListener('pointerdown', tap)
      return () => document.removeEventListener('pointerdown', tap)
    }
    g.addEventListener('pointermove', mv); g.addEventListener('pointerleave', out)
    return () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerleave', out) }
  }, [edit])
  // The strips that add a row or a column follow the table's own size, which may be less than the page's.
  useEffect(() => {
    const g = r.current!.closest('.gridb') as HTMLElement, t = g.querySelector('table')
    if (!edit || !t) return
    const o = new ResizeObserver(() => g.style.setProperty('--tw', t.offsetWidth + 2 + 'px'))
    o.observe(t)
    return () => o.disconnect()
  }, [edit])
  if (!edit) return <div ref={r} />
  const n = () => ed.state.doc.nodeAt(pos())!
  const cellPos = (row: number, col: number) => { const m = TableMap.get(n()); return pos() + 1 + m.map[Math.min(row, m.height - 1) * m.width + Math.min(col, m.width - 1)] }
  /** Puts the selection on a whole row or column, then runs a table command on it. */
  const on = (axis: 'r' | 'c', i: number, f?: any) => { const m = TableMap.get(n()); const a = axis === 'r' ? cellPos(i, 0) : cellPos(0, i), b = axis === 'r' ? cellPos(i, m.width - 1) : cellPos(m.height - 1, i); ed.stop(); ed.view.dispatch(ed.state.tr.setSelection(CellSelection.create(ed.state.doc, a, b) as any)); if (f) ed.run(f) }
  const m = TableMap.get(node)
  const mark = (axis: 'r' | 'c', i: number, a: any) => ed.edit((tr) => { const t = tr.doc.nodeAt(pos())!; const mp = TableMap.get(t); const seen = new Set<number>(); for (let k = 0; k < (axis === 'r' ? mp.width : mp.height); k++) { const c = mp.map[axis === 'r' ? i * mp.width + k : k * mp.width + i]; if (seen.has(c)) continue; seen.add(c); const q = pos() + 1 + c; tr.setNodeMarkup(q, null, { ...tr.doc.nodeAt(q)!.attrs, ...a }) } return true })
  const empty = (axis: 'r' | 'c', i: number) => ed.edit((tr) => { const t = tr.doc.nodeAt(pos())!; const mp = TableMap.get(t); const l = [...new Set(Array.from({ length: axis === 'r' ? mp.width : mp.height }, (_, k) => mp.map[axis === 'r' ? i * mp.width + k : k * mp.width + i]))].sort((a, b) => b - a); for (const c of l) { const q = pos() + 1 + c, x = tr.doc.nodeAt(q)!; tr.replaceWith(q + 1, q + x.nodeSize - 1, schema.nodes.line.create()) } return true })
  const dupRow = (i: number) => ed.edit((tr) => { const t = tr.doc.nodeAt(pos())!; let p = pos() + 1; for (let k = 0; k <= i; k++) p += t.child(k).nodeSize; tr.insert(p, t.child(i)); return true })
  const opts = (axis: 'r' | 'c', i: number, el: Element) => {
    hold.current = true
    on(axis, i)
    const row = axis === 'r'
    const last = row ? m.height - 1 : m.width - 1
    menu(el, [
      ...(i === 0 ? [{ text: row ? L('صف العناوين', 'Header row') : L('عمود العناوين', 'Header column'), sw: row ? node.attrs.head : node.attrs.hcol, f: () => { const t = n(); set(row ? { head: !t.attrs.head } : { hcol: !t.attrs.hcol }) } } as Item, { sep: true }] : []),
      ...(!free(ed, node) ? [] : [{ text: L('لون', 'Colour'), icon: <Paintbrush />, subW: 210, sub: () => <ColorSub now={null} set={(c) => mark(axis, i, { bg: c ? c.replace('_background', '') : null })} /> } as Item]),
      { text: row ? L('صف فوق', 'Insert above') : L('عمود قبله', 'Insert before'), icon: row ? <ArrowUp /> : rtl() ? <ArrowRight /> : <ArrowLeft />, f: () => on(axis, i, row ? addRowBefore : addColumnBefore) },
      { text: row ? L('صف تحت', 'Insert below') : L('عمود بعده', 'Insert after'), icon: row ? <ArrowDown /> : rtl() ? <ArrowLeft /> : <ArrowRight />, f: () => on(axis, i, row ? addRowAfter : addColumnAfter) },
      ...(row ? [{ text: L('اعمل نسخة', 'Duplicate'), icon: <Copy />, f: () => { dupRow(i) } } as Item] : []),
      { text: L('امسح اللي فيه', 'Clear contents'), icon: <Eraser />, f: () => { empty(axis, i) } },
      { sep: true },
      { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: () => { if (last === 0) ed.remove([id]); else on(axis, i, row ? deleteRow : deleteColumn) } },
    ], { w: 210, onClose: () => { hold.current = false } })
  }
  const move = (e: React.PointerEvent, axis: 'r' | 'c', i: number) => {
    if (e.button) return
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget
    const g = r.current!.closest('.gridb')!
    const flip = getComputedStyle(g).direction === 'rtl'
    let to = i
    hold.current = true
    const cells = axis === 'r' ? [...g.querySelectorAll('tbody > tr')] : [...(g.querySelector('tbody > tr')?.children || [])]
    drag(e, (_x, _y, ev) => { to = cells.findIndex((c) => { const b = c.getBoundingClientRect(); return axis === 'r' ? ev.clientY < b.bottom : flip ? ev.clientX > b.left : ev.clientX < b.right }); if (to < 0) to = cells.length - 1; cells.forEach((c, k) => c.classList.toggle('drop-' + axis, k === to && k !== i)) }, (moved) => {
      cells.forEach((c) => c.classList.remove('drop-' + axis))
      hold.current = false
      if (!moved) { opts(axis, i, el); return }
      if (to !== i) { on(axis, i); ed.run((axis === 'r' ? moveTableRow : moveTableColumn)({ from: i, to, pos: pos() + 1 } as any)) }
    })
  }
  const addEnd = (axis: 'r' | 'c') => { on(axis, axis === 'r' ? m.height - 1 : m.width - 1, axis === 'r' ? addRowAfter : addColumnAfter); ed.view.dispatch(caretIn(ed.state.tr, id)) }
  return <div ref={r} className="gt">
    {at && <><button className="gh c" style={{ left: at.col.left - at.box.left + at.col.width / 2 - 12, top: -9 }} onPointerDown={(e) => move(e, 'c', at.c)} aria-label={L('خيارات العمود', 'Column options')}><GripHorizontal size={14} /></button>
      <button className="gh r" style={{ top: at.row.top - at.box.top + at.row.height / 2 - 11, insetInlineStart: -9 }} onPointerDown={(e) => move(e, 'r', at.r)} aria-label={L('خيارات الصف', 'Row options')}><GripVertical size={14} /></button></>}
    <button className="ga c" onClick={() => addEnd('c')} data-tip={L('عمود جديد', 'Add a column')} aria-label={L('عمود جديد', 'Add a column')}><Plus size={14} /></button><button className="ga r" onClick={() => addEnd('r')} data-tip={L('صف جديد', 'Add a row')} aria-label={L('صف جديد', 'Add a row')}><Plus size={14} /></button></div>
}
export function ColorSub({ now, set }: { now: string | null; set: (c: string | null) => void }) { return <div className="menu">{[{ c: null, t: cname('default') }, ...colorItems(now, () => {}).filter((i) => i.id?.startsWith('b')).map((i) => ({ c: i.id!.slice(1) + '_background', t: i.text! }))].map((x) => <div key={x.t} className="mi" onClick={() => { set(x.c); import('../ui.tsx').then((m) => m.closePops()) }}><span className={cx('csq', x.c && 'bg-' + x.c.replace('_background', ''))} /><span className="mtx"><span>{x.t}</span></span></div>)}</div> }

/* ---------- databases ---------- */
function DbB({ ed, node, id }: BP) {
  const [D, setD] = useState<any>(null)
  useEffect(() => { import('../db/index.tsx').then((m) => setD(() => m.DbInline)) }, [])
  return D ? <D ed={ed} id={id} db={node.attrs.db} link={node.attrs.link} fresh={once(id)} /> : <div className="db-wait" />
}

Object.assign(VIEWS, { divider: () => <hr />, media: Media, bookmark: Bookmark, embed: Embed, math: MathB, imath: MathI, toc: Toc, crumbs: CrumbsB, page: PageB, db: DbB, button: ButtonB, synced: Synced, pre: CodeHead, tabs: TabsHead, table: Grid, mention: Mention, calloutIcon: ({ node }: BP) => <PIcon icon={node.attrs.icon} s={20} /> })
