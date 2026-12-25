// The same pages as plain lines, as cards with a picture, and as posts that show what is written inside.
import { memo, useEffect, useRef, useState } from 'react'
import { ChevronRight, MessageSquare, MoreHorizontal, Plus } from 'lucide-react'
import type { Color, Prop, Row } from '../../../shared/types.ts'
import type { J } from '../../../shared/schema.ts'
import { call } from '../api.ts'
import { nameOf, useT } from '../store.ts'
import { ago, L } from '../i18n.ts'
import { cx, Face, Ib, touch } from '../ui.tsx'
import { coverStyle } from '../pickers.tsx'
import { loadThreads, PageTalk, threadsOf } from '../comments.tsx'
import { Body } from '../editor/body.tsx'
import { useNow, type Vw } from './core.tsx'
import { Card, lookKey } from './board.tsx'
import { AddLine, CardProps, CardTools, dragRows, dropInto, GrpHead, groupsOf, propsFor, rowMenu, RowTitle, rowTint, seenGroups } from './groups.tsx'
import { flipSub, layout, More, openSubs, type Line } from './table.tsx'

/* ---------- list ---------- */
interface LRowP { x: { current: Vw }; l: Line; r: Row; open: boolean; kids: number; depth: number; props: Prop[]; nest: boolean; tint?: Color; look: string; down: (e: React.PointerEvent, r: Row) => void; flip: (id: string) => void }
const LRow = memo(function LRow({ x, r, open, kids, depth, props, nest, tint, down, flip }: LRowP) {
  const v = x.current
  return <div className={cx('lrow', tint && 'c-' + tint + ' tinted')} data-r={r.id} role="button" tabIndex={0} style={depth ? { marginInlineStart: depth * 26 } : undefined}
    onPointerDown={(e) => { if (!touch && !(e.target as Element).closest('a,button,.cp')) down(e, r) }} onClick={(e) => x.current.open(r.id, e)} onAuxClick={(e) => e.button === 1 && x.current.open(r.id, e)}
    onContextMenu={(e) => { if (touch) return; e.preventDefault(); rowMenu({ x: e.clientX, y: e.clientY }, x.current, [r.id]) }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) x.current.open(r.id, e) }}>
    {nest && (kids ? <button className={cx('ib s tgl', open && 'open')} aria-expanded={open} aria-label={L('المهام الفرعية', 'Sub-items')} onClick={(e) => { e.stopPropagation(); flip(r.id) }}><ChevronRight size={15} /></button> : <i className="lgap" />)}
    <RowTitle r={r} />{!!kids && <small className="dim num">{kids}</small>}
    <CardProps props={props} r={r} db={v.db} may={v.may} wrap={v.cfg.wrap === true} /><CardTools x={v} r={r} /></div>
})
export function ListV({ x }: { x: Vw }) {
  const root = useRef<HTMLDivElement>(null), now = useNow(x), [more, setMore] = useState<Record<string, number>>({}), [, re] = useState(0)
  const nest = !!x.d.db.settings.sub && (x.cfg.subItems || 'nested') === 'nested'
  const blocks = layout(x, nest ? openSubs(x.v.id) : new Set(), more), props = x.shown.filter((p) => p.type !== 'title'), look = lookKey(x)
  const some = nest && blocks.some((b) => b.lines.some((l) => l.kids))
  const fns = useRef<Pick<LRowP, 'down' | 'flip'>>(null as any)
  fns.current ||= {
    down: (e, r) => { const from = (e.currentTarget as Element).closest<HTMLElement>('[data-g]')!.dataset.g; dragRows(e, now.current, [r.id], { root: root.current!, sel: '.lrow', label: r.title || '…', done: (s) => dropInto(now.current, s.ids, s, [[now.current.cfg.group, s.group, from]]) }) },
    flip: (id) => { flipSub(now.current.v.id, id); re((n) => n + 1) },
  }
  return <div className="lst" ref={root}>{blocks.map((b) => { const k = b.g?.key ?? '*'; return <section key={k} data-g={k}>
    {b.g && <GrpHead x={x} g={b.g} shut={b.shut} add={() => x.add({ props: propsFor(x, [[x.cfg.group, k]]), open: true })} />}
    {!b.shut && <>{b.lines.map((l) => <LRow key={l.key} x={now} l={l} r={l.r} open={l.open} kids={l.kids} depth={l.depth} props={props} nest={some} tint={rowTint(x, l.r)} look={look} {...fns.current} />)}
      {b.left > 0 && <More n={b.left} auto={!x.inline} on={() => setMore({ ...more, [k]: (more[k] || x.cfg.limit || 50) + 50 })} />}
      {x.mayAdd && <AddLine on={() => x.add({ props: propsFor(x, [[x.cfg.group, b.g ? k : undefined]]), open: true })} />}</>}</section> })}</div>
}

/* ---------- gallery ---------- */
export function Gallery({ x }: { x: Vw }) {
  const root = useRef<HTMLDivElement>(null), now = useNow(x), [more, setMore] = useState<Record<string, number>>({})
  const g = x.cfg.group, on = g && x.props.some((p) => p.id === g.p), look = lookKey(x), step = x.cfg.limit || 50, props = x.shown.filter((p) => p.type !== 'title')
  const down = useRef((e: React.PointerEvent, r: Row) => { const from = (e.currentTarget as Element).closest<HTMLElement>('[data-g]')!.dataset.g; dragRows(e, now.current, [r.id], { root: root.current!, sel: '.card', side: true, done: (s) => dropInto(now.current, s.ids, s, [[now.current.cfg.group, s.group, from]]) }) }).current
  return <div className={cx('gal', 'cs-' + (x.cfg.cover?.size || 'm'))} ref={root}>{(on ? seenGroups(groupsOf(x, g!, x.rows), g!) : [null]).map((q) => {
    const k = q?.key ?? '*', rows = q ? q.rows : x.rows, n = more[k] || step, shut = !!q && !!g!.closed?.includes(k), add = () => x.add({ props: propsFor(x, [[g, q?.key]]), open: true })
    return <section key={k} data-g={k}>{q && <GrpHead x={x} g={q} shut={shut} add={add} />}
      {!shut && <><div className="gal-in">{rows.slice(0, n).map((r) => <Card key={r.id} x={now} r={r} props={props} tint={rowTint(x, r)} look={look} onDown={down} />)}{x.mayAdd && <button className="galadd" onClick={add}><Plus size={18} />{L('صفحة جديدة', 'New page')}</button>}</div>
        {rows.length > n && <More n={rows.length - n} auto={!x.inline} on={() => setMore({ ...more, [k]: n + Math.max(step, 50) })} />}</>}</section>
  })}</div>
}

/* ---------- feed ---------- */
export function Feed({ x }: { x: Vw }) {
  const now = useNow(x), [n, setN] = useState(0), step = Math.min(x.cfg.limit || 10, 50), k = n || step, props = x.shown.filter((p) => p.type !== 'title')
  return <div className="feed">{x.mayAdd && <button className="feed-new" onClick={() => x.add({ open: true, top: true })}><Plus size={17} />{L('اكتب بوست جديد', 'Write a new post')}</button>}
    {x.rows.slice(0, k).map((r) => <Post key={r.id} x={now} r={r} props={props} look={lookKey(x)} />)}
    {x.rows.length > k && <More n={x.rows.length - k} auto={!x.inline} on={() => setN(k + step)} />}</div>
}
const Post = memo(function Post({ x, r, props }: { x: { current: Vw }; r: Row; props: Prop[]; look: string }) {
  const v = x.current, box = useRef<HTMLElement>(null), inn = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false), [doc, setDoc] = useState<J | null>(null), [all, setAll] = useState(false), [long, setLong] = useState(false), [talk, setTalk] = useState(false)
  useT('threads:' + r.id)
  // What is inside a post is fetched as it comes near the screen, and again after someone edits it.
  useEffect(() => { const o = new IntersectionObserver((e) => { if (e.some((q) => q.isIntersecting)) { setNear(true); o.disconnect() } }, { rootMargin: '500px' }); o.observe(box.current!); return () => o.disconnect() }, [])
  useEffect(() => { if (near) loadThreads(r.id).catch(() => {}) }, [near])
  useEffect(() => { if (!near || r.empty) return; let on = true; const t = setTimeout(() => call('page.body', { id: r.id }).then((d) => on && setDoc(d)).catch(() => {}), doc ? 1500 : 0); return () => { on = false; clearTimeout(t) } }, [near, r.et])
  useEffect(() => { if (!inn.current) return; const o = new ResizeObserver(() => setLong((inn.current?.offsetHeight || 0) > 430)); o.observe(inn.current); return () => o.disconnect() }, [!!doc])
  const l = threadsOf(r.id).reduce((n, t) => n + (t.done ? 0 : t.comments.length), 0)
  return <article className="post" data-r={r.id} ref={box}>
    {r.cover && <div className="post-c" style={coverStyle(r.cover)} />}
    <header className="row"><Face id={r.cb} s={32} /><div className="sp"><b className="ell" dir="auto">{nameOf(r.cb)}</b><small className="dim">{ago(r.ct)}</small></div><Ib tip={L('خيارات', 'Options')} onClick={(e: any) => rowMenu(e.currentTarget, x.current, [r.id])}><MoreHorizontal size={17} /></Ib></header>
    <button className="post-t" onClick={(e) => x.current.open(r.id, e)}><RowTitle r={r} /></button>
    <CardProps props={props} r={r} db={v.db} may={v.may} wrap={v.cfg.wrap === true} />
    {!r.empty && <div className={cx('post-b', long && !all && 'clip')}><div ref={inn}>{doc ? <Body key={r.et} id={r.id} edit={false} json={doc} /> : <div className="skel" aria-hidden><i /><i /><i /></div>}</div></div>}
    {long && <button className="lnk post-m" onClick={() => setAll(!all)}>{all ? L('اعرض أقل', 'Show less') : L('اعرض الباقي', 'Show more')}</button>}
    <footer className="row"><button className={cx('btn sm ghost', talk && 'on')} onClick={() => setTalk(!talk)}><MessageSquare size={15} />{l ? <span className="num">{l}</span> : L('علّق', 'Comment')}</button></footer>
    {talk && <PageTalk page={r.id} may force />}
  </article>
})
