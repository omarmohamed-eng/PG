// The columns of a row, on the row's own page: calm chips under its title, or the whole list with a name beside each value.
import { useRef } from 'react'
import { AlignLeft, CalendarDays, ChevronDown, ChevronUp, Copy, Eye, EyeOff, GripVertical, Link2, Pin, PinOff, Plus, Settings2, Trash2 } from 'lucide-react'
import { atLeast, type DbData, type Prop, type Row } from '../../../shared/types.ts'
import { isBlank, optOf, rawValue } from '../../../shared/engine.ts'
import { bump, local, S, setLocal, tryIt, useT } from '../store.ts'
import { call } from '../api.ts'
import { count, L } from '../i18n.ts'
import { look } from '../look.ts'
import { cx, menu, touch, type Item } from '../ui.tsx'
import { dropProp, putDb, rowOf, setDb, setProp } from './core.tsx'
import { editCell, Val } from './cells.tsx'
import { editProp, newProp } from './propmenu.tsx'
import { dragLine } from './settings.tsx'
import { PropIcon } from './types.tsx'
import { CellFill } from './aimark.tsx'
import { aiOn } from '../aistore.ts'

export interface RowOf { id: string; db: string; def?: DbData & { fixed?: string[] }; may: boolean }
/** Columns that every page has. They stay in the list, but are not worth a chip. */
const QUIET = new Set(['created_time', 'created_by', 'edited_time', 'edited_by', 'uid', 'button'])
/** The ones worth asking for on a new page, in this order. */
const FIRST = ['status', 'person', 'date', 'select', 'relation', 'multi']
/** Values that say little without the name of their column. */
const NAMED = new Set(['number', 'formula', 'rollup', 'checkbox', 'text', 'uid'])

function useRow({ id, db, def, may }: RowOf) {
  useT('db:' + db); useT('page:' + id); useT('look'); useT('rowprops')
  const d = S.dbs.get(db), data = (d?.db || def) as RowOf['def'], r = rowOf(db, id), mayDb = !!d && atLeast(d.level, 'edit') && !d.db.settings.locked && !d.page?.opt?.lock
  const props = (data?.props || []).filter((p) => p.type !== 'title'), pins = (data?.settings.layout?.pinned || []).flatMap((q) => props.find((p) => p.id === q) || [])
  const open = look.look === 'classic' || !!local('props', false), can = (p: Prop) => may && !data?.fixed?.includes(p.id)
  return { r, data, props, pins, open, mayDb, can }
}
const setOpen = (on: boolean) => { setLocal('props', on || null); bump('rowprops') }

/** What sits right under the title. */
export function RowChips(o: RowOf) {
  const { r, props, pins, open, mayDb, can } = useRow(o)
  if (!r || !props.length) return null
  const filled = props.filter((p) => !QUIET.has(p.type) && p.hideIn !== 'always' && !isBlank(p, r))
  const ask = open || pins.length ? [] : FIRST.flatMap((t) => props.filter((p) => p.type === t && isBlank(p, r) && can(p) && (p.hideIn || 'never') === 'never').slice(0, 1)).slice(0, Math.max(0, 4 - filled.length))
  const l = open || pins.length ? pins : filled.slice(0, 9)
  if (open && !l.length) return null
  return <div className="p-chips rowc">{[...l, ...ask].map((p) => <Chip key={p.id} p={p} r={r} db={o.db} may={can(p)} mayDb={mayDb} />)}{!open && <button className="chip more" onClick={() => setOpen(true)}>{L('كل الخانات', 'All properties')}<ChevronDown size={14} /></button>}</div>
}
function Chip({ p, r, db, may, mayDb }: { p: Prop; r: Row; db: string; may: boolean; mayDb: boolean }) {
  const el = useRef<HTMLSpanElement>(null), blank = isBlank(p, r), v: any = rawValue(p, r)
  if (p.type === 'button') return <Val p={p} r={r} db={db} may={may} />
  const go = () => editCell({ db, p, r, el: el.current!, may, mayDb, over: false })
  const body = blank ? <><PropIcon p={p} s={14} /><span className="ell">{p.name}</span></>
    : p.type === 'status' || p.type === 'select' || p.type === 'multi' ? (Array.isArray(v) ? v : [v]).slice(0, 4).map((q: string) => { const c = optOf(p, q); return c && <span key={q} className="ch-o"><i className={cx('odot c-' + c.color, c.color === 'default' && 'hollow')} />{c.name}</span> })
      : <>{p.type === 'date' ? <CalendarDays size={14} /> : p.type === 'url' ? <Link2 size={14} /> : p.type === 'text' ? <AlignLeft size={14} /> : null}{NAMED.has(p.type) && p.type !== 'text' && <span className="dim">{p.name}</span>}<span className="ch-v"><Val p={p} r={r} db={db} may={may} near /></span></>
  return <span ref={el} className={cx('chip', blank && 'blank', p.type === 'person' && !blank && 'who')} role={may ? 'button' : undefined} tabIndex={may ? 0 : undefined} data-tip={blank ? undefined : p.name} onClick={go} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go() } }}>{body}</span>
}

/** Every column with its name. */
export function RowProps(o: RowOf) {
  const { id, db, may } = o, { r, data, props, pins, open, mayDb, can } = useRow(o)
  const box = useRef<HTMLDivElement>(null), all = !!local('props+', false), lay = data?.settings.layout || {}
  if (!open || !r || !data) return null
  const away = (p: Prop) => p.hideIn === 'always' || ((p.hideIn === 'empty' || lay.hideEmpty) && isBlank(p, r)), rest = props.filter((p) => !pins.includes(p)), hidden = rest.filter(away), list = all ? rest : rest.filter((p) => !away(p))
  const step = (from: Element, by: number) => { const l = [...box.current!.querySelectorAll<HTMLElement>('.rp-v')]; setTimeout(() => l[l.indexOf(from as HTMLElement) + by]?.focus()) }
  const order = (from: string, to: string, after: boolean) => {
    const l = data.props.map((p) => p.id).filter((q) => q !== from)
    l.splice(l.indexOf(to) + (after ? 1 : 0), 0, from)
    if (S.dbs.get(db)) putDb({ ...S.dbs.get(db)!.db, props: l.flatMap((q) => data.props.find((p) => p.id === q) || []) })
    tryIt(call('prop.order', { db, ids: l }))
  }
  const about = (p: Prop): Item[] => {
    const pin = pins.includes(p), show = (v: Prop['hideIn'], t: string, I: any): Item => ({ text: t, icon: <I />, on: (p.hideIn || 'never') === v, f: () => { setProp(db, p.id, { hideIn: v }) } })
    return [
      { text: L('إعدادات الخانة', 'Edit property'), icon: <Settings2 />, f: (el) => { setTimeout(() => editProp(el?.isConnected ? el : box.current, { db }, p.id)) } },
      { text: pin ? L('فك التثبيت من فوق', 'Unpin from the top') : L('ثبتها تحت العنوان', 'Pin under the title'), icon: pin ? <PinOff /> : <Pin />, f: () => { setDb(db, { layout: { ...lay, pinned: pin ? pins.filter((q) => q !== p).map((q) => q.id) : [...pins.map((q) => q.id), p.id] } }) } },
      { sep: true }, show('never', L('ظاهرة دايما', 'Always show'), Eye), show('empty', L('مخفية لو فاضية', 'Hide when empty'), EyeOff), show('always', L('مخفية دايما', 'Always hide'), EyeOff), { sep: true },
      { text: L('كرر الخانة', 'Duplicate property'), icon: <Copy />, f: () => { tryIt(call('prop.dup', { db, id: p.id })) } }, { text: L('امسح الخانة', 'Delete property'), icon: <Trash2 />, danger: true, f: () => { dropProp(db, p) } },
    ]
  }
  return <div className="rp" ref={box}>
    {list.map((p) => {
      const blank = isBlank(p, r), ok = can(p), go = (el: Element) => editCell({ db, p, r, el, may: ok, mayDb, done: (k) => { if (k === 'down' || k === 'next') step(el, 1); else if (k === 'prev' || k === 'up') step(el, -1); else (el as HTMLElement).focus({ preventScroll: true }) } })
      return <div key={p.id} className="rp-r" data-k={p.id}>
        {mayDb && !touch && <span className="gr" onPointerDown={(e) => dragLine(e, '.rp-r', order)}><GripVertical size={14} /></span>}
        <button className="rp-k" disabled={!mayDb} data-tip={p.desc || undefined} onClick={(e) => menu(e.currentTarget, about(p), { w: 230 })}><PropIcon p={p} s={16} /><span className="ell" dir="auto">{p.name}</span></button>
        <div className={cx('rp-v', 't-' + p.type, blank && 'blank')} role={ok ? 'button' : undefined} tabIndex={ok ? 0 : undefined} aria-label={p.name} onClick={(e) => go(e.currentTarget)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e.currentTarget) } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1) } }}>{blank && p.type !== 'checkbox' && p.type !== 'button' ? <span className="dim">{L('فاضية', 'Empty')}</span> : <Val p={p} r={r} db={db} may={ok} />}</div>{p.ai && ok && aiOn() && <CellFill db={db} p={p} r={r.id} />}
      </div>
    })}
    <div className="rp-f">
      {!!hidden.length && <button onClick={() => { setLocal('props+', all ? null : true); bump('rowprops') }}>{all ? <ChevronUp size={15} /> : <ChevronDown size={15} />}<bdi>{all ? L('اخفي الخانات المخفية', 'Hide hidden properties') : L(`كمان ${count(hidden.length, ['خانة واحدة', 'خانتين', 'خانات', 'خانة'], ['', ''])}`, `${hidden.length} more ${hidden.length > 1 ? 'properties' : 'property'}`)}</bdi></button>}
      {mayDb && may && <button onClick={(e) => newProp(e.currentTarget, { db, v: undefined as any, props: data.props }, { anchor: (q) => box.current?.querySelector(`[data-k="${q}"] .rp-k`) || null })}><Plus size={15} />{L('ضيف خانة', 'Add a property')}</button>}
      {look.look !== 'classic' && <button onClick={() => setOpen(false)} data-id={id}><ChevronUp size={15} />{L('لم الخانات', 'Show less')}</button>}
    </div>
  </div>
}
