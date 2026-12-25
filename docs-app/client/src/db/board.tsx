// The board: one column for each value, cards that can be dragged between columns, and rows of sub-groups.
import { memo, useRef, useState } from 'react'
import { ChevronDown, EyeOff, MoreHorizontal, Plus } from 'lucide-react'
import type { AggFn, Color, Prop, Row } from '../../../shared/types.ts'
import { aggregate, type Group } from '../../../shared/engine.ts'
import { asOne } from '../store.ts'
import { L } from '../i18n.ts'
import { cx, drag, Ib, menu, touch, type Item } from '../ui.tsx'
import { addOpt, setProp, useNow, type Vw } from './core.tsx'
import { AddLine, canMoveIn, CardCover, CardProps, CardTools, dragRows, dropInto, groupColor, groupMenu, GroupName, groupsOf, propsFor, rowMenu, RowTitle, rowTint, seenGroups } from './groups.tsx'
import { CalcMenu } from './propmenu.tsx'
import { aggName } from './types.tsx'

export const Card = memo(function Card({ x, r, props, tint, onDown }: { x: { current: Vw }; r: Row; props: Prop[]; tint?: Color; onDown?: (e: React.PointerEvent, r: Row) => void; look: string }) {
  const v = x.current
  return <div className={cx('card', tint && 'c-' + tint + ' tinted')} data-r={r.id} role="button" tabIndex={0} onPointerDown={(e) => { if (!touch && !(e.target as Element).closest('a,button')) onDown?.(e, r) }} onClick={(e) => x.current.open(r.id, e)} onAuxClick={(e) => e.button === 1 && x.current.open(r.id, e)} onContextMenu={(e) => { if (touch) return; e.preventDefault(); rowMenu({ x: e.clientX, y: e.clientY }, x.current, [r.id]) }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) x.current.open(r.id, e) }}>
    <CardCover x={v} r={r} /><div className="card-b"><RowTitle r={r} /><CardProps props={props} r={r} db={v.db} may={v.may} wrap={v.cfg.wrap === true} /></div><CardTools x={v} r={r} /></div>
})
export const lookKey = (x: Vw) => JSON.stringify([x.cfg.cover, x.cfg.wrap, x.may])

export function Board({ x }: { x: Vw }) {
  const root = useRef<HTMLDivElement>(null), now = useNow(x)
  const [more, setMore] = useState<Record<string, number>>({}), [draft, setDraft] = useState<string | null>(null)
  const g = x.cfg.group, p = x.props.find((q) => q.id === g?.p)
  if (!g || !p) return <div className="empty"><p>{L('اختار عمود تتقسم عليه اللوحة من إعدادات العرض، التجميع.', 'Choose a property to group by in the view settings.')}</p></div>
  const all = groupsOf(x, g, x.rows), cols = seenGroups(all, g), hid = all.filter((q) => g.hidden?.includes(q.key))
  const sub = x.cfg.sub?.p && x.props.some((q) => q.id === x.cfg.sub!.p) ? x.cfg.sub : undefined
  const lanes: (Group | null)[] = sub ? seenGroups(groupsOf(x, sub, x.rows), sub) : [null]
  const look = lookKey(x), size = x.cfg.cover?.size || 'm', step = x.cfg.limit || 50
  const start = (e: React.PointerEvent, r: Row) => { const z = (e.currentTarget as Element).closest('[data-g]') as HTMLElement; dragRows(e, now.current, [r.id], { root: root.current!, sel: '.card', done: (s) => dropInto(now.current, s.ids, s, [[now.current.cfg.group, s.group, z.dataset.g], [sub, s.sub, z.dataset.s]]) }) }
  const add = (k: string, sk: string | undefined, top: boolean, first?: string) => now.current.add({ props: propsFor(x, [[g, k], [sub, sk]]), ...(top && first ? { before: first } : {}), open: true })
  const moveCol = (e: React.PointerEvent, key: string) => dragColumn(e, root.current!, key, (to, after) => { const o = cols.map((q) => q.key).filter((q) => q !== key); o.splice(o.indexOf(to) + (after ? 1 : 0), 0, key); asOne(() => { if (['select', 'multi', 'status'].includes(p.type) && x.mayDb && (g.sort || 'manual') === 'manual' && !g.order?.length) { const at = (id: string) => { const i = o.indexOf(id); return i < 0 ? 999 : i }; setProp(x.db, p.id, { opts: [...p.opts!].sort((a, b) => at(a.id) - at(b.id)) }) } x.set({ group: { ...g, sort: 'manual', order: [...o, ...hid.map((q) => q.key)] } }) }) })
  const calc = x.cfg.groupCalc
  const head = (c: Group) => <div className={cx('bh', 'c-' + groupColor(c))} data-col={c.key} key={c.key}>
    <div className="bh-n" onPointerDown={(e) => x.mayView && !touch && moveCol(e, c.key)}><GroupName g={c} tag={document.documentElement.dataset.look === 'classic'} /></div>
    <button className="bh-c num" data-tip={calc ? aggName(calc.fn) : L('عدد الصفحات', 'Number of pages')} onClick={(e) => x.mayView && groupCalc(e.currentTarget, x)}>{calc && calc.fn !== 'count_all' ? aggregate(c.rows, x.props.find((q) => q.id === calc.p), calc.fn, x.env).text || '0' : c.rows.length}</button><span className="sp" />
    <Ib className="s bh-m" tip={L('خيارات المجموعة', 'Group options')} onClick={(e: any) => groupMenu(e.currentTarget, x, 'group', c)}><MoreHorizontal size={16} /></Ib>
    {x.mayAdd && canMoveIn(x, g) && <Ib className="s" tip={L('صفحة جديدة هنا', 'New page here')} onClick={() => add(c.key, undefined, true, c.rows[0]?.id)}><Plus size={17} /></Ib>}</div>
  const closed = new Set(sub?.closed || [])
  return <div className={cx('board', 'cs-' + size, x.cfg.colorCols === true && 'tint', x.cfg.colorCols === false && 'plain', sub && 'lanes')} ref={root}>
    {sub && <div className="b-row heads">{cols.map(head)}</div>}
    {lanes.map((lane) => { const shut = !!lane && closed.has(lane.key), rows = lane ? new Set(lane.rows.map((r) => r.id)) : null; return <section key={lane ? lane.key : '*'} className="lane">
      {lane && <div className="lane-h"><button className={cx('ib s', !shut && 'open')} aria-expanded={!shut} aria-label={L('افتح أو اقفل', 'Open or close')} onClick={() => x.set({ sub: { ...sub!, closed: shut ? [...closed].filter((q) => q !== lane.key) : [...closed, lane.key] } })}><ChevronDown size={16} /></button><GroupName g={lane} /><small className="dim num">{lane.rows.length}</small><Ib className="s bh-m" tip={L('خيارات', 'Options')} onClick={(e: any) => groupMenu(e.currentTarget, x, 'sub', lane)}><MoreHorizontal size={15} /></Ib></div>}
      {!shut && <div className="b-row">{cols.map((c) => {
        const l = rows ? c.rows.filter((r) => rows.has(r.id)) : c.rows, k = c.key + '|' + (lane?.key ?? ''), n = more[k] || step
        return <div key={c.key} className={cx('bcol', 'c-' + groupColor(c))} data-g={c.key} data-s={lane?.key}>
          {!sub && head(c)}
          <div className="bcards">{l.slice(0, n).map((r) => <Card key={r.id} x={now} r={r} props={x.shown} tint={rowTint(x, r)} look={look} onDown={start} />)}
            {l.length > n && <button className="addl" onClick={() => setMore({ ...more, [k]: n + step })}><ChevronDown size={16} />{L(`كمان ${l.length - n}`, `${l.length - n} more`)}</button>}
            {x.mayAdd && canMoveIn(x, g) && <AddLine on={() => add(c.key, lane?.key, false)} />}</div></div>
      })}
        {!sub && (!!hid.length || (x.mayDb && ['select', 'multi', 'status'].includes(p.type))) && <div className="b-end">
          {!!hid.length && <><div className="bh"><span className="mut row"><EyeOff size={14} />{L('مجموعات مخفية', 'Hidden groups')}</span></div>{hid.map((h) => <button key={h.key} className="hidg" data-g={h.key} onClick={() => x.set({ group: { ...g, hidden: g.hidden!.filter((q) => q !== h.key) } })} data-tip={L('اظهرها', 'Show')}><GroupName g={h} /><small className="dim num">{h.rows.length}</small></button>)}</>}
          {x.mayDb && ['select', 'multi', 'status'].includes(p.type) && (draft === null ? <button className="addl newg" onClick={() => setDraft('')}><Plus size={16} />{L('مجموعة جديدة', 'New group')}</button> : <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) addOpt(x.db, p, draft); setDraft(null) }}><input className="inp sm" autoFocus dir="auto" value={draft} placeholder={L('اسم المجموعة', 'Group name')} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft.trim()) addOpt(x.db, p, draft); setDraft(null) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) } }} /></form>)}</div>}</div>}
    </section> })}</div>
}
/** The number beside a group's name: how many pages, or any total. */
function groupCalc(a: Element, x: Vw) {
  const now = x.cfg.groupCalc, set = (p: string, fn: AggFn) => x.set({ groupCalc: fn === 'count_all' ? undefined : { p, fn } })
  menu(a, [{ text: aggName('count_all'), on: !now, f: () => set('title', 'count_all') }, { sep: true }, ...x.props.filter((p) => p.type !== 'title' && p.type !== 'button').map((p): Item => ({ id: p.id, text: p.name, on: now?.p === p.id, hint: now?.p === p.id ? aggName(now.fn) : undefined, sub: () => <CalcMenu x={x} p={p} now={now?.p === p.id ? now.fn : 'none'} set={(f) => set(p.id, f === 'none' ? 'count_all' : f)} close={() => {}} />, subW: 220 }))], { w: 230 })
}
/** Dragging a whole column by its name. */
export function dragColumn(e: React.PointerEvent, root: HTMLElement, key: string, done: (to: string, after: boolean) => void, sel = '[data-col]') {
  let line: HTMLElement | null = null, ghost: HTMLElement | null = null, to = '', after = false
  const el = (e.currentTarget as Element).closest(sel) as HTMLElement
  const rt = getComputedStyle(root).direction === 'rtl'
  drag(e, (_x, _y, ev) => {
    if (!line) { line = document.createElement('div'); line.className = 'dropline'; ghost = document.createElement('div'); ghost.className = 'cghost txt'; ghost.append(...[...el.querySelector('.gn,.tag,.pn')?.cloneNode(true) ? [el.querySelector('.gn,.tag,.pn')!.cloneNode(true)] : []]); document.body.append(line, ghost) }
    ghost!.style.transform = `translate(${ev.clientX + 10}px, ${ev.clientY + 10}px)`
    to = ''; let d = 1e9
    for (const q of root.querySelectorAll<HTMLElement>(sel)) { if (q.dataset.col === key || !q.offsetParent) continue; const b = q.getBoundingClientRect(), m = b.left + b.width / 2, k = Math.abs(ev.clientX - m); if (k < d) { d = k; to = q.dataset.col!; after = rt ? ev.clientX < m : ev.clientX > m; Object.assign(line.style, { display: 'block', left: (after !== rt ? b.right : b.left) - 1.5 + 'px', top: b.top + 'px', width: '3px', height: Math.min(root.getBoundingClientRect().bottom, innerHeight - 20) - b.top + 'px' }) } }
  }, (moved) => { line?.remove(); ghost?.remove(); if (moved && to) done(to, after) }, 5)
}
