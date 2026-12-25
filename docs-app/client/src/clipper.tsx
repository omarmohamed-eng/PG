// Keeping a page of the web: what to keep of it, a note, and where it goes.
// The same window opens inside the app, from the button in the bookmarks bar, and from the share menu of a phone.
import './css/clip.css'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookmarkCheck, Building2, Check, ChevronDown, CircleAlert, ClipboardPaste, ExternalLink, FileText, Globe, Image as Picture, Plus, X } from 'lucide-react'
import type { Icon, Prop } from '../../shared/types.ts'
import { atLeast } from '../../shared/types.ts'
import { B, bid, dirOf, docText, N, schema, T, type J } from '../../shared/schema.ts'
import { embedKind } from '../../shared/html2blocks.ts'
import { fmtDate } from '../../shared/dates.ts'
import { call } from './api.ts'
import { ago, count, errText, L, lang, rtl } from './i18n.ts'
import { isGuest, local, oops, refOf, S, setLocal, toast, tryIt, UNTITLED, untoast } from './store.ts'
import { cx, Grow, Ib, keys, meant, menu, modal, PIcon, pop, Seg, Spin, touch } from './ui.tsx'
import { DatePick, PeoplePick } from './pickers.tsx'
import { mySpot, pageSpot, placeOf, spaceSpot, wherePop, type Spot } from './actions.tsx'
import { openPage, pagePath, queryOf, R } from './route.ts'
import { switchWs } from './shell.tsx'
import { Box, fromText, OptPick, Val } from './db/cells.tsx'
import { PropIcon } from './db/types.tsx'
import { Body } from './editor/body.tsx'
import type { Ed } from './editor/ed.ts'
import { find, isText, kidsOf, lineOf } from './editor/pm.ts'
import { fullUrl, NAMES } from './editor/embeds.ts'
import { readPart, readWeb, type Web } from './readweb.ts'
import { ASKS, type Handed } from './clipcode.ts'

interface Had { id: string; title: string; icon: Icon; kind: string; ct: number }
interface Got { url: string; web: Web | null; part: J[]; file: { k: string; name: string } | null; why: string; had: Had[] }
/** How much of the page is kept. */
type Mode = 'all' | 'part' | 'file' | 'show' | 'link'
const ENOUGH = 80

const WHY: Record<string, [string, string]> = {
  closed: ['الموقع ده مش بيسمح لبرامج تانية تقراه. احفظ اللينك، أو افتح الصفحة ودوس زرار الحفظ اللي في شريط المفضلة.', 'This site does not let other programs read it. Save the link, or open the page and use the save button in your bookmarks bar.'],
  gone: ['الموقع بيقول إن الصفحة دي مش موجودة.', 'The site says this page does not exist.'],
  down: ['الموقع مش بيرد دلوقتي. تقدر تحفظ اللينك.', 'The site is not answering right now. You can save the link.'],
  big: ['الصفحة دي أكبر من اللي نقدر نقراه. تقدر تحفظ اللينك.', 'This page is larger than we can read. You can save the link.'],
  inside: ['العنوان ده جوه شبكة خاصة، فمش هنقدر نقراه. تقدر تحفظ اللينك.', 'This address is inside a private network, so we cannot read it. You can save the link.'],
  nowhere: ['مفيش موقع بالعنوان ده. راجعه وجرّب تاني.', 'There is no site at this address. Check it and try again.'],
}
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
/** A page of this very app needs no saving. */
const ours = (u: string) => { try { const x = new URL(u); return x.origin === location.origin ? /^\/p\/([0-9a-z]+)/.exec(x.pathname)?.[1] || '/' : null } catch { return null } }

/* ---------- the page behind the window ---------- */
/** Asks the page this window was opened from for itself. No answer means the address is read from here. */
function handed(url: string): Promise<Handed | null> {
  const w = window.opener as Window | null
  let from = ''
  try { from = new URL(url).origin } catch { /* nothing to ask */ }
  if (!w || !/^https?:/.test(from)) return Promise.resolve(null)
  return new Promise((ok) => {
    const end = (x: Handed | null) => { clearInterval(again); clearTimeout(stop); removeEventListener('message', hear); ok(x) }
    const hear = (e: MessageEvent) => { if (e.source === w && e.origin === from && e.data?.k === 'clip' && typeof e.data.html === 'string') end(e.data) }
    const say = () => { try { w.postMessage(ASKS, from) } catch { end(null) } }
    const again = setInterval(say, 350), stop = setTimeout(() => end(null), 2600)
    addEventListener('message', hear)
    say()
  })
}

/* ---------- what is written into the page ---------- */
const lines = (t: string): J[] => t.split('\n').flatMap((x, i) => [...(i ? [{ type: 'br' }] : []), ...(x ? [T(x)] : [])])
const paras = (t: string): J[] => t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => B('p', lines(x)))
// The year is always there: what is saved is read years later too.
const day = (s: string) => fmtDate({ s }, 0, lang)
/** Where the words came from, who wrote them, and when. */
const from = (g: Got): J[] => (g.url ? [B('p', [T(g.web?.site || hostOf(g.url), ['link', { href: g.url }]), T([g.web?.by && ' · ' + g.web.by, g.web?.at && ' · ' + day(g.web.at)].filter(Boolean).join(''))].filter((x) => x.text), null, { c: 'gray' })] : [])
const image = (src: string, alt = '') => N('media', { k: 'image', src, alt })
function kept(g: Got, m: Mode): J[] {
  const w = g.web
  switch (m) {
    case 'all': return [...from(g), ...(w!.img && !w!.pics ? [image(w!.img, w!.title)] : []), ...w!.blocks]
    case 'part': return [...from(g), ...g.part]
    case 'file': return [N('media', { k: g.file!.k, src: g.url, name: g.file!.name }), ...from(g)]
    case 'show': return [N('embed', { url: g.url, kind: embedKind(g.url) }), ...(w?.desc ? [B('p', [T(w.desc)])] : [])]
    default: return [N('bookmark', { url: g.url, title: w?.title || hostOf(g.url), desc: w?.desc || '', img: w?.img || '', fav: w?.fav || '' })]
  }
}
const iconOf = (g: Got): Icon => (g.web?.icon ? { t: 'img', v: g.web.icon } : null)

/* ---------- where it goes ---------- */
/** Where the last one went, if it is still there, or else the person's own pages. A guest has none of their own, so they choose. */
function usePlace(to?: string | null): [Spot | null, (s: Spot | null) => void] {
  const last = useMemo(() => { const l = local<{ ws: string; parent?: string; space?: string } | null>('clip-to', null); return l?.ws === S.ws.id ? l : null }, []), chosen = useRef(false)
  const [s, set] = useState<Spot | null>(() => {
    const p = to ? refOf(to) : null, sp = !p && last?.space ? S.spaces.find((x) => x.id === last.space && x.role && atLeast(x.level, 'content')) : null
    return p ? pageSpot(p) : sp ? spaceSpot(sp) : isGuest() ? null : mySpot()
  })
  useEffect(() => {
    const id = to ? null : last?.parent
    if (id) call('page.meta', { ids: [id] }).then((r) => { const p = r[id]; if (p && !p.none && !p.trashed && !chosen.current) set(pageSpot(p)) }).catch(() => {})
  }, [])
  return [s, (x) => { chosen.current = true; set(x) }]
}
/** One column of the database the page goes into. */
function One({ p, db, v, set }: { p: Prop; db: string; v: any; set: (v: any) => void }) {
  if (p.type === 'checkbox') return <Box on={!!v} set={set} />
  if (['text', 'number', 'url', 'email', 'phone'].includes(p.type)) return <input className="inp" dir={p.type === 'text' ? 'auto' : 'ltr'} inputMode={p.type === 'number' ? 'decimal' : undefined} aria-label={p.name} value={v ?? ''} onChange={(e) => set(e.target.value)} />
  const many = p.type === 'multi', full = Array.isArray(v) ? v.length : v
  return <button className={cx('btn line vin', !full && 'none')} aria-label={p.name} onClick={(e) => pop(e.currentTarget, (close) => p.type === 'date' ? <DatePick value={v} set={set} close={close} reminder={false} />
    : p.type === 'person' ? <PeoplePick value={v || []} set={set} close={close} />
      : <OptPick plain db={db} p={p} value={many ? v || [] : v ? [v] : []} set={(l) => set(many ? l : l[0] ?? null)} close={close} />, { w: p.type === 'date' ? undefined : 270 })}>
    {full ? <Val p={p} r={{ id: '', title: '', props: { [p.id]: v } } as any} db={db} link={false} /> : L('فاضي', 'Empty')}</button>
}
function Fill({ db, cols, v, set }: { db: string; cols: Prop[]; v: Record<string, any>; set: (v: Record<string, any>) => void }) {
  const [all, setAll] = useState(false)
  return <div className="clip-f">{cols.slice(0, all ? undefined : 5).map((p) => <div key={p.id}><span className="ell"><PropIcon p={p} s={15} /><bdi>{p.name}</bdi></span><One p={p} db={db} v={v[p.id]} set={(x) => set({ ...v, [p.id]: x })} /></div>)}
    {cols.length > 5 && !all && <button className="lnk" onClick={() => setAll(true)}>{L(`باقي الأعمدة (${cols.length - 5})`, `Other columns (${cols.length - 5})`)}</button>}</div>
}

/* ---------- the window ---------- */
interface ClipP { url?: string; /** The page it was opened from decides where new ones go. */ to?: string | null; /** What a phone sent along with the address. */ title?: string; note?: string; words?: string; close?: () => void; /** The window stands by itself, outside the app. */ alone?: 'popup' | 'page' }
export const clipWin = (o: Pick<ClipP, 'url' | 'to'> = {}) => modal((close) => <Clip {...o} close={close} />, { cls: 'mid clip-win' })

const Pic = ({ g }: { g: Got }) => {
  const [bad, setBad] = useState(0), l = [g.web?.img, g.web?.icon, g.web?.fav].filter((x): x is string => !!x), src = l[bad]
  if (g.file || !src) return <span className="clip-i">{g.file ? (g.file.k === 'image' ? <Picture size={22} /> : <FileText size={22} />) : <Globe size={22} />}</span>
  return <span className={cx('clip-i', src === g.web?.img ? 'is-pic' : 'is-fav')}><img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBad(bad + 1)} /></span>
}
function Clip({ url: u0 = '', to, title: t0 = '', note: n0 = '', words, close, alone }: ClipP) {
  const [url, setUrl] = useState(u0), [st, setSt] = useState<'ask' | 'read' | 'look' | 'done'>(u0 ? 'read' : words ? 'look' : 'ask')
  const [g, setG] = useState<Got | null>(null), [mode, setMode] = useState<Mode>('link'), [title, setTitle] = useState(t0), [note, setNote] = useState(n0)
  const [err, setErr] = useState<ReactNode>(null), [busy, setBusy] = useState(false), [made, setMade] = useState<any>(null)
  const [spot, setSpot] = usePlace(to), [cols, setCols] = useState<Prop[]>([]), [vals, setVals] = useState<Record<string, any>>({}), live = useRef(0)
  const where = useRef<HTMLButtonElement>(null), db = spot?.kind === 'db' ? spot.parent! : null
  useEffect(() => {
    setCols([]); setVals({})
    if (!db) return
    let on = true
    // The address goes into the first link column by itself.
    call('clip.cols', { db }).then((r) => { if (on) setCols(r.props.filter((p: Prop) => p !== r.props.find((x: Prop) => x.type === 'url'))) }).catch((e) => { if (on) { oops(e); setSpot(isGuest() ? null : mySpot()) } })
    return () => { on = false }
  }, [db])

  const show = (x: Got, m: Mode, name: string) => { setG(x); setMode(m); setTitle(name); setSt('look') }
  const read = async (raw: string, first = false) => {
    const own = ours(fullUrl(raw)), n = ++live.current
    if (own) { setErr(<>{L('الصفحة دي موجودة هنا أصلا. ', 'This page is already here. ')}<a className="lnk" href={own === '/' ? '/' : pagePath(own)} target={alone ? undefined : '_blank'}>{L('افتحها', 'Open it')}</a></>); setSt('ask'); return }
    setErr(null); setSt('read')
    try {
      const h = first ? await handed(raw) : null
      const page = h && /html/.test(h.type) && !/<embed[^>]+application\/pdf/i.test(h.html) ? h : null
      const r = await call('clip.read', { ws: S.ws.id, url: raw, known: page ? true : undefined })
      if (n !== live.current) return
      if (r.why === 'nowhere') { setErr(L(...WHY.nowhere)); setSt('ask'); return }
      const html = page?.html || r.html, web = html ? readWeb(html, r.url) : null, part = page?.sel ? readPart(page.sel, r.url).blocks : [], kind = embedKind(r.url)
      show({ url: r.url, web, part, file: r.file || null, why: r.why || '', had: r.had || [] }, part.length ? 'part' : r.file ? 'file' : NAMES[kind] ? 'show' : web && web.words >= ENOUGH ? 'all' : 'link', web?.title || page?.title || r.file?.name || t0 || hostOf(r.url))
    } catch (e: any) { if (n === live.current) { setErr(errText(e?.code)); setSt('ask') } }
  }
  useEffect(() => {
    if (u0) read(u0, !!alone)
    else if (words) {
      // The first line is the title when it is short enough to be one, and is not said twice.
      const [top, ...rest] = words.trim().split('\n'), short = !t0 && top.length <= 90 && rest.join('').trim()
      show({ url: '', web: null, part: paras(short ? rest.join('\n') : words), file: null, why: '', had: [] }, 'part', t0 || top.slice(0, 90))
    }
    return () => { live.current = -1 }
  }, [])

  const body = useMemo(() => (g ? kept(g, mode) : []), [g, mode])
  const save = async () => {
    if (busy || !g || !meant()) return
    if (!spot) { where.current?.focus(); where.current?.click(); return }
    setBusy(true)
    const props = Object.fromEntries(cols.flatMap((p) => { const v = p.type === 'number' ? fromText(p, String(vals[p.id] ?? '')) : vals[p.id]; return v == null || v === '' ? [] : [[p.id, v]] }))
    const r = await tryIt(call('clip.save', { ...(db ? { db, props } : placeOf(spot)), url: g.url || undefined, title: title.trim() || hostOf(g.url), icon: iconOf(g), blocks: [...(note.trim() ? [B('callout', lines(note.trim()), null, { icon: { t: 'emoji', v: '📝' }, c: 'gray_background' })] : []), ...body] }))
    setBusy(false)
    if (!r) return
    setLocal('clip-to', { ws: S.ws.id, ...(spot.parent ? { parent: spot.parent } : spot.space ? { space: spot.space } : {}) })
    if (close) { close(); toast(L(`اتحفظت في ${spot.text}`, `Saved to ${spot.text}`), { act: { label: L('افتحها', 'Open'), f: () => openPage(r.id) } }) } else { setMade(r); setSt('done') }
  }
  const again = () => { live.current++; setUrl(''); setG(null); setNote(''); setTitle(''); setMade(null); setErr(null); setVals({}); setSt('ask') }
  const paste = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { setUrl(t); read(/https?:\/\/\S+/.exec(t)?.[0] || t) } } catch { toast(L('المتصفح مارضيش يدينا المنسوخ. الصقه بإيدك.', 'The browser did not hand over what you copied. Paste it yourself.')) } }

  const kind = g ? embedKind(g.url) : '', film = ['youtube', 'vimeo', 'loom', 'tiktok'].includes(kind)
  const modes: [Mode, ReactNode][] = !g ? [] : [
    ...(g.file ? [['file', g.file.k === 'image' ? L('الصورة', 'Picture') : L('الملف', 'File')] as [Mode, string]] : []),
    ...(NAMES[kind] ? [['show', film ? L('الفيديو', 'Video') : L(`عرض من ${NAMES[kind]}`, `Shown from ${NAMES[kind]}`)] as [Mode, string]] : []),
    ...(g.part.length && g.url ? [['part', L('اللي حددته', 'What I selected')] as [Mode, string]] : []),
    ...(g.web && (g.web.words >= 12 || g.web.pics) ? [['all', g.web.words >= ENOUGH ? L('المقال كله', 'Whole article') : L('كلام الصفحة', 'Text of the page')] as [Mode, string]] : []),
    ...(g.url ? [['link', L('لينك بس', 'Link only')] as [Mode, string]] : []),
  ]
  const mins = g?.web && mode === 'all' && g.web.words >= ENOUGH ? Math.max(1, Math.round(g.web.words / 200)) : 0
  const facts: ReactNode[] = !g ? [] : [g.web?.site || hostOf(g.url), mode !== 'link' && g.web?.by, mode !== 'link' && g.web?.at && day(g.web.at), mins && count(mins, ['دقيقة قراية', 'دقيقتين قراية', 'دقايق قراية', 'دقيقة قراية'], ['minute to read', 'minutes to read'])].filter(Boolean).map((x, i) => <bdi key={i}>{x}</bdi>)
  const dir = dirOf(docText({ type: 'doc', content: body }).slice(0, 4000)) || dirOf(title) || (rtl() ? 'rtl' : 'ltr')

  return <div className={cx('clip', alone && 'is-alone')} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && st === 'look') { e.preventDefault(); save() } }}>
    <header className="wh">{alone && <span className="logo"><img src="/logo.png" alt="DigiTell" /></span>}<b className="sp">{L('احفظ من الويب', 'Save from the web')}</b>
      {alone && S.wss.length > 1 && <button className="btn ghost sm clip-ws" onClick={(e) => menu(e.currentTarget, S.wss.map((w) => ({ id: w.id, text: w.name, icon: w.icon ? <PIcon icon={w.icon} /> : <Building2 />, on: w.id === S.ws.id, f: () => { if (w.id !== S.ws.id) switchWs(w.id, R.path) } })))}><bdi className="ell">{S.ws.name}</bdi><ChevronDown size={15} /></button>}
      {close && <Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib>}</header>

    {st === 'ask' && <form className="wb" onSubmit={(e) => { e.preventDefault(); if (url.trim()) read(url.trim()) }}>
      <p className="mut">{L('الصق لينك أي مقال أو صفحة، وهنجيب كلامها وصورها من غير القوايم والإعلانات.', 'Paste the link of any article or page. We bring its words and pictures, without the menus and ads.')}</p>
      <div className="clip-u"><Globe size={18} /><input autoFocus={!touch} dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} value={url} placeholder="https://" aria-label={L('لينك الصفحة', 'Link of the page')} onChange={(e) => { setUrl(e.target.value); setErr(null) }} />{!url && touch && !!navigator.clipboard?.readText && <button type="button" className="btn sm" onClick={paste}><ClipboardPaste size={15} />{L('الصق', 'Paste')}</button>}</div>
      {err && <p className="im-err" role="alert"><CircleAlert size={16} /><span>{err}</span></p>}
      <button className="btn main lg wide" disabled={!url.trim()}>{L('هات الصفحة', 'Get the page')}</button></form>}

    {st === 'read' && <div className="wb clip-wait" aria-busy><div><Spin size={20} /><span className="sp"><b>{L('بنقرا الصفحة', 'Reading the page')}</b><small className="ell ltr">{url.replace(/^https?:\/\//, '')}</small></span></div><div className="skel" aria-hidden><i /><i /><i /><i /></div></div>}

    {st === 'look' && g && <><div className="wb">
      <div className="clip-h"><Pic key={g.url} g={g} /><div><Grow className="clip-t" value={title} placeholder={UNTITLED()} aria-label={L('العنوان', 'Title')} onChange={(e: any) => setTitle(e.target.value.replace(/[\r\n]+/g, ' '))} />{!!facts.length && <p className="clip-m">{facts.flatMap((x, i) => (i ? [<i key={'s' + i}>·</i>, x] : [x]))}</p>}</div></div>
      {!!g.had.length && <p className="note-b"><BookmarkCheck size={17} /><span>{L('محفوظة عندك من قبل: ', 'You saved this before: ')}<a className="lnk" href={pagePath(g.had[0].id)} target="_blank"><bdi>{g.had[0].title || UNTITLED()}</bdi></a> <small className="dim">{ago(g.had[0].ct)}</small></span></p>}
      {WHY[g.why] && <p className="note-b"><CircleAlert size={17} /><span>{L(...WHY[g.why])}</span></p>}
      {modes.length > 1 && <Seg<Mode> value={mode} set={setMode} list={modes} />}
      <div className={cx('clip-p', (mode === 'link' || mode === 'show') && 'is-one')} tabIndex={0} role="region" aria-label={L('اللي هيتحفظ', 'What will be saved')}><div className="pg still" dir={dir} inert><Body key={mode} id="clip" edit={false} json={{ type: 'doc', content: body }} dir={dir} /></div></div>
      <Grow className="clip-n" value={note} placeholder={L('ضيف ملاحظة تظهر فوقها (اختياري)', 'Add a note to show above it (optional)')} aria-label={L('ملاحظة', 'Note')} onChange={(e: any) => setNote(e.target.value)} />
      {db && !!cols.length && <Fill db={db} cols={cols} v={vals} set={setVals} />}
    </div>
    <footer className="wf"><span className="mut hide-s">{L('مكانها', 'Save in')}</span><button ref={where} className={cx('btn line clip-w', !spot && 'none')} onClick={(e) => wherePop(e.currentTarget, setSpot, { place: L('تتحفظ فين؟', 'Where does it go?') })}>{spot ? <>{spot.icon}<bdi className="ell">{spot.text}</bdi></> : L('اختار مكان', 'Choose a place')}<ChevronDown size={15} /></button><span className="sp" />
      <button className="btn main" data-tip={touch ? undefined : L('احفظ', 'Save') + '|' + keys('Mod+Enter')} disabled={busy} onClick={save}>{busy ? <Spin /> : L('احفظ', 'Save')}</button></footer></>}

    {st === 'done' && made && <div className="wb clip-ok"><span><Check size={30} /></span><h2>{L('اتحفظت', 'Saved')}</h2><p className="mut">{L('في ', 'In ')}<bdi>{spot?.text}</bdi></p>
      <div className="clip-r"><PIcon icon={made.icon} kind={made.kind === 'row' ? 'page' : made.kind} s={20} /><b className="ell" dir="auto">{made.title || UNTITLED()}</b></div>
      <div className="row"><button className="btn main lg" autoFocus onClick={() => { const p = pagePath(made.id); if (alone === 'popup') { window.open(p, '_blank'); window.close() } else location.href = p }}><ExternalLink size={16} />{L('افتحها', 'Open it')}</button>
        {alone === 'popup' ? <button className="btn lg" onClick={() => window.close()}>{L('اقفل', 'Close')}</button> : <button className="btn lg" onClick={again}><Plus size={16} />{L('احفظ صفحة تانية', 'Save another')}</button>}</div></div>}
  </div>
}

/** The window by itself: opened by the button in the bookmarks bar, or by sharing a page from a phone. */
export function ClipPage() {
  const o = useMemo((): ClipP => {
    const text = queryOf('text').trim(), found = /https?:\/\/[^\s<>"]+/.exec(text)?.[0].replace(/[).,،؛;!?»'\]]+$/, ''), url = queryOf('u') || queryOf('url') || found || '', title = queryOf('t') || queryOf('title')
    // Phones put the address among the words, and often the title too.
    const rest = (found ? text.replace(found, ' ').replace(/\s*[:\-–]?\s*(?=[.,،؛]|$)/g, '') : text).replace(/[^\S\n]+/g, ' ').trim()
    return { url, title, alone: queryOf('w') ? 'popup' : 'page', ...(url ? { note: rest && rest !== title.trim() ? rest.slice(0, 2000) : '' } : { words: rest }) }
  }, [])
  useEffect(() => { document.title = L('احفظ من الويب', 'Save from the web') }, [])
  return <main className={cx('clip-page', o.alone === 'popup' && 'is-popup')}><Clip {...o} /></main>
}

/* ---------- an article in the page being written ---------- */
/** Puts what a link leads to in the page, where the link was. */
export async function intoPage(ed: Ed, url: string, id: string) {
  const t = toast(L('بنقرا الصفحة', 'Reading the page'), { busy: true })
  const r = await tryIt(call('clip.read', { ws: S.ws.id, url }))
  untoast(t)
  if (!r || ed.dead) return
  const web = r.html ? readWeb(r.html, r.url) : null
  if (!web || (web.words < 25 && !web.pics)) { toast(WHY[r.why] ? L(...WHY[r.why]) : L('مالقيناش كلام نقراه في الصفحة دي، فسيبنا اللينك زي ما هو.', 'We found nothing to read on that page, so the link stays as it was.')); return }
  const list = [B('h2', [T(web.title)]), ...kept({ url: r.url, web, part: [], file: null, why: '', had: [] }, 'all')].map((b) => schema.nodeFromJSON({ ...b, attrs: { ...b.attrs, id: bid() } }))
  ed.edit((tr) => {
    const f = find(tr.doc, id)
    if (!f) return false
    const only = isText(f.node) && !kidsOf(f.node).length && lineOf(f.node).textContent.trim() === url
    if (only) tr.replaceWith(f.pos, f.pos + f.node.nodeSize, list); else tr.insert(f.pos + f.node.nodeSize, list)
    return true
  })
  const pics: string[] = []
  for (const b of list) if (b.type.name === 'media' && /^https?:/.test(b.attrs.src)) pics.push(b.attrs.src)
  if (pics.length) call('clip.keep', { id: ed.o.id, urls: pics.slice(0, 60) }).catch(() => {})
}
