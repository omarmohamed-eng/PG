// Comments: threads on words, blocks, columns and whole pages, with mentions, files, reactions and resolving.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, AtSign, Check, CornerDownLeft, Link2, MessageSquare, MessageSquareText, MoreHorizontal, Paperclip, PencilLine, RotateCcw, SmilePlus, Trash2, X } from 'lucide-react'
import { fold } from '../../shared/engine.ts'
import { fmtDate } from '../../shared/dates.ts'
import type { FileVal } from '../../shared/types.ts'
import { call, copyText, pickFiles, upload } from './api.ts'
import { ago, fname, iso, L, lang, size, when } from './i18n.ts'
import { atWork, bump, env, nameOf, oops, person, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, bots, cx, Face, Grow, Ib, menu, people, PIcon, pop, retype, Seg, Spin, touch, type Anchor } from './ui.tsx'
import { news } from './live.ts'
import { pickIcon } from './pickers.tsx'
import { pagePath } from './route.ts'
import { blockAt, find, isText, markWords, outline } from './editor/pm.ts'
import type { Ed } from './editor/ed.ts'
import { jump, lightbox, PageM, PersonCard, useEd } from './editor/blocks.tsx'
import { isBot } from '../../shared/agents.ts'

export type Part = string | { u: string; n: string } | { p: string; n: string } | { d: string }
export interface Cmt { id: string; thread: string; by: string | null; ct: number; et: number | null; body: Part[]; files: FileVal[]; reacts: Record<string, string[]> }
export interface Thread { id: string; page: string; block: string | null; quote: string | null; prop: string | null; by: string | null; ct: number; done: number | null; dby: string | null; comments: Cmt[] }

/* ---------- what is known ---------- */
const T = new Map<string, Thread[]>()
const loading = new Map<string, Promise<any>>()
export const threadsOf = (page: string) => T.get(page) || []
export function loadThreads(page: string, fresh = false): Promise<Thread[]> {
  if (T.has(page) && !fresh) return Promise.resolve(T.get(page)!)
  let p = loading.get(page)
  if (!p) { p = call('thread.list', { page }).then((l) => { T.set(page, l); bump('threads:' + page); return l }).finally(() => loading.delete(page)); loading.set(page, p) }
  return p
}
function put(t: Thread) { const l = T.get(t.page) || []; const i = l.findIndex((x) => x.id === t.id); T.set(t.page, i < 0 ? [...l, t] : l.map((x) => (x.id === t.id ? t : x))); bump('threads:' + t.page) }
const drop = (page: string, id: string) => { T.set(page, threadsOf(page).filter((x) => x.id !== id)); bump('threads:' + page) }
news.thread = (m) => { if (!T.has(m.page)) return; if (m.th) put(m.th); else drop(m.page, m.id) }

/* ---------- writing ---------- */
type Ment = { k: 'u' | 'p'; id: string; n: string }
const partsOf = (t: string, ms: Ment[]): Part[] => {
  const out: Part[] = []
  const l = [...ms].sort((a, b) => b.n.length - a.n.length)
  let rest = t
  while (rest) {
    let at = -1, m: (typeof l)[0] | null = null
    for (const x of l) { const i = rest.indexOf('@' + x.n); if (i >= 0 && (at < 0 || i < at)) { at = i; m = x } }
    if (!m) { out.push(rest); break }
    if (at) out.push(rest.slice(0, at))
    out.push(m.k === 'u' ? { u: m.id, n: m.n } : { p: m.id, n: m.n })
    rest = rest.slice(at + m.n.length + 1)
  }
  return out
}
const textOf = (b: Part[]) => b.map((x) => (typeof x === 'string' ? x : 'u' in x ? '@' + x.n : 'p' in x ? '@' + x.n : x.d)).join('')
export function Composer({ send, place, auto, value, files: f0, cancel, page, small }: { send: (b: Part[], files: FileVal[]) => Promise<any>; place?: string; auto?: boolean; value?: Part[]; files?: FileVal[]; cancel?: () => void; page: string; small?: boolean }) {
  const [t, setT] = useState(value ? textOf(value) : '')
  const [ms, setMs] = useState<Ment[]>(() => (value || []).flatMap((x): Ment[] => (typeof x === 'string' || 'd' in x ? [] : 'u' in x ? [{ k: 'u', id: x.u, n: x.n }] : [{ k: 'p', id: x.p, n: x.n }])))
  const [files, setFiles] = useState<FileVal[]>(f0 || [])
  const [busy, setBusy] = useState(false)
  const [up, setUp] = useState(0)
  const [q, setQ] = useState<{ q: string; at: number } | null>(null)
  const [n, setN] = useState(0)
  const [pages, setPages] = useState<any[]>([])
  const box = useRef<HTMLFormElement>(null)
  const ta = () => box.current!.querySelector('textarea')!
  useEffect(() => { if (auto) setTimeout(() => { const e = box.current && ta(); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length) } }, 20) }, [])
  const look = (v: string, c: number) => { const m = /(^|[\s(])@([^@\n]{0,30})$/.exec(v.slice(0, c)); setQ(m && !(m[2].includes(' ') && !cand(m[2]).length) ? { q: m[2], at: c - m[2].length - 1 } : null); setN(0) }
  const cand = (s: string) => { const f = fold(s), is = (p: { name: string }) => !f || fold(p.name).startsWith(f) || fold(p.name).split(' ').some((w) => w.startsWith(f)); return [...people().filter((p) => p.id !== S.me?.id && is(p)).slice(0, 6), ...bots().filter(is).slice(0, f ? 6 : 3)] }
  useEffect(() => { if (!q || q.q.trim().length < 2) { setPages([]); return } let on = true; const h = setTimeout(() => call('search', { ws: S.ws.id, q: q.q, titles: true, plain: true, n: 4 }).then((r) => on && setPages(r.list)).catch(() => {}), 150); return () => { on = false; clearTimeout(h) } }, [q?.q])
  const list = q ? [...cand(q.q).map((p) => ({ k: 'u' as const, id: p.id, n: p.name, icon: <Face id={p.id} s={20} tip={false} /> })), ...pages.map((p) => ({ k: 'p' as const, id: p.id, n: p.title || UNTITLED(), icon: <PIcon icon={p.icon} kind={p.kind} /> }))] : []
  const pick = (x: (typeof list)[0]) => { const e = ta(), c = e.selectionStart; const v = t.slice(0, q!.at) + '@' + x.n + ' ' + t.slice(c); retype(e, v, q!.at + x.n.length + 2); setT(v); setMs((l) => [...l, { k: x.k, id: x.id, n: x.n }]); setQ(null) }
  const add = async (l: File[]) => { for (const f of l) { setUp((x) => x + 1); try { const r = await upload(f, { ws: S.ws.id, page }); setFiles((o) => [...o, { url: r.url, name: r.name, size: r.size, mime: r.mime }]) } catch (e) { oops(e) } finally { setUp((x) => x - 1) } } }
  const go = async () => { const v = t.trim(); if ((!v && !files.length) || busy || up) return; setBusy(true); try { await send(partsOf(v, ms), files); setT(''); setMs([]); setFiles([]) } catch (e) { oops(e) } finally { setBusy(false) } }
  return <form ref={box} className={cx('cmp', small && 'small')} onSubmit={(e) => { e.preventDefault(); go() }} onPaste={(e) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); add(l) } }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); add([...e.dataTransfer.files]) }}>
    <Grow value={t} placeholder={place || L('اكتب تعليق', 'Add a comment')} onChange={(e: any) => { setT(e.target.value); look(e.target.value, e.target.selectionStart) }} onClick={(e: any) => look(t, e.target.selectionStart)} onBlur={() => setTimeout(() => setQ(null), 150)} onKeyDown={(e: any) => {
      if (q && list.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setN((n + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length); return } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(list[n]); return } if (e.key === 'Escape') { e.stopPropagation(); setQ(null); return } }
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touch) { e.preventDefault(); go() }
      if (e.key === 'Escape' && cancel) { e.stopPropagation(); cancel() }
    }} />
    {!!files.length && <div className="cmp-f">{files.map((f, i) => <span key={f.url} className="chip"><Paperclip size={13} /><span className="ell" dir="auto">{fname(f.name)}</span><button type="button" className="x" aria-label={L('شيل', 'Remove')} onClick={() => setFiles(files.filter((_, k) => k !== i))}><X size={13} /></button></span>)}</div>}
    <div className="cmp-b">{up > 0 && <Spin size={15} />}<Ib className="s" tip={L('ملف', 'Attach')} onClick={async () => add(await pickFiles('', true))}><Paperclip size={15} /></Ib><Ib className="s" tip={L('منشن', 'Mention')} onClick={() => { const e = ta(); const c = e.selectionStart; const v = t.slice(0, c) + (c && !/\s$/.test(t.slice(0, c)) ? ' @' : '@') + t.slice(c), p = v.length - (t.length - c); retype(e, v, p); setT(v); look(v, p) }}><AtSign size={15} /></Ib>{cancel && <button type="button" className="btn sm ghost" onClick={cancel}>{L('إلغاء', 'Cancel')}</button>}<button className="cmp-go" disabled={(!t.trim() && !files.length) || busy || up > 0} aria-label={L('ابعت', 'Send')}>{busy ? <Spin size={15} /> : <ArrowUp size={16} />}</button></div>
    {q && !!list.length && <div className="cmp-l" onMouseDown={(e) => e.preventDefault()}>{list.map((x, i) => <div key={x.id} className={cx('mi', i === n && 'at')} onPointerMove={() => setN(i)} onClick={() => pick(x)}><span className="mic">{x.icon}</span><span className="mtx"><span dir="auto">{x.n}</span></span>{isBot(x.id) && <small className="dim">{L('مساعد', 'Agent')}</small>}</div>)}</div>}
  </form>
}

/* ---------- reading ---------- */
const URLS = /(https?:\/\/[^\s<>"')\]]+)/g
export function BodyV({ b }: { b: Part[] }) {
  return <p className="cm-t hug" dir="auto">{b.map((x, i) => typeof x === 'string' ? x.split(URLS).map((s, k) => (k % 2 ? <a key={i + '-' + k} className="lnk" href={s} target="_blank" rel="noopener noreferrer">{s}</a> : s)) : 'u' in x ? <button key={i} className={cx('ment', x.u === S.me?.id && 'me')} onClick={(e) => pop(e.currentTarget, () => <PersonCard id={x.u} />, { w: 260 })}>@{person(x.u)?.name || x.n}</button> : 'p' in x ? <PageM key={i} id={x.p} text={x.n} /> : <span key={i} className="dment">{fmtDate({ s: x.d }, env().now, lang)}</span>)}</p>
}
const QUICK = ['👍', '❤️', '😂', '🎉', '👀', '✅']
function One({ m, t, first, may }: { m: Cmt; t: Thread; first: boolean; may: boolean }) {
  const [ed, setEd] = useState(false)
  const own = m.by === S.me?.id
  const react = (e: string) => tryIt(call('comment.set', { id: m.id, react: e }).then(put))
  const more = (el: Element) => menu(el, [
    ...(own ? [{ text: L('عدّل', 'Edit'), icon: <PencilLine />, f: () => setEd(true) }] : []),
    { text: L('انسخ لينك التعليق', 'Copy link'), icon: <Link2 />, f: async () => { if (await copyText(location.origin + pagePath(t.page, { thread: t.id }))) toast(L('اللينك اتنسخ', 'Link copied')) } },
    ...(own || may ? [{ text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: async () => { if (first && t.comments.length > 1 ? !(await ask({ title: L('تمسح المناقشة كلها؟', 'Delete this whole thread?'), yes: L('امسح', 'Delete'), danger: true })) : false) return; const r = await tryIt(call(first ? 'thread.drop' : 'comment.drop', { id: first ? t.id : m.id })); if (r && first) drop(t.page, t.id) } }] : []),
  ], { w: 200 })
  const pics = m.files.filter((f) => f.mime?.startsWith('image/'))
  return <div className="cm-1">
    <Face id={m.by} s={26} />
    <div className="cm-in"><div className="cm-h"><b dir="auto">{nameOf(m.by)}</b><small className="dim" title={when(m.ct)}>{ago(m.ct)}{m.et ? ' · ' + L('اتعدل', 'edited') : ''}</small>
      {S.me?.id && !ed && <span className="cm-b"><Ib className="s" tip={L('تفاعل', 'React')} onClick={(e: any) => { const el = e.currentTarget; pop(el, (close) => <div className="quick-r">{QUICK.map((x) => <button key={x} onClick={() => { react(x); close() }}>{x}</button>)}<Ib tip={L('إيموجي تاني', 'More')} onClick={() => { close(); setTimeout(() => pickIcon(el, (i) => i?.t === 'emoji' && react(i.v), { none: false, emojiOnly: true })) }}><SmilePlus size={17} /></Ib></div>, { cls: 'mini' }) }}><SmilePlus size={15} /></Ib><Ib className="s" tip={L('خيارات', 'More')} onClick={(e: any) => more(e.currentTarget)}><MoreHorizontal size={15} /></Ib></span>}</div>
      {ed ? <Composer page={t.page} value={m.body} files={m.files} auto cancel={() => setEd(false)} small send={async (body) => { put(await call('comment.set', { id: m.id, body })); setEd(false) }} /> : <>{!!m.body.length && <BodyV b={m.body} />}
        {!!pics.length && <div className="cm-p">{pics.map((f, i) => <img key={f.url} src={f.url} alt={f.name} loading="lazy" onClick={() => lightbox(pics.map((x) => ({ src: x.url, cap: x.name })), i)} />)}</div>}
        {m.files.filter((f) => !f.mime?.startsWith('image/')).map((f) => <a key={f.url} className="chip" href={f.url + '?dl'}><Paperclip size={13} /><span className="ell" dir="auto">{fname(f.name)}</span>{f.size ? <small className="dim">{size(f.size)}</small> : null}</a>)}
        {!!Object.keys(m.reacts).length && <div className="cm-r">{Object.entries(m.reacts).map(([e, l]) => <button key={e} className={cx(l.includes(S.me?.id) && 'on')} data-tip={l.map(nameOf).join('\n')} onClick={() => react(e)}>{e} <span className="num">{l.length}</span></button>)}</div>}</>}
    </div></div>
}
export function ThreadBox({ t, may, page, reply = true, quote = true, onJump, onDone }: { t: Thread; may: boolean; page: string; reply?: boolean; quote?: boolean; onJump?: () => void; onDone?: () => void }) {
  useT('work:' + page)
  const [all, setAll] = useState(t.comments.length <= 4)
  const [write, setWrite] = useState(false)
  const l = all ? t.comments : [t.comments[0], ...t.comments.slice(-2)]
  const done = () => tryIt(call('thread.done', { id: t.id, on: !t.done }).then((x) => { put(x); if (x.done) { onDone?.(); toast(L('المناقشة اتقفلت', 'Marked as resolved'), { act: { label: L('افتحها تاني', 'Reopen'), f: () => tryIt(call('thread.done', { id: t.id, on: false }).then(put)) } }) } }))
  return <div className={cx('thr', t.done && 'done')}>
    {(quote && t.quote) || onJump || S.me?.id ? <div className="thr-q">{quote && t.quote ? <button className="ell2" dir="auto" onClick={onJump}>{t.quote}</button> : <span className="sp">{t.done ? <small className="dim"><Check size={13} /> {L('اتقفلت بواسطة ', 'Resolved by ') + nameOf(t.dby)}</small> : null}</span>}{S.me?.id && <Ib className="s ok" tip={t.done ? L('افتحها تاني', 'Reopen') : L('خلصت', 'Resolve')} onClick={done}>{t.done ? <RotateCcw size={15} /> : <Check size={16} />}</Ib>}</div> : null}
    {l.map((m, i) => <div key={m.id}>{!all && i === 1 && <button className="thr-more" onClick={() => setAll(true)}><bdi>{L(`${t.comments.length - 3} ردود كمان`, `${t.comments.length - 3} more replies`)}</bdi></button>}<One m={m} t={t} first={m === t.comments[0]} may={may} /></div>)}
    {(atWork.get(page) || []).filter((w) => w.thread === t.id).map((w) => <div key={w.id} className="cm-1 cm-w"><Face id={w.id} s={26} tip={false} /><small className="mut"><Spin size={13} />{L(`${iso(nameOf(w.id))} بيشتغل على ده`, `${iso(nameOf(w.id))} is on it`)}</small></div>)}
    {reply && S.me?.id && (write || !touch ? <div className="thr-r"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} small place={L('اكتب رد', 'Reply')} auto={write} send={async (body, files) => { put(await call('comment.add', { thread: t.id, body, files })) }} /></div> : <button className="thr-more" onClick={() => setWrite(true)}><CornerDownLeft size={14} />{L('رد', 'Reply')}</button>)}
  </div>
}
const mayFullOn = (page: string) => S.pages.get(page)?.level === 'full'

/** The words a thread is about stay lit while it is open. */
export const litT = { id: '' }
export function openThread(page: string, id: string, a: Anchor, o: { ed?: Ed | null } = {}) {
  loadThreads(page).then(() => {
    const t = threadsOf(page).find((x) => x.id === id)
    if (!t) return
    // Several threads can sit on the same words: they open together.
    const same = t.block && !t.quote ? threadsOf(page).filter((x) => x.block === t.block && !x.done) : [t]
    litT.id = id; bump('threads:' + page)
    pop(a, (close) => <Threads page={page} ids={same.length ? same.map((x) => x.id) : [id]} close={close} />, { w: 370, cls: 'cm-pop', onClose: () => { litT.id = ''; bump('threads:' + page) }, id: o.ed ? 'th' + id : undefined })
  }).catch(oops)
}
function Threads({ page, ids, close }: { page: string; ids: string[]; close: () => void }) {
  useT('threads:' + page)
  const l = threadsOf(page).filter((t) => ids.includes(t.id))
  useEffect(() => { if (!l.length) close() }, [l.length])
  return <>{l.map((t) => <ThreadBox key={t.id} t={t} page={page} may={mayFullOn(page)} quote={false} onDone={() => { if (l.length === 1) close() }} />)}</>
}
/** Starts a thread about the chosen words, a block, a column of a row, or the page. */
export function newThread(ed: Ed, o: { sel?: boolean; block?: string }) {
  const page = ed.id
  const s = ed.state.selection
  if (o.sel && !s.empty) {
    const a = blockAt(s.$from)
    if (!a) return
    const quote = ed.state.doc.textBetween(s.from, s.to, ' ').slice(0, 900)
    const c = ed.view.coordsAtPos(s.from), e = ed.view.coordsAtPos(s.to, -1)
    const rect = new DOMRect(Math.min(c.left, e.left), c.top, Math.abs(e.left - c.left), e.bottom - c.top)
    const oneBlock = s.$from.sameParent(s.$to) && isText(a.node) && s.$from.parent.type.name === 'line' && s.$from.depth === a.depth + 1
    ed.hold(s.from, s.to)
    pop(rect, (close) => <Fresh page={page} close={close} send={async (body, files) => {
      const h = ed.held()
      const mine = ed.o.edit || !oneBlock
      const at = h && oneBlock ? find(ed.state.doc, a.node.attrs.id) : null
      const t = await call('thread.add', { page, block: a.node.attrs.id, quote, body, files, ...(!mine && h && at ? { from: h[0] - at.pos - 2, to: h[1] - at.pos - 2 } : {}) })
      const n = ed.held()
      if (mine && n && !ed.dead && ed.o.edit) { ed.stop(); ed.view.dispatch(markWords(ed.state, n[0], n[1], t.id)) }
      put(t)
    }} />, { w: 360, cls: 'cm-pop', onClose: () => ed.release() })
    return
  }
  const id = o.block || ed.current()[0]
  const el = id && ed.el(id)
  if (!el) return
  const r = el.getBoundingClientRect()
  pop(new DOMRect(r.left, r.top, r.width, Math.min(r.height, innerHeight * 0.5)), (close) => <Fresh page={page} close={close} send={async (body, files) => { put(await call('thread.add', { page, block: id, body, files })) }} />, { w: 360, cls: 'cm-pop' })
}
export function threadOn(a: Anchor, o: { page: string; prop?: string }) { pop(a, (close) => <Fresh page={o.page} close={close} send={async (body, files) => { put(await call('thread.add', { ...o, body, files })) }} />, { w: 360, cls: 'cm-pop' }) }
function Fresh({ page, send, close }: { page: string; send: (b: Part[], f: FileVal[]) => Promise<any>; close: () => void }) { return <div className="thr"><div className="thr-r"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} auto small send={async (b, f) => { await send(b, f); close() }} cancel={close} /></div></div> }

/* ---------- on the page ---------- */
/** Lights the words with open threads, and shows a small mark beside blocks that have some. */
export function Marks({ ed, off }: { ed: Ed; off?: boolean }) {
  useT('threads:' + ed.id); useEd(ed, 'doc')
  const [, again] = useState(0)
  useEffect(() => { loadThreads(ed.id).catch(() => {}) }, [ed.id])
  useEffect(() => { const o = new ResizeObserver(() => again((n) => n + 1)); o.observe(ed.view.dom); return () => o.disconnect() }, [ed])
  const open = threadsOf(ed.id).filter((t) => !t.done)
  const css = open.filter((t) => t.quote).map((t) => `.cm[data-cm="${t.id}"]`).join(',')
  const by = useMemo(() => { const m = new Map<string, Thread[]>(); for (const t of open) if (t.block) m.set(t.block, [...(m.get(t.block) || []), t]); return m }, [open.map((t) => t.id + t.comments.length).join()])
  const [at, setAt] = useState<{ id: string; top: number; n: number }[]>([])
  useLayoutEffect(() => {
    const w = ed.view.dom.closest('.body-w')?.getBoundingClientRect()
    if (!w) return
    const l: typeof at = []
    for (const [id, ts] of by) { const e = ed.el(id); if (!e?.offsetHeight) continue; const r = e.getBoundingClientRect(); let top = r.top - w.top; if (l.length && top < l[l.length - 1].top + 26 && top > l[l.length - 1].top - 26) top = l[l.length - 1].top + 26; l.push({ id, top, n: ts.reduce((s, t) => s + t.comments.length, 0) }) }
    if (JSON.stringify(l) !== JSON.stringify(at)) setAt(l)
  })
  if (off) return null
  return <>{css && <style>{`${css}{background:var(--cm);box-shadow:0 2px 0 var(--cml)}${litT.id ? `.cm[data-cm="${litT.id}"]{background:var(--cm2)!important}` : ''}`}</style>}
    {at.map((x) => <button key={x.id} className="cm-m" style={{ top: x.top }} aria-label={L('التعليقات', 'Comments')} onClick={(e) => openThread(ed.id, by.get(x.id)![0].id, e.currentTarget, { ed })}><MessageSquareText size={15} /><span className="num">{x.n}</span></button>)}</>
}
/** The talk about the page as a whole, under its title. */
export function PageTalk({ page, may, force }: { page: string; may: boolean; force?: boolean }) {
  useT('threads:' + page)
  useEffect(() => { loadThreads(page).catch(() => {}) }, [page])
  const l = threadsOf(page).filter((t) => !t.block && !t.prop && !t.done)
  if (!l.length && !force) return null
  return <section className="talk">{l.map((t) => <ThreadBox key={t.id} t={t} page={page} may={mayFullOn(page)} reply={may} />)}{may && !l.length && <div className="thr-r"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} auto={force} place={L('اكتب تعليق على الصفحة', 'Add a comment to the page')} send={async (body, files) => { put(await call('thread.add', { page, body, files })) }} /></div>}</section>
}
export function CommentsPanel({ page, ed, may }: { page: string; ed: Ed | null; may: boolean }) {
  useT('threads:' + page)
  const [f, setF] = useState<'open' | 'done'>('open')
  const [wait, setWait] = useState(!T.has(page))
  useEffect(() => { loadThreads(page, true).catch(oops).finally(() => setWait(false)) }, [page])
  const order = useMemo(() => { const m = new Map<string, number>(); if (ed && !ed.dead) outline(ed.state.doc, true).forEach((x, i) => m.set(x.node.attrs.id, i)); return m }, [ed, threadsOf(page).length])
  const l = threadsOf(page).filter((t) => (f === 'done' ? t.done : !t.done)).sort((a, b) => (a.block ? order.get(a.block) ?? 1e6 : -1) - (b.block ? order.get(b.block) ?? 1e6 : -1) || a.ct - b.ct)
  return <><div className="row pad-s"><Seg value={f} set={setF} list={[['open', L('مفتوحة', 'Open')], ['done', L('خلصت', 'Resolved')]]} /></div>
    {may && f === 'open' && <div className="thr-r pad-s"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} small place={L('اكتب تعليق على الصفحة', 'Add a comment to the page')} send={async (body, files) => { put(await call('thread.add', { page, body, files })) }} /></div>}
    <div className="side-l">{wait ? <div className="loading"><Spin /></div> : !l.length ? <div className="empty"><MessageSquare size={26} /><h3>{f === 'open' ? L('مفيش تعليقات مفتوحة', 'No open comments') : L('مفيش تعليقات خلصت', 'No resolved comments')}</h3>{f === 'open' && <p>{L('أو علّم على أي كلام في الصفحة ودوس "علّق".', 'Or select any words on the page and press Comment.')}</p>}</div> : l.map((t) => <div key={t.id} className="card-t"><ThreadBox t={t} page={page} may={mayFullOn(page)} reply={may && !t.done} onJump={t.block && ed ? () => { jump(ed, t.block!) } : undefined} /></div>)}</div></>
}

