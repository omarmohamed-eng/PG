// Groups, cards and the menu of a row: the parts that the board, list, gallery, table and others share.
import { memo, type CSSProperties, type ReactNode } from 'react'
import { ArrowUpRight, ChevronRight, Copy, CornerUpRight, EyeOff, Link2, Maximize2, MoreHorizontal, PanelRight, PanelTop, PencilLine, Plus, Settings2, SmilePlus, Star, StarOff, Trash2 } from 'lucide-react'
import { COLORS, type Color, type GroupBy, type Prop, type Row } from '../../../shared/types.ts'
import { groupRows, isBlank, leafOk, leafReady, optOf, valueForGroup, type Env, type Group } from '../../../shared/engine.ts'
import { asOne, S, toast, UNTITLED } from '../store.ts'
import { look } from '../look.ts'
import { errText, L } from '../i18n.ts'
import { copyLink, movePop, star } from '../actions.tsx'
import { ask, cx, drag, Face, Ib, Menu, menu, PIcon, Tag, touch, type Anchor, type Item } from '../ui.tsx'
import { cname, GRADS, pickIcon } from '../pickers.tsx'
import { call } from '../api.ts'
import { go, openPage, pagePath } from '../route.ts'
import { openRow } from './open.ts'
import { dropRows, dupRows, moveRows, rowOf, setProp, setVals, type Vw } from './core.tsx'
import { editCell, Val } from './cells.tsx'
import { EDITABLE, PropIcon } from './types.tsx'

/* ---------- groups ---------- */
export const groupsOf = (x: Pick<Vw, 'props' | 'env'>, g: GroupBy, rows: Row[]): Group[] => groupRows(rows, g, x.props, x.env)
export const seenGroups = (l: Group[], g: GroupBy) => { const h = new Set(g.hidden || []); return l.filter((q) => !h.has(q.key) && (q.key !== '' || q.rows.length > 0 || l.length < 2)) }
export const groupColor = (g: Group) => (g.color && g.color !== 'default' ? g.color : 'default')
/** A group's name, drawn as its value: a coloured dot, a person, a page, or plain text. */
export function GroupName({ g, tag }: { g: Group; tag?: boolean }) {
  if (g.person) return <span className="gn"><Face id={g.person} s={20} tip={false} /><span className="ell" dir="auto">{g.name}</span></span>
  if (g.page) return <span className="gn"><PIcon icon={g.icon} s={17} /><span className="ell" dir="auto">{g.name}</span></span>
  if (g.opt || g.color) return tag ? <Tag c={g.color} dot={!!g.opt?.group || !g.opt}>{g.name}</Tag> : <span className="gn"><span className={'odot c-' + (g.color || 'default')} /><span className="ell" dir="auto">{g.name}</span></span>
  return <span className={cx('gn', g.key === '' && 'mut')}>{g.key === '' && !tag && <span className="odot c-default hollow" />}<span className="ell" dir="auto">{g.name}</span></span>
}
/** What a new row needs so that it lands in a group. */
export const propsFor = (x: Pick<Vw, 'props'>, l: [GroupBy | undefined, string | undefined][], old: Record<string, any> = {}): Record<string, any> => {
  const o: Record<string, any> = {}
  for (const [g, k] of l) { const p = g && x.props.find((q) => q.id === g.p); if (p && k !== undefined && k !== '') { const v = valueForGroup(p, g!, k, old[p.id]); if (v != null && EDITABLE.has(p.type)) o[p.id] = v } }
  return o
}
/** Whether dropping a card in another group can change its value. */
export const canMoveIn = (x: Pick<Vw, 'props' | 'd'>, g?: GroupBy) => { const p = g && x.props.find((q) => q.id === g.p); return !!p && EDITABLE.has(p.type) && p.type !== 'title' && !x.d.db.fixed?.includes(p.id) }
/** Moves rows next to another one and into its groups. */
export async function dropInto(x: Vw, ids: string[], to: { before?: string; after?: string }, groups: [GroupBy | undefined, string | undefined, string | undefined][]) {
  // A group that stands for a value nobody may change here takes no new cards.
  if (groups.some(([g, k, from]) => g && k !== undefined && k !== from && x.d.db.fixed?.includes(g.p))) { toast(errText('fixed_column'), { bad: true }); return }
  let hand = false
  if (x.sorted && (to.before || to.after)) {
    const only = groups.every(([g, k, from]) => !g || k === from)
    if (only) { if (!(await ask({ title: L('العرض ده مترتب تلقائي', 'This view is sorted'), text: L('عشان ترتب الصفوف بإيدك، نشيل الترتيب؟', 'Remove sorting so you can arrange rows by hand?'), yes: L('شيل الترتيب', 'Remove sorting') }))) return; hand = true } else to = {}
  }
  asOne(() => { if (hand) x.set({ sorts: undefined }); moveRows(x.db, ids, to, (r) => {
    const o: Record<string, any> = {}
    for (const [g, k, from] of groups) { const p = g && x.props.find((q) => q.id === g.p); if (!p || k === undefined || k === from || !canMoveIn(x, g)) continue; o[p.id] = k === '' && ['multi', 'person', 'relation'].includes(p.type) ? ((r.props[p.id] as string[]) || []).filter((q) => q !== from) : valueForGroup(p, g!, k, r.props[p.id], from) }
    return o
  }) })
}
/** What can be done with a whole group. */
export function groupMenu(a: Anchor, x: Vw, k: 'group' | 'sub', g: Group, more: Item[] = []) {
  const by = x.cfg[k]!, p = x.props.find((q) => q.id === by.p)!
  menu(a, [
    ...more,
    ...(x.mayView ? [{ text: L('اخفي المجموعة', 'Hide group'), icon: <EyeOff />, f: () => x.set({ [k]: { ...by, hidden: [...new Set([...(by.hidden || []), g.key])] } }) } as Item, { text: L('إعدادات التجميع', 'Edit groups'), icon: <Settings2 />, f: (el) => { const at = el?.isConnected ? el : a; setTimeout(() => import('./settings.tsx').then((m) => m.viewPop(at, x, k))) } } as Item] : []),
    ...(x.mayDrop && g.rows.length ? [{ text: L('امسح صفحات المجموعة', 'Delete pages in group'), icon: <Trash2 />, danger: true, f: async () => { if (await ask({ title: L(`${g.rows.length} صفحة هتروح المهملات`, `${g.rows.length} pages will move to the trash`), yes: L('امسحهم', 'Delete'), danger: true })) dropRows(x.db, g.rows.map((r) => r.id)) } } as Item] : []),
    ...(x.mayDb && g.opt ? [{ head: L('اللون', 'Colour') } as Item, ...COLORS.map((c): Item => ({ id: c, text: cname(c), icon: <span className={'csq c-' + c} style={{ background: 'var(--tb)' }} />, on: g.opt!.color === c, f: () => { setProp(x.db, p.id, { opts: p.opts!.map((o) => (o.id === g.opt!.id ? { ...o, color: c } : o)) }) } }))] : []),
  ], { w: 230 })
}

/** The line above a group. Pressing its arrow folds the group away. */
export function GrpHead({ x, g, shut, add }: { x: Vw; g: Group; shut: boolean; add?: () => void }) {
  const by = x.cfg.group!
  return <div className="grp-h"><button className={cx('ib s tgl', !shut && 'open')} aria-expanded={!shut} aria-label={L('افتح أو اقفل', 'Open or close')} onClick={() => x.set({ group: { ...by, closed: shut ? (by.closed || []).filter((k) => k !== g.key) : [...(by.closed || []), g.key] } })}><ChevronRight size={16} /></button><GroupName g={g} tag /><small className="dim num">{g.rows.length}</small>
    <span className="grp-b"><Ib className="s" tip={L('خيارات المجموعة', 'Group options')} onClick={(e: any) => groupMenu(e.currentTarget, x, 'group', g)}><MoreHorizontal size={15} /></Ib>{x.mayAdd && add && <Ib className="s" tip={L('صفحة جديدة هنا', 'New page here')} onClick={add}><Plus size={15} /></Ib>}</span></div>
}

/* ---------- colours by rule ---------- */
export function rowTint(x: Pick<Vw, 'cfg' | 'props' | 'env'>, r: Row): Color | undefined { return x.cfg.colors?.find((c) => c.on === 'row' && leafReady(c.f) && leafOk(c.f, x.props, r, x.env))?.color }
/** The colour a page carries on the calendar and the timeline: from the view's own rules, else from the column it is grouped by or its status. */
export function toneOf(x: Pick<Vw, 'cfg' | 'props' | 'env'>, r: Row): Color | undefined {
  const t = rowTint(x, r)
  if (t || look.v === 'classic') return t
  const has = (p?: Prop) => p && ['select', 'status'].includes(p.type), g = x.props.find((p) => p.id === x.cfg.group?.p)
  const p = has(g) ? g : x.props.find((q) => q.type === 'status') || x.props.find((q) => q.type === 'select')
  return p && optOf(p, r.props[p.id])?.color
}
export function propTint(x: { cfg: Vw['cfg']; props: Prop[]; env: Env }, r: Row, p: string): Color | undefined { return x.cfg.colors?.find((c) => c.on === 'prop' && c.f.p === p && leafReady(c.f) && leafOk(c.f, x.props, r, x.env))?.color }

/* ---------- cards ---------- */
const FACEY = new Set(['person', 'created_by', 'edited_by'])
/** The values under a card's title. People go to the end of the line as faces, the way the design has it. */
export const CardProps = memo(function CardProps({ props, r, db, may, wrap }: { props: Prop[]; r: Row; db: string; may: boolean; wrap?: boolean }) {
  const l = props.filter((p) => p.type === 'button' || p.type === 'checkbox' || !isBlank(p, r))
  const who = l.filter((p) => FACEY.has(p.type)), rest = l.filter((p) => !FACEY.has(p.type))
  if (!l.length) return null
  const edit = (e: React.MouseEvent, p: Prop) => { if (!may || !EDITABLE.has(p.type) || (e.target as Element).closest('a,button,.vr')) return; e.stopPropagation(); editCell({ db, p, r, el: e.currentTarget, may, mayDb: may, over: false }) }
  return <div className={cx('cps', wrap && 'wrap')}><div className="cps-l">{rest.map((p) => <span key={p.id} className={cx('cp', 't-' + p.type)} data-tip={p.name} onClick={(e) => edit(e, p)}>{p.type === 'checkbox' && <><Val p={p} r={r} db={db} may={may} /><span className="ell">{p.name}</span></>}{p.type !== 'checkbox' && <Val p={p} r={r} db={db} may={may} near />}</span>)}</div>
    {!!who.length && <div className="cps-w">{who.flatMap((p) => ((Array.isArray(r.props[p.id]) ? r.props[p.id] : [p.type === 'created_by' ? r.cb : p.type === 'edited_by' ? r.eb : null]) as string[]).filter(Boolean).slice(0, 4).map((id) => <span key={p.id + id} onClick={(e) => edit(e, p)}><Face id={id} s={24} /></span>))}</div>}</div>
})
export function coverOf(x: Pick<Vw, 'cfg'>, r: Row): { src?: string; bg?: CSSProperties } | null {
  const c = x.cfg.cover
  if (!c || c.from === 'none') return null
  if (c.from === 'prop') { const f = (r.props[c.p || ''] as any[])?.find((q) => /^image\//.test(q.mime || '') || /\.(png|jpe?g|gif|webp|svg|avif)(\?|$)/i.test(q.url)); return f ? { src: f.url } : {} }
  if (c.from === 'cover') return r.cover ? (r.cover.t === 'img' ? { src: r.cover.v, bg: { objectPosition: `center ${r.cover.y ?? 50}%` } } : { bg: { background: GRAD(r.cover.v) } }) : {}
  return r.img ? { src: r.img } : {}
}
const GRAD = (k: string) => GRADS[k] || GRADS.sand
/** The small covers that ship with the app load as thumbnails on cards. */
export const thumb = (u: string) => u.replace(/^\/covers\/(?!s-)/, '/covers/s-')
export function CardCover({ x, r }: { x: Pick<Vw, 'cfg'>; r: Row }): ReactNode {
  const c = coverOf(x, r)
  if (!c) return null
  return <div className={cx('ccv', x.cfg.cover?.fit && 'fit')}>{c.src ? <img src={thumb(c.src)} alt="" loading="lazy" draggable={false} style={c.bg} /> : c.bg ? <div style={c.bg} /> : <span><PIcon icon={r.icon} s={26} /></span>}</div>
}
export const RowTitle = ({ r, icon = true }: { r: Row; icon?: boolean }) => <span className="rt">{icon && r.icon && <PIcon icon={r.icon} s={18} />}<span className="rt-t" dir="auto">{r.title || <i className="dim">{UNTITLED()}</i>}</span></span>

/* ---------- the menu of one row, or of several ---------- */
export function rowItems(x: Vw, ids: string[], a: Anchor): Item[] {
  const id = ids[0], r = rowOf(x.db, id), one = ids.length === 1
  if (!r) return []
  const fav = S.favs.includes(id)
  return [
    ...(one && S.me?.id ? [{ text: fav ? L('شيل من المفضلة', 'Remove from favourites') : L('ضيف للمفضلة', 'Add to favourites'), icon: fav ? <StarOff /> : <Star />, f: () => { star(id, !fav) } } as Item] : []),
    ...(one ? [{ text: L('افتح جنب الصفحة', 'Open in side peek'), icon: <PanelRight />, f: () => openRow(id, 'side') }, { text: L('افتح في النص', 'Open in centre peek'), icon: <PanelTop />, f: () => openRow(id, 'center') }, { text: L('افتح كصفحة كاملة', 'Open in full page'), icon: <Maximize2 />, f: () => openPage(id) }, { text: L('افتح في تاب جديد', 'Open in new tab'), icon: <ArrowUpRight />, f: () => { go(pagePath(id), { tab: true }) } }, { sep: true }] as Item[] : []),
    ...(x.may ? [
      ...(one ? [{ text: L('غيّر الأيقونة', 'Edit icon'), icon: <SmilePlus />, f: () => { setTimeout(() => pickIcon(a, (icon) => { call('page.set', { id, icon }).catch(() => {}) }, { page: id })) } } as Item] : []),
      { text: L('عدّل قيمة', 'Edit property'), icon: <PencilLine />, subW: 250, sub: () => <PropList x={x} ids={ids} /> },
      ...(x.mayAdd ? [{ text: L('كرر', 'Duplicate'), icon: <Copy />, f: () => { dupRows(x, ids) } } as Item] : []),
      ...(one && x.mayAdd ? [{ text: L('انقل لـ', 'Move to'), icon: <CornerUpRight />, f: () => { setTimeout(() => movePop(a, id)) } } as Item] : []),
    ] as Item[] : []),
    ...(one ? [{ text: L('انسخ اللينك', 'Copy link'), icon: <Link2 />, f: () => { copyLink(id) } } as Item] : []),
    ...(x.mayDrop ? [{ sep: true }, { text: one ? L('امسح', 'Delete') : L(`امسح ${ids.length}`, `Delete ${ids.length}`), icon: <Trash2 />, danger: true, f: () => { dropRows(x.db, ids) } }] as Item[] : []),
  ]
}
/** Choosing which value to change on several rows at once. */
export function PropList({ x, ids }: { x: Vw; ids: string[] }) {
  return <Menu close={() => {}} search items={x.props.filter((p) => EDITABLE.has(p.type) && (p.type !== 'title' || ids.length === 1) && !(S.dbs.get(x.db)?.db.fixed || []).includes(p.id)).map((p): Item => ({ id: p.id, text: p.name, icon: <PropIcon p={p} />, keep: true, f: (el) => { const r = rowOf(x.db, ids[0]); if (p.type === 'checkbox') setVals(x.db, ids.map((id) => ({ id, props: { [p.id]: !r?.props?.[p.id] } }))); else if (r) editCell({ db: x.db, p, r, el, may: x.may, mayDb: x.mayDb, ids, over: false }) } }))} />
}
export const rowMenu = (a: Anchor, x: Vw, ids: string[], more: Item[] = []) => menu(a, () => [...more, ...rowItems(x, ids, a)], { w: 250 })
/** The two small buttons that show on a card when pointing at it. */
export const CardTools = ({ x, r }: { x: Vw; r: Row }) => (touch ? null : <span className="ctools" onPointerDown={(e) => e.stopPropagation()}>{x.may && !x.d.db.fixed?.includes(x.props.find((p) => p.type === 'title')!.id) && <Ib className="s" tip={L('غيّر الاسم', 'Rename')} onClick={(e: any) => { e.stopPropagation(); editCell({ db: x.db, p: x.props.find((p) => p.type === 'title')!, r, el: (e.currentTarget as Element).closest('.card,.lrow')!.querySelector('.rt') || e.currentTarget, may: true }) }}><PencilLine size={14} /></Ib>}<Ib className="s" tip={L('خيارات', 'Options')} onClick={(e: any) => { e.stopPropagation(); rowMenu(e.currentTarget, x, [r.id]) }}><MoreHorizontal size={15} /></Ib></span>)

/* ---------- dragging cards ---------- */
export interface Spot { ids: string[]; before?: string; after?: string; group?: string; sub?: string; into?: string }
/** Follows a dragged card or row, shows where it would land, and says where it was let go. */
export function dragRows(e: React.PointerEvent, x: Vw, ids: string[], o: { root: HTMLElement; sel: string; side?: boolean; label?: string; done: (s: Spot) => void }) {
  if (e.button !== 0 || !x.may) return
  const el = (e.currentTarget as Element).closest(o.sel) as HTMLElement || e.currentTarget
  let ghost: HTMLElement | null = null, line: HTMLElement | null = null, spot: Spot | null = null, zone: Element | null = null
  const sc = (n: Element | null): HTMLElement[] => { const out: HTMLElement[] = []; for (let q = n as HTMLElement | null; q; q = q.parentElement) { const s = getComputedStyle(q); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (q.scrollHeight > q.clientHeight + 2 || q.scrollWidth > q.clientWidth + 2)) out.push(q) } return out }
  const scs = sc(o.root)
  let raf = 0, mx = 0, my = 0
  const roll = () => { for (const s of scs) { const b = s.getBoundingClientRect(), z = 54; if (s.scrollHeight > s.clientHeight + 2 && mx > b.left && mx < b.right) { if (my < b.top + z && my > b.top - 60) s.scrollTop -= (b.top + z - my) / 5; if (my > b.bottom - z && my < b.bottom + 60) s.scrollTop += (my - b.bottom + z) / 5 } if (s.scrollWidth > s.clientWidth + 2 && my > b.top && my < b.bottom) { if (mx < b.left + z) s.scrollLeft -= (b.left + z - mx) / 5; if (mx > b.right - z) s.scrollLeft += (mx - b.right + z) / 5 } } raf = requestAnimationFrame(roll) }
  const place = () => {
    zone?.classList.remove('into'); zone = null; spot = null; line!.style.display = 'none'
    const hit = document.elementFromPoint(mx, my)
    const g = hit?.closest('[data-g]') as HTMLElement | null
    if (!g || !o.root.contains(g)) return
    const base = { ids, group: g.dataset.g, sub: g.dataset.s }
    const near = [...g.querySelectorAll<HTMLElement>(o.sel)].filter((q) => !ids.includes(q.dataset.r!) && q.offsetParent)
    let best: HTMLElement | null = null, after = false, d = 1e9
    for (const q of near) { const b = q.getBoundingClientRect(); const dy = my < b.top ? b.top - my : my > b.bottom ? my - b.bottom : 0, dx = mx < b.left ? b.left - mx : mx > b.right ? mx - b.right : 0; const k = dy * dy + dx * dx; if (k < d) { d = k; best = q; after = o.side ? (getComputedStyle(g).direction === 'rtl' ? mx < b.left + b.width / 2 : mx > b.left + b.width / 2) : my > b.top + b.height / 2 } }
    zone = g; g.classList.add('into')
    if (!best) { spot = base; return }
    spot = { ...base, ...(after ? { after: best.dataset.r } : { before: best.dataset.r }) }
    const b = best.getBoundingClientRect(), rt = getComputedStyle(g).direction === 'rtl'
    line!.style.display = 'block'
    if (o.side) { const lx = after !== rt ? b.right + 5 : b.left - 7; Object.assign(line!.style, { left: lx + 'px', top: b.top + 'px', width: '3px', height: b.height + 'px' }) } else {
      // Rows can be wider than the screen, so the line keeps to the part that shows.
      const rb = o.root.getBoundingClientRect(), cs = getComputedStyle(o.root), l = Math.max(b.left, rb.left + parseFloat(cs.paddingLeft) * (rt ? 0 : 1)), r = Math.min(b.right, rb.right - parseFloat(cs.paddingRight) * (rt ? 1 : 0))
      Object.assign(line!.style, { left: l + 'px', top: (after ? b.bottom : b.top - 2) + 'px', width: r - l + 'px', height: '3px' })
    }
  }
  const b0 = el.getBoundingClientRect(), ox = e.clientX - b0.left, oy = e.clientY - b0.top
  drag(e, (_dx, _dy, ev) => {
    mx = ev.clientX; my = ev.clientY
    if (!ghost) {
      ghost = document.createElement('div'); ghost.className = 'cghost'
      if (o.label) { ghost.textContent = o.label; ghost.classList.add('txt') } else { const c = el.cloneNode(true) as HTMLElement; c.style.width = b0.width + 'px'; ghost.append(c); if (ids.length > 1) { const n = document.createElement('b'); n.textContent = String(ids.length); ghost.append(n) } }
      line = document.createElement('div'); line.className = 'dropline'
      document.body.append(ghost, line)
      o.root.querySelectorAll<HTMLElement>(o.sel).forEach((q) => ids.includes(q.dataset.r!) && q.classList.add('lifted'))
      raf = requestAnimationFrame(roll)
    }
    ghost.style.transform = o.label ? `translate(${mx + 12}px, ${my + 8}px)` : `translate(${mx - ox}px, ${my - oy}px) rotate(1.5deg)`
    place()
  }, (moved) => {
    cancelAnimationFrame(raf); ghost?.remove(); line?.remove(); zone?.classList.remove('into')
    o.root.querySelectorAll('.lifted').forEach((q) => q.classList.remove('lifted'))
    if (moved && spot) o.done(spot)
  }, touch ? 9 : 4)
}
/** A row that is added at the end of a group. */
export const AddLine = ({ on, text, cls }: { on: (e: React.MouseEvent) => void; text?: string; cls?: string }) => <button className={cx('addl', cls)} onClick={on}><Plus size={16} />{text || L('صفحة جديدة', 'New page')}</button>
