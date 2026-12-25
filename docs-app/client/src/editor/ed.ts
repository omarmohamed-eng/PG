// The page body on screen: one editor per open page, with shared editing, block frames and keyboard behaviour.
import type { ComponentType } from 'react'
import { EditorState, Plugin, PluginKey, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, EditorView, type NodeView, type ViewMutationRecord } from 'prosemirror-view'
import { type Node, type ResolvedPos } from 'prosemirror-model'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap, chainCommands, selectNodeBackward, selectNodeForward } from 'prosemirror-commands'
import { gapCursor } from 'prosemirror-gapcursor'
import { InputRule, inputRules } from 'prosemirror-inputrules'
import { CellSelection, columnResizing, goToNextCell, tableEditing, TableView, updateColumnsOnResize } from 'prosemirror-tables'
import { absolutePositionToRelativePosition, initProseMirrorDoc, redo, relativePositionToAbsolutePosition, undo, yCursorPlugin, ySyncPlugin, ySyncPluginKey, yUndoPlugin, yUndoPluginKey } from 'y-prosemirror'
import { bid, dirOf, schema, type J, type TextType } from '../../../shared/schema.ts'
import { answered, listSugs, said, sugOf, waits, type Item, type No } from '../../../shared/suggest.ts'
import type { Doc } from '../live.ts'
import { S } from '../store.ts'
import { keyOf, L, rtl } from '../i18n.ts'
import { aiOn, askInPage } from '../aistore.ts'
import { backspace, between, blockAt, blockSelection, caret, caretIn, childrenOf, del, duplicate, enter, find, folds, idKeeper, inCell, indent, indentCmd, isOpen, isText, isToggle, kidsOf, lineBreak, lineOf, linkUrl, newBlk, outdent, outdentCmd, outline, pickBlocks, picked, removeIds, roots, selKey, swap, toggleMark, turn, type Into } from './pm.ts'
import { hljsPlugin } from './code.ts'
import { become, keys as first, marked, offer, strikeFirst, unstruck } from './offer.ts'

export interface BP { ed: Ed; node: Node; id: string; pos: () => number; set: (a: Record<string, any>) => void; sel: boolean }
export interface Portal { key: string; dom: HTMLElement; C: ComponentType<BP>; node: Node; pos: () => number; sel: boolean; v: number }
export interface Sug { k: '/' | '@' | '[' | ':'; from: number; q: string; to: number }
export interface EdO { id: string; d?: Doc | null; json?: J; edit: boolean; comment?: boolean; /** What is written becomes a suggestion for others to answer. */ offer?: boolean; /** This person can write in no other way. */ only?: boolean; dir?: 'rtl' | 'ltr' | 'auto'; nested?: Ed | null; placeholder?: string; /** Not a page of its own, so nothing that makes pages is offered. */ local?: boolean; /** Blocks to tint as added or removed, when comparing versions. */ tint?: { ins: string[]; del: string[] } }
type Topic = 'ports' | 'state' | 'doc' | 'sug' | 'edit' | 'focus' | 'ups'

/** React parts for blocks that are more than text. Filled in by blocks.tsx, so this file stays free of React. */
export const VIEWS: Record<string, ComponentType<BP>> = {}
/** Things the editor asks the rest of the app to do. */
export const hooks = {
  title: null as null | (() => void),
  paste: null as null | ((ed: Ed, e: ClipboardEvent) => boolean),
  copy: null as null | ((ed: Ed, e: ClipboardEvent, cut: boolean) => boolean),
  drop: null as null | ((ed: Ed, e: DragEvent) => boolean),
  click: null as null | ((ed: Ed, e: MouseEvent) => boolean),
  key: null as null | ((ed: Ed, e: KeyboardEvent) => boolean),
  /** Something was done that cannot be suggested. "away" is taking something to another page. */
  no: null as null | ((ed: Ed, why: No | 'away') => void),
}

export { dirOf }
/** A change that came from somebody else, or from undoing. */
const remote = (tr: Transaction) => !!(tr.getMeta(ySyncPluginKey) as any)?.isChangeOrigin
const others = (tr: Transaction) => remote(tr) && !(tr.getMeta(ySyncPluginKey) as any).isUndoRedoOperation
const h = (tag: string, cls = '', ...kids: (HTMLElement | string)[]) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e }

/* The shared editing keeps places by the letters around them, and a block that was carried is a new block to it. So each step
   also remembers the caret by its block, and undoing puts it back where the change was made. */
type Caret = { a: [id: string, off: number]; h: [id: string, off: number] } | null
const caretKey = new PluginKey<Caret>('caret')
const caretOf = (s: EditorState): Caret => {
  const at = ($p: ResolvedPos): [string, number] | null => { const b = blockAt($p); return b && [b.node.attrs.id, $p.pos - b.pos] }
  const a = picked(s).length ? null : at(s.selection.$anchor), h = a && at(s.selection.$head)
  return a && h && { a, h }
}
const keepCaret = () => new Plugin<Caret>({
  key: caretKey,
  state: { init: () => null, apply: (_tr, _was, old) => caretOf(old) },
  view: (view) => {
    const m = yUndoPluginKey.getState(view.state)?.undoManager
    m?.on('stack-item-added', (e: any) => { e.stackItem.meta.set('caret', caretKey.getState(view.state)) })
    m?.on('stack-item-popped', (e: any) => {
      const c: Caret = e.stackItem.meta.get('caret'), { doc, tr } = view.state
      const at = ([id, off]: [string, number]) => { const f = find(doc, id); return f && doc.resolve(Math.min(f.pos + off, f.pos + f.node.nodeSize - 1)) }
      const a = c && at(c.a), h = c && at(c.h)
      if (a && h) view.dispatch(tr.setSelection(TextSelection.between(a, h)).scrollIntoView())
    })
    return {}
  },
})

const older = new WeakMap<Node, Node>()
/** Every page that is open in this tab, for work that ends while another page is showing. */
export const editors = new Set<Ed>()
export class Ed {
  id: string
  d: Doc | null
  o: EdO
  view!: EditorView
  portals = new Map<string, Portal>()
  ups = new Map<string, { p: number; url?: string; err?: string }>()
  sug: Sug | null = null
  /** Lists that open while typing take the arrow keys and Enter first. */
  keyer: null | ((e: KeyboardEvent) => boolean) = null
  dead = false
  /** Where the space that came with a mention ends. */
  spaced = -1
  /** Words kept lit while a box about them (a comment, a link, the assistant) has the keyboard. */
  private lit: { a: any; b: any; from: number; to: number } | null = null
  private subs = new Map<string, Set<() => void>>()
  private vers = new Map<string, number>()
  private wait = new Set<Topic>()
  constructor(host: HTMLElement, o: EdO) {
    this.o = o; this.id = o.id; this.d = o.d || null
    const ps: Plugin[] = []
    let doc: Node
    if (this.d) {
      const f = this.d.doc.getXmlFragment('body')
      const r = initProseMirrorDoc(f, schema)
      doc = r.doc
      ps.push(ySyncPlugin(f, { mapping: r.mapping }), yUndoPlugin(), keepCaret())
      if (S.me?.id) ps.push(yCursorPlugin(this.d.aw, { cursorBuilder: cursorOf, selectionBuilder: (u: any) => ({ style: `background-color:${u.color}2e`, class: 'y-sel' }) }))
    } else doc = schema.nodeFromJSON(o.json!)
    ps.push(...this.plugins())
    editors.add(this)
    this.view = new EditorView({ mount: host }, {
      state: EditorState.create({ doc, plugins: ps }),
      editable: () => this.o.edit,
      // Room around the line being written when the page scrolls to it: the top bar and the keyboard's own row are close by.
      scrollThreshold: { top: 12, bottom: 28, left: 0, right: 0 }, scrollMargin: { top: 30, bottom: 60, left: 0, right: 0 },
      attributes: () => ({ class: 'pbody' + (this.o.edit ? '' : ' ro') + (this.o.offer ? ' is-offer' : this.agreed ? ' is-agreed' : ''), dir: this.baseDir(), spellcheck: S.me?.prefs?.spell === false ? 'false' : 'true', 'aria-label': L('محتوى الصفحة', 'Page content'), ...(this.o.nested ? { 'data-nested': '1' } : {}) }),
      nodeViews: this.views(),
      handleKeyDown: (_v, e) => this.key(e),
      handlePaste: (_v, e) => !!hooks.paste?.(this, e),
      // Letters over several lines strike those first, and go where the caret then is.
      handleTextInput: (v, _from, _to, text) => { if (!this.strike()) return false; v.dispatch(v.state.tr.insertText(text).scrollIntoView()); return true },
      handleDOMEvents: {
        compositionstart: () => { this.strike(true); return false },
        copy: (_v, e) => !!hooks.copy?.(this, e, false),
        cut: (_v, e) => !!hooks.copy?.(this, e, true),
        drop: (_v, e) => !!hooks.drop?.(this, e),
        dragstart: (v, e) => { const s = v.state.selection; if (!(s instanceof TextSelection) || !s.$from.sameParent(s.$to)) { e.preventDefault(); return true } return false },
        focus: () => { this.emit('focus'); return false },
        blur: () => { this.emit('focus'); return false },
        click: (_v, e) => !!hooks.click?.(this, e),
      },
      dispatchTransaction: (tr) => this.send(tr),
    })
    ;(host as any).__ed = this
    this.emptyDirs()
  }
  /* ----- small event system the React parts listen to ----- */
  on(t: Topic, f: () => void) { let s = this.subs.get(t); if (!s) this.subs.set(t, (s = new Set())); s.add(f); return () => { s!.delete(f) } }
  ver = (t: Topic) => this.vers.get(t) || 0
  emit(...ts: Topic[]) {
    for (const t of ts) { if (!this.wait.size) queueMicrotask(() => { const l = [...this.wait]; this.wait.clear(); if (this.dead) return; for (const x of l) this.vers.set(x, this.ver(x) + 1); for (const x of l) for (const f of [...(this.subs.get(x) || [])]) f() }); this.wait.add(t) }
  }
  /** Every change to what is on screen comes through here. While somebody suggests, what a change did becomes a suggestion. */
  private send(tr: Transaction) {
    if (this.dead) return
    const s = this.view.state
    let t = tr
    if (tr.docChanged && !remote(tr) && !tr.getMeta('raw')) {
      const o = this.o.offer ? offer(s, tr, { by: S.me.id, at: Date.now(), id: bid() }) : unstruck(tr)
      if (typeof o === 'string') { hooks.no?.(this, o); return }
      t = o
    }
    const mine = this.o.only && others(tr) && this.sugs().filter((i) => i.by === S.me.id)
    this.view.updateState(s.apply(t))
    // Once one's suggestion is answered it is the page's own, and undoing it would be a change only others may make.
    if (mine && mine.some((i) => !this.sugs().some((x) => x.by === i.by && x.id === i.id))) yUndoPluginKey.getState(this.state)?.undoManager?.clear()
  }
  /** While suggesting: strikes what is selected over several lines, or with "all" any selected words, and leaves the caret after it. */
  strike(all = false): boolean {
    const s = this.view.state
    if (!this.o.offer) return false
    if (strikeFirst(s, (tr) => this.view.dispatch(tr))) return true
    if (!all || s.selection.empty || !(s.selection instanceof TextSelection)) return false
    this.view.dispatch(s.tr.deleteSelection())
    return true
  }
  /** Makes a link of the address before the caret. While suggesting, an address that is part of the page stays as it is. */
  link(s: EditorState): Transaction | null { const b = s.selection.$from.nodeBefore; return this.o.offer && !(b && said(b).ins) ? null : linkUrl(s) }
  private listed: { doc: Node; l: Item[] } | null = null
  /** The suggestions that wait on this page, in its order. */
  sugs(): Item[] { const doc = this.view.state.doc; if (this.listed?.doc !== doc) this.listed = { doc, l: listSugs(doc) }; return this.listed.l }
  /** Accepts suggestions or turns them down. Whoever made them hears of it from the server, which has to be told apart from this. */
  answer(list: readonly { by: string; id: string }[], ok: boolean): boolean {
    const next = answered(this.state.doc, list, ok)
    if (next === this.state.doc) return false
    this.stop()
    this.view.dispatch(become(this.state.tr, next).setMeta('raw', true))
    this.stop()
    return true
  }
  baseDir(): 'rtl' | 'ltr' { return this.o.dir === 'rtl' || this.o.dir === 'ltr' ? this.o.dir : rtl() ? 'rtl' : 'ltr' }
  set(o: Partial<EdO>) {
    const was = this.o, plain = this.agreed, now = (this.o = { ...was, ...o })
    if (was.edit === now.edit && was.offer === now.offer && was.dir === now.dir && was.comment === now.comment) return
    if (was.offer !== now.offer) this.stop()
    // Blocks that something is suggested about look different to those who only read.
    this.view.setProps(plain !== this.agreed && waits(this.state.doc) ? { nodeViews: this.views() } : {})
    if (was.dir !== now.dir) this.emptyDirs(true)
    this.emit('edit', 'ports')
  }
  /** Whoever only reads sees the page as it was agreed, without what waits on it. */
  get agreed() { return !!this.d && !this.o.edit && !this.o.comment }
  /** A block as this person sees it. */
  shown(n: Node): Node {
    const g = this.agreed && sugOf(n)?.set
    if (!g) return n
    let o = older.get(n)
    if (!o) older.set(n, (o = n.type.create({ ...n.attrs, ...g.was, id: n.attrs.id }, n.content, n.marks)))
    return o
  }
  destroy() { this.dead = true; editors.delete(this); this.view.destroy(); this.portals.clear(); for (const u of this.ups.values()) if (u.url) URL.revokeObjectURL(u.url) }
  get state() { return this.view.state }
  json(): J { return this.view.state.doc.toJSON() as J }
  /** Runs a change. Returning false drops it. */
  edit(f: (tr: Transaction) => any, o: { focus?: boolean; stop?: boolean } = {}): boolean {
    const tr = this.state.tr
    if (f(tr) === false) return false
    if (o.stop !== false) this.stop()
    this.view.dispatch(tr)
    if (o.focus) this.view.focus()
    return true
  }
  hold(from = this.state.selection.from, to = this.state.selection.to) {
    const y = ySyncPluginKey.getState(this.state)?.binding
    const rel = (p: number) => (y ? absolutePositionToRelativePosition(p, y.type, y.mapping) : null)
    this.lit = { a: rel(from), b: rel(to), from, to }
    this.redraw()
  }
  /** Where the kept words are now, after whatever others typed meanwhile. */
  held(): [number, number] | null {
    const l = this.lit
    if (!l) return null
    const y = ySyncPluginKey.getState(this.state)?.binding
    if (!y || !l.a) return [l.from, l.to]
    const a = relativePositionToAbsolutePosition(y.doc, y.type, l.a, y.mapping), b = relativePositionToAbsolutePosition(y.doc, y.type, l.b, y.mapping)
    return a == null || b == null || b <= a ? null : [a, b]
  }
  /** The end of the kept words, or the kept place when no words were chosen. */
  keptAt(): number | null {
    const l = this.lit
    if (!l) return null
    const y = ySyncPluginKey.getState(this.state)?.binding
    return !y || !l.b ? l.to : relativePositionToAbsolutePosition(y.doc, y.type, l.b, y.mapping)
  }
  release() { if (!this.lit) return; this.lit = null; if (!this.dead) this.redraw() }
  redraw() { this.view.dispatch(this.state.tr.setMeta('sug', 1)) }
  /** Ends the current undo step, so the next change can be undone by itself. */
  stop() { yUndoPluginKey.getState(this.state)?.undoManager?.stopCapturing() }
  run(c: Command) { return c(this.state, (tr) => this.view.dispatch(tr), this.view) }
  undo() { this.run(undo as any) }
  redo() { this.run(redo as any) }
  el(id: string): HTMLElement | null { return this.view.dom.querySelector(`[data-id="${CSS.escape(id)}"]`) }
  /** "raw" changes the page itself, also while this person suggests. */
  attrs(id: string, a: Record<string, any>, raw = false) { this.edit((tr) => { const f = find(tr.doc, id); if (!f) return false; tr.setNodeMarkup(f.pos, null, { ...f.node.attrs, ...a }); if (raw) tr.setMeta('raw', true); return true }, { stop: false }) }
  picked() { return picked(this.state) }
  pick(ids: string[] | null, a?: string, hd?: string) { this.view.dispatch(pickBlocks(this.state.tr, ids, a, hd)); if (ids?.length && !this.view.hasFocus()) this.view.focus() }
  /** The blocks a command is about: the chosen ones, or the one with the cursor. */
  current(): string[] {
    const p = this.picked()
    if (p.length) return p
    const { from, to, $from } = this.state.selection
    const out: string[] = []
    if (from !== to) this.state.doc.nodesBetween(from, to, (n) => { if (n.type.spec.group === 'block' && n.attrs.id && n.type.name !== 'cols') out.push(n.attrs.id); return !n.isTextblock && n.type.name !== 'table' })
    if (out.length) { const a = blockAt($from); return a ? out.filter((i) => find(this.state.doc, i)!.pos >= a.pos) : out }
    const b = blockAt($from)
    return b?.node.attrs.id ? [b.node.attrs.id] : []
  }
  focus(at: 'start' | 'end' | string = 'end') {
    const s = this.state
    const tr = at === 'start' ? s.tr.setSelection(Selection.atStart(s.doc)) : at === 'end' ? s.tr.setSelection(Selection.atEnd(s.doc)) : caretIn(s.tr, at)
    this.view.focus()
    this.view.dispatch(tr.scrollIntoView())
  }
  /** From the title: moves the rest of the title into a new first line. */
  fromTitle(text: string) {
    const f = this.state.doc.firstChild!
    if (!text && isText(f) && f.attrs.t === 'p' && !lineOf(f).content.size && !kidsOf(f).length) { this.focus('start'); return }
    const n = newBlk('p', text ? schema.text(text) : null)
    this.view.focus()
    this.view.dispatch(caretIn(this.state.tr.insert(0, n), n.attrs.id, 'start').scrollIntoView())
  }
  isBlank() { const d = this.state.doc; const f = d.firstChild!; return d.childCount === 1 && isText(f) && f.attrs.t === 'p' && !lineOf(f).content.size && !kidsOf(f).length }
  /** Puts new blocks where the cursor is: an empty line is replaced, otherwise they go under the block. */
  insert(bs: Node[], o: { after?: string; before?: string; focus?: boolean } = {}): string {
    this.edit((tr) => {
      const at = o.after || o.before
      const f = at ? find(tr.doc, at) : blockAt(tr.selection.$from)
      if (!f) { tr.insert(tr.doc.content.size, bs) } else if (o.before) tr.insert(f.pos, bs)
      else if (!at && isText(f.node) && f.node.attrs.t === 'p' && !lineOf(f.node).content.size && !kidsOf(f.node).length && !inCell(tr.selection.$from)) tr.replaceWith(f.pos, f.pos + f.node.nodeSize, bs)
      else tr.insert(f.pos + f.node.nodeSize, bs)
      const l = bs[bs.length - 1]
      if (o.focus !== false && l.attrs.id) {
        // After something that holds no text, writing goes on in the line below it.
        if (l.isAtom && ['divider', 'toc', 'crumbs', 'page', 'button', 'db'].includes(l.type.name)) {
          const g = find(tr.doc, l.attrs.id)!
          const nx = tr.doc.resolve(g.pos + g.node.nodeSize).nodeAfter
          if (!nx || (l.type.name === 'db' && !isText(nx))) { const p = newBlk(); tr.insert(g.pos + g.node.nodeSize, p); caretIn(tr, p.attrs.id, 'start') } else if (isText(nx)) caretIn(tr, nx.attrs.id, 'start'); else caretIn(tr, l.attrs.id)
        } else caretIn(tr, bs[0].attrs.id, bs.length > 1 || isText(l) ? 'end' : 'end')
      }
      return true
    })
    if (o.focus !== false) this.view.focus()
    return bs[0].attrs.id
  }
  turn(ids: string[], to: Into, a?: any) { this.edit((tr) => { const s = tr.selection; turn(tr, ids, to, a); if (!tr.docChanged) return false; if (ids.length === 1 && s.empty && !this.picked().length) caretIn(tr, ids[0], Math.max(0, s.$from.parentOffset)); return true }) }
  remove(ids: string[]) { this.edit((tr) => { const r = roots(tr.doc, ids); if (!r.length) return false; const at = r[0].pos; removeIds(tr, ids); pickBlocks(caret(tr, at, -1), null); return true }) }
  color(ids: string[], c: string | null) { this.edit((tr) => { for (const id of ids) { const f = find(tr.doc, id); if (f && 'c' in f.node.attrs) tr.setNodeMarkup(f.pos, null, { ...f.node.attrs, c: c || (f.node.attrs.t === 'callout' ? 'default_background' : null) }) } return tr.docChanged }); try { localStorage.setItem('dt:lastc', 'b' + (c || '')) } catch { /* private window */ } }

  /* ----- decorations and state watching ----- */
  private plugins(): Plugin[] {
    const ed = this
    const look = new Plugin({
      key: new PluginKey('look'),
      props: {
        decorations(s) {
          const out: Decoration[] = []
          const ids = picked(s)
          for (const k of ['ins', 'del'] as const) for (const id of ed.o.tint?.[k] || []) { const f = find(s.doc, id); if (f) out.push(Decoration.node(f.pos, f.pos + f.node.nodeSize, { class: 'was-' + k })) }
          for (const id of ids) { const f = find(s.doc, id); if (f) out.push(Decoration.node(f.pos, f.pos + f.node.nodeSize, { class: 'picked' })) }
          for (const [from, to, is] of marked(s.doc)) out.push(Decoration.node(from, to, { class: is }))
          if (!ids.length && ed.o.edit && s.selection.empty) { const f = blockAt(s.selection.$from); if (f && isText(f.node) && !lineOf(f.node).content.size) out.push(Decoration.node(f.pos, f.pos + f.node.nodeSize, { class: 'here' })) }
          const lit = ed.view && ed.held()
          if (lit && lit[1] <= s.doc.content.size) out.push(Decoration.inline(lit[0], lit[1], { class: 'held' }))
          if (ed.sug) { const a = ed.sug.from, b = Math.min(s.selection.head, s.doc.content.size); if (b > a) out.push(Decoration.inline(a, b, { class: 'sug' + (b - a === 1 ? ' only' : ''), 'data-ph': L('اكتب للبحث', 'Type to search') })) }
          return DecorationSet.create(s.doc, out)
        },
      },
      view: () => ({
        update(v, was) {
          if (v.state.doc !== was.doc) { ed.emptyDirs(); ed.emit('doc') }
          ed.watch(was)
          ed.emit('state')
        },
      }),
    })
    // How wide the columns of a table are cannot be suggested.
    const widths = columnResizing({ handleWidth: 5, cellMinWidth: 60, defaultCellMinWidth: 120, View: null as any }), on = widths.props.handleDOMEvents as Record<string, (v: EditorView, e: Event) => any>
    for (const k of ['mousemove', 'mousedown']) { const f = on[k]; on[k] = (v, e) => !ed.o.offer && f(v, e) }
    return [
      blockSelection(),
      look,
      idKeeper(remote),
      rules(this),
      hljsPlugin(),
      keymap(this.keys()),
      widths,
      tableEditing(),
      gapCursor(),
      keymap(baseKeymap),
    ]
  }
  /** Empty lines take the direction of the line above, so a new line opens on the side people are writing on. */
  emptyDirs(all = false) {
    const root = this.view?.dom
    if (!root) return
    const base = this.baseDir()
    for (const e of root.querySelectorAll<HTMLElement>(all ? '.blk' : '.blk[data-e="1"]')) {
      if (this.o.dir === 'rtl' || this.o.dir === 'ltr') { if (e.dir !== this.o.dir) e.dir = this.o.dir; continue }
      if (e.dataset.e !== '1') { const t = dirOf(e.querySelector('.line')?.textContent || ''); if (t && e.dir !== t) e.dir = t; continue }
      let p = e.previousElementSibling as HTMLElement | null
      while (p && !p.dir) p = p.previousElementSibling as HTMLElement | null
      const d = p?.dir || (e.parentElement?.closest('.blk[dir]') as HTMLElement | null)?.dir || base
      if (e.dir !== d) e.dir = d
    }
  }

  /* ----- "/", "@", "[[" and ":" ----- */
  private watch(was: EditorState) {
    const s = this.state
    const sel = s.selection
    const $h = sel.$head
    if (this.sug) {
      const g = this.sug
      const ok = sel.empty && $h.pos > g.from && $h.parent.isTextblock && $h.start() <= g.from && g.from < s.doc.content.size && this.view.hasFocus()
      if (!ok) { this.shut(); return }
      const t = s.doc.textBetween(g.from, $h.pos, '\n', '\ufffc')
      if (!TRIG[g.k].test(t) || t.includes('\n') || t.length > 60) { this.shut(); return }
      const q = t.slice(g.k === '[' ? 2 : 1)
      if (q !== g.q || g.to !== $h.pos) { this.sug = { ...g, q, to: $h.pos }; this.emit('sug') }
      return
    }
    if (!this.o.edit || s.doc === was.doc || !sel.empty || s.doc.content.size <= was.doc.content.size || !this.view.hasFocus() || $h.parent.type.spec.code || $h.parent.type.name !== 'line') return
    const t = $h.parent.textBetween(Math.max(0, $h.parentOffset - 40), $h.parentOffset, '\n', '\ufffc')
    // Only while this person is typing: a change from someone else leaves the character before the cursor as it was.
    if (was.selection.head >= $h.pos) return
    const m = /(?:^|[\s\ufffc(])([/\\])$/.exec(t) || /(?:^|[\s\ufffc(])(@)$/.exec(t) || /(\[\[)$/.exec(t) || /(?:^|\s)(:[\p{L}\d_+-]{2,})$/u.exec(t)
    if (!m || $h.marks().some((x) => x.type.name === 'code')) return
    const k = m[1][0] === '\\' ? '/' : (m[1][0] as Sug['k'])
    this.sug = { k, from: $h.pos - m[1].length, q: k === ':' ? m[1].slice(1) : '', to: $h.pos }
    this.emit('sug')
    // Drawn again so the typed sign is marked.
    queueMicrotask(() => { if (!this.dead && this.sug) this.view.dispatch(this.state.tr.setMeta('sug', 1)) })
  }
  shut() { if (!this.sug) return; this.sug = null; this.emit('sug'); queueMicrotask(() => { if (!this.dead) this.view.dispatch(this.state.tr.setMeta('sug', 1)) }) }
  /** Takes the typed trigger and search words out of the text. */
  eat(): void { const g = this.sug; if (!g) return; this.stop(); this.view.dispatch(this.state.tr.delete(g.from, this.state.selection.head)); this.shut() }
  openSlash(id?: string) {
    if (id) { this.view.focus(); this.view.dispatch(caretIn(this.state.tr, id)) }
    this.view.focus()
    const p = this.state.selection.from
    this.view.dispatch(this.state.tr.insertText('/', p))
  }

  /* ----- keyboard ----- */
  /** Escape lets go of the chosen blocks. In a page opened over another it leaves the text too, and that closes the page. */
  private letGo() { this.pick(null); if (!this.view.dom.closest('.in-peek')) return true; this.view.dom.blur(); return false }
  private key(e: KeyboardEvent): boolean {
    if (!e.isComposing && this.keyer?.(e)) return true
    if (hooks.key?.(this, e)) return true
    const ids = this.picked()
    if (!ids.length) {
      if (e.key === 'Escape') { const f = blockAt(this.state.selection.$from); if (this.state.selection instanceof CellSelection) return false; if (f?.node.attrs.id) { this.pick([f.node.attrs.id]); return true } }
      return false
    }
    if (e.isComposing) return false
    const mod = e.ctrlKey || e.metaKey
    const st = this.state
    const cur = selKey.getState(st)!
    const o = outline(st.doc)
    const at = (id: string) => o.findIndex((x) => x.node.attrs.id === id)
    const go = (d: number) => {
      const from = at(cur.h)
      let i = from
      if (!e.shiftKey) { const l = ids.map(at).filter((x) => x >= 0); i = d < 0 ? Math.min(...l) - 1 : Math.max(...l) + 1; if (o[i]) this.pick([o[i].node.attrs.id]) } else { i = from + d; if (o[i]) { const n = o[i].node.attrs.id; this.pick(between(st.doc, cur.a, n), cur.a, n) } }
      if (o[i]) this.el(o[i].node.attrs.id)?.scrollIntoView({ block: 'nearest' })
      return true
    }
    if (!this.o.edit) { if (e.key === 'ArrowUp') return go(-1); if (e.key === 'ArrowDown') return go(1); if (e.key === 'Escape') return this.letGo(); return false }
    if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { this.shift(ids, e.key === 'ArrowUp'); return true }
    if (e.key === 'ArrowUp' && !mod) return go(-1)
    if (e.key === 'ArrowDown' && !mod) return go(1)
    if (e.key === 'Escape') return this.letGo()
    if (e.key === 'Backspace' || e.key === 'Delete') { this.remove(ids); return true }
    if (e.key === 'Tab') { this.edit((tr) => { const ok = (e.shiftKey ? outdent : indent)(tr, ids); if (ok) pickBlocks(tr, ids); return ok }); return true }
    if (e.key === 'Enter' && !mod) { const f = find(st.doc, ids[ids.length - 1]); if (f) { if (isText(f.node) || f.node.type.name === 'pre') this.edit((tr) => { caretIn(pickBlocks(tr, null), f.node.attrs.id) }); else { const n = newBlk(); this.edit((tr) => { tr.insert(f.pos + f.node.nodeSize, n); caretIn(pickBlocks(tr, null), n.attrs.id) }) } } return true }
    if (mod && keyOf(e) === 'a') { this.pick(roots(st.doc, childrenOf(st.doc).map((n) => n.attrs.id)).map((r) => r.node.attrs.id)); return true }
    // Letters typed while blocks are chosen do nothing, so a stray key never wipes them out.
    if (!mod && !e.altKey && e.key.length === 1) return true
    return false
  }
  /** Moves blocks one place up or down. What was chosen, or the caret, goes along. */
  shift(ids: string[], up: boolean) {
    const had = this.picked().length, s = this.state.selection, b = blockAt(s.$from), off = b ? s.from - b.pos : 0
    this.edit((tr) => {
      if (!swap(tr, ids, up)) return false
      const f = !had && find(tr.doc, ids[0])
      if (had) pickBlocks(tr, ids); else if (f) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(f.pos + off, tr.doc.content.size))))
      tr.scrollIntoView()
    })
  }
  private keys(): Record<string, Command> {
    const ed = this
    const ids = (f: (ids: string[]) => void): Command => () => { const i = ed.current(); if (!i.length || !ed.o.edit) return false; f(i); return true }
    const m = (n: string, a?: any): Command => (s, d) => (ed.o.edit ? (s.selection.empty && ed.picked().length ? ids((l) => ed.markAll(l, n, a))(s, d) : toggleMark(n, a)(s, d)) : false)
    const into = (t: Into): Command => ids((i) => ed.turn(i, t))
    const moveUD = (up: boolean): Command => ids((i) => ed.shift(i, up))
    // The browser gives up on these keys when the page begins or ends with something that is not text, such as a table of data.
    const edge = (end: boolean, more = false): Command => (s, d) => {
      const { doc } = s
      let at = end ? doc.content.size : 0, to: Selection | null = null
      while ((to = Selection.findFrom(doc.resolve(at), end ? -1 : 1, true))) {
        const b = blockAt(to.$head), el = b && ed.el(b.node.attrs.id)
        if (!b || !el || el.getClientRects().length) break
        // Inside something folded: on to the text before or after it.
        at = end ? b.pos : b.pos + b.node.nodeSize
      }
      if (!to) return false
      d?.(s.tr.setSelection(more ? TextSelection.between(s.selection.$anchor, to.$head) : to).scrollIntoView())
      return true
    }
    // While somebody suggests, what is selected over several lines is struck before a key does its own work.
    const offering = (c: Command): Command => (s, d, v) => !!ed.o.offer && c(s, d, v)
    const after = (c: Command): Command => (s, d, v) => (d && v && offering(strikeFirst)(s, d, v) ? (c(v.state, d, v), true) : c(s, d, v))
    const k: Record<string, Command> = {
      'Ctrl-Home': edge(false), 'Ctrl-End': edge(true), 'Ctrl-Shift-Home': edge(false, true), 'Ctrl-Shift-End': edge(true, true), 'Cmd-ArrowUp': edge(false), 'Cmd-ArrowDown': edge(true),
      Enter: chainCommands(inPre('\n'), (s, d, v) => { const l = d && v && ed.link(s), go = chainCommands(offering(first.Enter), enter); if (!l) return go(s, d, v); ed.stop(); v.dispatch(l); return go(v.state, v.dispatch, v) }), 'Shift-Enter': chainCommands(inPre('\n'), after(lineBreak)),
      Backspace: chainCommands(offering(first.Backspace), backspace, selectNodeBackward), 'Mod-Backspace': chainCommands(offering(strikeFirst), emptyOnly(backspace)), Delete: chainCommands(offering(first.Delete), del, selectNodeForward),
      Tab: chainCommands(inPre('  '), goToNextCell(1), tableEnd, indentCmd), 'Shift-Tab': chainCommands(unPre, goToNextCell(-1), outdentCmd),
      'Mod-z': (s, _d, v) => undo(s) || !!v, 'Mod-Shift-z': (s, _d, v) => redo(s) || !!v, 'Mod-y': (s, _d, v) => redo(s) || !!v,
      'Mod-b': m('b'), 'Mod-i': m('i'), 'Mod-u': m('u'), 'Mod-Shift-s': m('s'), 'Mod-Shift-x': m('s'), 'Mod-e': m('code'),
      'Mod-Shift-h': () => { let c = ''; try { c = localStorage.getItem('dt:lastc') || '' } catch { /* private window */ } if (!c || !ed.o.edit) return true; if (ed.state.selection.empty) ed.color(ed.current(), c.slice(1) || null); else if (c.slice(1)) ed.run(toggleMark(c.endsWith('_background') ? 'bg' : 'fg', { c: c.slice(1).replace('_background', '') })); return true },
      'Mod-d': ids((i) => { ed.dup(i) }),
      'Mod-j': () => { if (!ed.o.edit || !aiOn()) return false; askInPage(ed, 'edit'); return true },
      'Mod-Shift-ArrowUp': moveUD(true), 'Mod-Shift-ArrowDown': moveUD(false),
      'Mod-Enter': ids((i) => { const f = find(ed.state.doc, i[0]); if (!f) return; if (isText(f.node) && f.node.attrs.t === 'todo') { const on = !f.node.attrs.chk; ed.edit((tr) => { for (const x of i) { const g = find(tr.doc, x); if (g && isText(g.node) && g.node.attrs.t === 'todo') tr.setNodeMarkup(g.pos, null, { ...g.node.attrs, chk: on }) } }) } else if (isToggle(f.node)) ed.fold(i[0]); else if (f.node.isAtom) (ed.el(i[0])?.querySelector('button,a,[data-go]') as HTMLElement | null)?.click() }),
      'Mod-a': (s, _d, v) => { const f = blockAt(s.selection.$from); if (!f) return false; if (f.node.type.name === 'pre' && s.selection.to - s.selection.from < f.node.content.size) { v!.dispatch(s.tr.setSelection(TextSelection.create(s.doc, f.pos + 1, f.pos + f.node.nodeSize - 1))); return true } if (isText(f.node)) { const a = f.pos + 2, b = a + lineOf(f.node).content.size; if ((s.selection.from > a || s.selection.to < b) && b > a) { v!.dispatch(s.tr.setSelection(TextSelection.create(s.doc, a, b))); return true } } ed.pick([f.node.attrs.id]); return true },
    }
    k['Shift-Backspace'] = k.Backspace
    for (const x of ['Alt-Backspace', 'Mod-Delete', 'Alt-Delete']) k[x] = offering(strikeFirst)
    const T: Into[] = ['p', 'h1', 'h2', 'h3', 'todo', 'bullet', 'number', 'toggle', 'pre']
    T.forEach((t, i) => { k[`Mod-Alt-${i}`] = into(t); k[`Mod-Shift-${i}`] = into(t) })
    return k
  }
  fold(id: string, on?: boolean) {
    const f = find(this.state.doc, id)
    if (!f) return
    const open = on ?? !isOpen(f.node)
    folds.set(id, open)
    const e = this.el(id)
    if (e) { e.dataset.open = open ? '1' : '0'; e.querySelector('.mk .tri')?.setAttribute('aria-expanded', String(open)) }
    // The cursor may not stay inside something that is now hidden.
    if (!open) { const { from } = this.state.selection; const a = f.pos + 2 + lineOf(f.node).content.size; if (from > a && from < f.pos + f.node.nodeSize) this.view.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, a))) }
    this.emit('state')
  }
  markAll(ids: string[], n: string, a?: any) {
    this.edit((tr) => {
      const rs: [number, number][] = []
      for (const r of roots(tr.doc, ids)) tr.doc.nodesBetween(r.pos, r.pos + r.node.nodeSize, (x, p) => { if (x.type.name === 'line' && x.content.size) rs.push([p + 1, p + 1 + x.content.size]); return !x.isTextblock })
      const t = schema.marks[n]
      const all = rs.every(([f, e]) => { let y = true; tr.doc.nodesBetween(f, e, (x) => { if (x.isText && !t.isInSet(x.marks)) y = false }); return y })
      for (const [f, e] of rs) if (all) tr.removeMark(f, e, t); else tr.addMark(f, e, t.create(a))
      pickBlocks(tr, ids)
      return tr.docChanged
    })
  }
  /** Copies blocks in place. Pages and databases inside are really copied, not just linked twice. */
  dup: (ids: string[]) => any = (ids) => { let n: string[] = []; this.edit((tr) => { n = duplicate(tr, ids); if (n.length) pickBlocks(tr, n); return n.length > 0 }) }

  /* ----- how each block is drawn ----- */
  private views(): Record<string, any> {
    const ed = this
    const atom = (n: Node, _v: EditorView, gp: () => number | undefined) => new AtomView(ed, n, gp)
    const out: Record<string, any> = {
      blk: (n: Node, _v: EditorView, gp: () => number | undefined) => new TextView(ed, n, gp),
      pre: (n: Node, _v: EditorView, gp: () => number | undefined) => new HeadView(ed, n, gp, 'pre'),
      tabs: (n: Node, _v: EditorView, gp: () => number | undefined) => new HeadView(ed, n, gp, 'tabs'),
      cols: (n: Node, _v: EditorView, gp: () => number | undefined) => new ColsView(ed, n, gp),
      table: (n: Node, v: EditorView, gp: () => number | undefined) => new GridView(ed, n, v, gp),
      mention: (n: Node, _v: EditorView, gp: () => number | undefined) => new InlineView(ed, n, gp, 'mention'),
      imath: (n: Node, _v: EditorView, gp: () => number | undefined) => new InlineView(ed, n, gp, 'imath'),
    }
    for (const t of ['divider', 'media', 'bookmark', 'embed', 'math', 'toc', 'crumbs', 'page', 'db', 'button', 'synced']) out[t] = atom
    return out
  }
}

const TRIG: Record<Sug['k'], RegExp> = { '/': /^[/\\][^/]*$/, '@': /^@/, '[': /^\[\[/, ':': /^:[^:\s]*$/ }
const cursorOf = (u: any) => { const c = h('span', 'y-cur'); c.style.borderColor = u.color; const t = h('span', 'y-name', u.name || ''); t.style.background = u.color; c.append('\u2060', t, '\u2060'); return c }
const inPre = (s: string): Command => (st, d) => { if (!st.selection.$from.parent.type.spec.code) return false; const { $from, from, to } = st.selection; const ls = s === '\n' ? '\n' + (/^[ \t]*/.exec($from.parent.textContent.slice(0, $from.parentOffset).split('\n').pop()!)![0]) : s; d?.(st.tr.insertText(ls, from, to).scrollIntoView()); return true }
const unPre: Command = (st, d) => { const { $from } = st.selection; if (!$from.parent.type.spec.code) return false; const t = $from.parent.textContent; const a = t.lastIndexOf('\n', $from.parentOffset - 1) + 1; const n = /^( {1,2}|\t)/.exec(t.slice(a))?.[0].length || 0; if (n) d?.(st.tr.delete($from.start() + a, $from.start() + a + n)); return true }
const emptyOnly = (c: Command): Command => (s, d, v) => (s.selection.empty && s.selection.$from.parentOffset === 0 ? c(s, d, v) : false)
/** Tab in the last cell of a table adds a row. */
const tableEnd: Command = (s, d, v) => { if (!inCell(s.selection.$from)) return false; import('prosemirror-tables').then((t) => { t.addRowAfter(v!.state, v!.dispatch); t.goToNextCell(1)(v!.state, v!.dispatch) }); return !!d || true }

/* ---------- frames ---------- */
type GP = () => number | undefined
const sameC = (e: HTMLElement, c: string | null | undefined) => {
  const want = !c || c === 'default_background' ? '' : c.endsWith('_background') ? 'bg-' + c.slice(0, -11) : 'fg-' + c
  if (e.dataset.cc === want) return
  if (e.dataset.cc) e.classList.remove(e.dataset.cc)
  if (want) e.classList.add(want)
  if (want) e.dataset.cc = want; else delete e.dataset.cc
}
class TextView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  mk: HTMLElement
  node: Node
  ed: Ed
  gp: GP
  kind = ''
  constructor(ed: Ed, n: Node, gp: GP) {
    this.ed = ed; this.node = n; this.gp = gp
    this.mk = h('div', 'mk'); this.mk.contentEditable = 'false'
    this.contentDOM = h('div', 'ct')
    this.dom = h('div', 'blk', this.mk, this.contentDOM)
    this.dom.dataset.b = '1'
    this.paint(n)
  }
  paint(b: Node) {
    const n = this.ed.shown(b), a = n.attrs, d = this.dom, line = lineOf(n)
    if (d.dataset.t !== a.t) d.dataset.t = a.t
    if (d.dataset.id !== a.id) d.dataset.id = a.id || ''
    sameC(d, a.c)
    const empty = line.content.size ? '0' : '1'
    if (d.dataset.e !== empty) d.dataset.e = empty
    const kids = n.childCount > 1 ? '1' : '0'
    if (d.dataset.k !== kids) d.dataset.k = kids
    const tog = isToggle(n)
    if (tog) { d.dataset.tog = '1'; d.dataset.open = folds.open.has(a.id) ? '1' : '0' } else if (d.dataset.tog) { delete d.dataset.tog; delete d.dataset.open }
    if (a.t === 'todo') d.dataset.chk = a.chk ? '1' : '0'; else delete d.dataset.chk
    d.style.counterReset = a.t === 'number' && a.st != null ? `n ${+a.st - 1}` : ''
    d.style.textAlign = a.al || ''
    const mode = this.ed.o.dir
    if (mode === 'rtl' || mode === 'ltr') { if (d.dir !== mode) d.dir = mode } else { const t = dirOf(line.textBetween(0, Math.min(200, line.content.size), ' ', (x) => (x.type.name === 'mention' ? x.attrs.text || '' : ''))); if (t && d.dir !== t) d.dir = t }
    const icon = a.t === 'callout' ? JSON.stringify(a.icon) : ''
    const kind = a.t + (tog ? 'T' : '') + icon
    if (kind !== this.kind) { this.kind = kind; this.marker(n, tog) }
    const box = this.mk.firstElementChild as HTMLElement | null
    if (a.t === 'todo' && box) box.setAttribute('aria-checked', String(!!a.chk))
    if (tog && box) box.setAttribute('aria-expanded', String(folds.open.has(a.id)))
  }
  marker(n: Node, tog: boolean) {
    const t = n.attrs.t, mk = this.mk
    this.ed.portals.delete('ci' + this.key) && this.ed.emit('ports')
    mk.replaceChildren()
    if (tog) { const b = h('button', 'tri'); b.setAttribute('aria-label', L('افتح أو اقفل', 'Open or close')); b.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M5 3l7 5-7 5z" fill="currentColor"/></svg>'; b.onclick = () => this.ed.fold(this.node.attrs.id); mk.append(b) } else if (t === 'todo') {
      const b = h('button', 'box'); b.setAttribute('role', 'checkbox'); b.setAttribute('aria-label', L('خلصت', 'Done')); b.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      b.onclick = () => { if (this.ed.o.edit) this.ed.attrs(this.node.attrs.id, { chk: !this.node.attrs.chk }) }; mk.append(b)
    } else if (t === 'bullet') mk.append(h('i', 'dot')); else if (t === 'number') mk.append(h('i', 'no')); else if (t === 'callout') {
      const ic = n.attrs.icon
      const b = h('button', 'ci'); b.setAttribute('aria-label', L('غيّر الأيقونة', 'Change icon')); b.dataset.act = 'icon'; b.onclick = (e) => { hooks.click?.(this.ed, e) }
      if (ic?.t === 'img') { const i = document.createElement('img'); i.src = ic.v; b.append(i) } else if (ic?.t === 'icon' && VIEWS.calloutIcon) this.ed.portals.set('ci' + this.key, { key: 'ci' + this.key, dom: b, C: VIEWS.calloutIcon, node: n, pos: () => this.gp() ?? -1, sel: false, v: 0 }), this.ed.emit('ports')
      else b.textContent = typeof ic === 'string' ? ic : ic?.v || ''
      if (ic !== 'none') mk.append(b)
    }
  }
  key = ++pk
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; this.paint(n); return true }
  ignoreMutation(m: ViewMutationRecord) { if (m.type === 'selection') return false; return this.mk.contains(m.target) || (m.type === 'attributes' && (m.target === this.dom || m.target === this.contentDOM)) }
  stopEvent(e: Event) { return this.mk.contains(e.target as Element) && e.type !== 'copy' }
  destroy() { if (this.ed.portals.delete('ci' + this.key)) this.ed.emit('ports') }
}
let pk = 0
/** Blocks drawn by React. */
class AtomView implements NodeView {
  dom: HTMLElement
  node: Node
  ed: Ed
  p: Portal
  constructor(ed: Ed, n: Node, gp: GP, inner?: HTMLElement) {
    this.ed = ed; this.node = n
    this.dom = inner || h('div', 'ax')
    this.dom.dataset.b = '1'; this.dom.dataset.x = n.type.name; this.dom.dataset.id = n.attrs.id || ''
    this.dom.contentEditable = 'false'
    const key = 'n' + ++pk
    this.p = { key, dom: this.dom, C: VIEWS[n.type.name] || (() => null), node: n, pos: () => gp() ?? -1, sel: false, v: 0 }
    ed.portals.set(key, this.p)
    ed.emit('ports')
  }
  private put(o: Partial<Portal>) { this.p = { ...this.p, ...o, v: this.p.v + 1 }; this.ed.portals.set(this.p.key, this.p); this.ed.emit('ports') }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; if (this.dom.dataset.id !== n.attrs.id) this.dom.dataset.id = n.attrs.id || ''; if (n !== this.p.node) this.put({ node: n }); return true }
  selectNode() { this.dom.classList.add('at'); this.put({ sel: true }) }
  deselectNode() { this.dom.classList.remove('at'); this.put({ sel: false }) }
  stopEvent(e: Event) {
    const t = e.target as Element
    if (e.type === 'dragstart') return false
    if (['db', 'synced', 'crumbs'].includes(this.node.type.name)) return true
    return !!t.closest?.('input,textarea,select,button,a,[data-live],iframe,video,audio')
  }
  ignoreMutation() { return true }
  destroy() { this.ed.portals.delete(this.p.key); this.ed.emit('ports') }
}
/** Blocks with a React part on top and editable content below. */
class HeadView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  node: Node
  ed: Ed
  p: Portal
  head: HTMLElement
  constructor(ed: Ed, n: Node, gp: GP, kind: 'pre' | 'tabs') {
    this.ed = ed; this.node = n
    this.head = h('div', 'hd'); this.head.contentEditable = 'false'
    this.contentDOM = kind === 'pre' ? h('code', '') : h('div', 'tabs-in')
    const body = kind === 'pre' ? h('pre', '', this.contentDOM) : this.contentDOM
    this.dom = h('div', kind === 'pre' ? 'codeb' : 'tabsb', this.head, body)
    this.dom.dataset.b = '1'; this.dom.dataset.x = kind
    if (kind === 'pre') { this.contentDOM.spellcheck = false; this.dom.dir = 'ltr' }
    const key = 'n' + ++pk
    this.p = { key, dom: this.head, C: VIEWS[kind], node: n, pos: () => gp() ?? -1, sel: false, v: 0 }
    this.paint(n)
    ed.portals.set(key, this.p); ed.emit('ports')
  }
  paint(b: Node) {
    const n = this.ed.shown(b)
    this.dom.dataset.id = n.attrs.id || ''
    if (n.type.name === 'pre') { this.dom.dataset.wrap = n.attrs.wrap ? '1' : '0'; this.dom.dataset.view = runs(n) ? n.attrs.view : 'code' } else { const at = Math.min(tabAt.get(n.attrs.id) || 0, n.childCount - 1); this.dom.dataset.at = String(at) }
  }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; this.paint(n); if (n !== this.p.node) { this.p = { ...this.p, node: n, v: this.p.v + 1 }; this.ed.portals.set(this.p.key, this.p); this.ed.emit('ports') } return true }
  stopEvent(e: Event) { return this.head.contains(e.target as Element) }
  ignoreMutation(m: ViewMutationRecord) { if (m.type === 'selection') return false; return this.head.contains(m.target) || (m.type === 'attributes' && !this.contentDOM.contains(m.target)) || (m.type === 'attributes' && m.target === this.contentDOM) }
  destroy() { this.ed.portals.delete(this.p.key); this.ed.emit('ports') }
}
/** Whether code shows what it makes beside itself. HTML that is only suggested does not run before somebody accepted it. */
export const runs = (n: Node) => n.attrs.lang === 'mermaid' || (n.attrs.lang === 'html' && !sugOf(n)?.ins)
/** Which tab is open, on this device. */
export const tabAt = new Map<string, number>()
export function openTab(ed: Ed, id: string, i: number) { tabAt.set(id, i); const e = ed.el(id); if (e) e.dataset.at = String(i); ed.emit('state') }

class ColsView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  bar: HTMLElement
  node: Node
  ed: Ed
  gp: GP
  constructor(ed: Ed, n: Node, gp: GP) {
    this.ed = ed; this.node = n; this.gp = gp
    this.contentDOM = h('div', 'cols')
    this.bar = h('div', 'col-rs'); this.bar.contentEditable = 'false'
    this.dom = h('div', 'colsb', this.contentDOM, this.bar)
    this.dom.dataset.b = '1'; this.dom.dataset.x = 'cols'; this.dom.dataset.id = n.attrs.id || ''
    let at = -1
    const place = (i: number) => { const cs = [...this.contentDOM.children] as HTMLElement[]; const a = cs[i]?.getBoundingClientRect(), b = cs[i + 1]?.getBoundingClientRect(), o = this.dom.getBoundingClientRect(); if (!a || !b) return; const x = a.left < b.left ? (a.right + b.left) / 2 : (b.right + a.left) / 2; this.bar.style.left = x - o.left + 'px' }
    this.dom.addEventListener('pointermove', (e) => {
      if (!ed.o.edit || ed.o.offer || e.buttons || e.pointerType === 'touch') return
      const cs = [...this.contentDOM.children] as HTMLElement[]
      at = -1
      for (let i = 0; i < cs.length - 1; i++) { const a = cs[i].getBoundingClientRect(), b = cs[i + 1].getBoundingClientRect(); const lo = Math.min(a.right, b.right), hi = Math.max(a.left, b.left); if (e.clientX >= lo - 2 && e.clientX <= hi + 2 && Math.abs(a.top - b.top) < 3) { at = i; break } }
      this.bar.classList.toggle('on', at >= 0)
      if (at >= 0) place(at)
    })
    this.dom.addEventListener('pointerleave', (e) => { if (!e.buttons) this.bar.classList.remove('on') })
    this.bar.addEventListener('pointerdown', (e) => {
      if (at < 0) return
      e.preventDefault(); e.stopPropagation()
      const i = at, cs = [...this.contentDOM.children] as HTMLElement[], a = cs[i], b = cs[i + 1]
      const wa = a.offsetWidth, wb = b.offsetWidth, ga = +getComputedStyle(a).flexGrow, gb = +getComputedStyle(b).flexGrow, sum = ga + gb
      const sign = a.getBoundingClientRect().left < b.getBoundingClientRect().left ? 1 : -1, x0 = e.clientX
      let na = ga
      this.bar.setPointerCapture(e.pointerId); this.bar.classList.add('drag')
      const mv = (ev: PointerEvent) => { const w = Math.max(60, Math.min(wa + wb - 60, wa + (ev.clientX - x0) * sign)); na = (w / (wa + wb)) * sum; if (Math.abs(na / sum - 0.5) < 0.015) na = sum / 2; a.style.flexGrow = String(na); b.style.flexGrow = String(sum - na); place(i) }
      const up = () => { this.bar.removeEventListener('pointermove', mv); this.bar.removeEventListener('pointerup', up); this.bar.removeEventListener('pointercancel', up); this.bar.classList.remove('drag', 'on'); if (na !== ga) ed.edit((tr) => { let p = gp()! + 1; const n = tr.doc.nodeAt(gp()!)!; n.forEach((c, _o, k) => { if (k === i || k === i + 1) tr.setNodeMarkup(p, null, { ...c.attrs, w: +(k === i ? na : sum - na).toFixed(4) }); p += c.nodeSize }) }) }
      this.bar.addEventListener('pointermove', mv); this.bar.addEventListener('pointerup', up); this.bar.addEventListener('pointercancel', up)
    })
  }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; this.dom.dataset.id = n.attrs.id || ''; return true }
  stopEvent(e: Event) { return this.bar.contains(e.target as Element) }
  ignoreMutation(m: ViewMutationRecord) { if (m.type === 'selection') return false; return this.bar.contains(m.target) || (m.type === 'attributes' && (m.target === this.dom || m.target === this.contentDOM || (m.target as Element).classList?.contains('col'))) }
}
/** Simple tables. Column widths live in the first row's cells. */
class GridView extends TableView {
  ed: Ed
  p: Portal
  tools: HTMLElement
  constructor(ed: Ed, n: Node, _v: EditorView, gp: GP) {
    super(n, 120)
    this.ed = ed
    this.dom.className = 'gridb'
    this.dom.dataset.b = '1'; this.dom.dataset.x = 'table'
    const w = h('div', 'grid-in')
    w.append(this.table)
    this.tools = h('div', 'grid-t'); this.tools.contentEditable = 'false'
    this.dom.append(w, this.tools)
    const key = 'n' + ++pk
    this.p = { key, dom: this.tools, C: VIEWS.table, node: n, pos: () => gp() ?? -1, sel: false, v: 0 }
    ed.portals.set(key, this.p); ed.emit('ports')
    this.paint(n)
  }
  paint(b: Node) { const n = this.ed.shown(b); this.dom.dataset.id = n.attrs.id || ''; this.table.dataset.head = n.attrs.head ? '1' : '0'; this.table.dataset.hcol = n.attrs.hcol ? '1' : '0'; this.table.dataset.fit = n.attrs.fit ? '1' : '0' }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; updateColumnsOnResize(n, this.colgroup as any, this.table, 120); this.paint(n); if (n !== this.p.node) { this.p = { ...this.p, node: n, v: this.p.v + 1 }; this.ed.portals.set(this.p.key, this.p); this.ed.emit('ports') } return true }
  stopEvent(e: Event) { return this.tools.contains(e.target as Element) }
  ignoreMutation(m: ViewMutationRecord) { if (m.type === 'selection') return false; return this.tools.contains(m.target) || (m.type === 'attributes' && !this.contentDOM.contains(m.target)) || this.colgroup.contains(m.target) }
  destroy() { this.ed.portals.delete(this.p.key); this.ed.emit('ports') }
}
/** Mentions and small formulas inside a line. */
class InlineView implements NodeView {
  dom: HTMLElement
  node: Node
  ed: Ed
  p: Portal
  constructor(ed: Ed, n: Node, gp: GP, kind: string) {
    this.ed = ed; this.node = n
    this.dom = h('span', 'inl inl-' + kind)
    this.dom.contentEditable = 'false'
    const key = 'n' + ++pk
    this.p = { key, dom: this.dom, C: VIEWS[kind], node: n, pos: () => gp() ?? -1, sel: false, v: 0 }
    ed.portals.set(key, this.p); ed.emit('ports')
  }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; if (n !== this.p.node) { this.p = { ...this.p, node: n, v: this.p.v + 1 }; this.ed.portals.set(this.p.key, this.p); this.ed.emit('ports') } return true }
  selectNode() { this.dom.classList.add('at') }
  deselectNode() { this.dom.classList.remove('at') }
  stopEvent(e: Event) { return e.type === 'mousedown' || e.type === 'click' ? !!(e.target as Element).closest?.('a,button') : false }
  ignoreMutation() { return true }
  destroy() { this.ed.portals.delete(this.p.key); this.ed.emit('ports') }
}

/* ---------- typing shortcuts ---------- */
function rules(ed: Ed): Plugin {
  const block = (re: RegExp, t: Into, a?: (m: RegExpMatchArray) => any) => new InputRule(re, (state, m, from, to) => {
    const f = blockAt(state.selection.$from)
    if (!f || !isText(f.node) || inCell(state.selection.$from) || from !== f.pos + 2) return null
    // A heading stays a heading when someone types "- " at its start, as people expect from Notion.
    if (f.node.attrs.t !== 'p' && !(f.node.attrs.t === 'bullet' && t === 'todo')) return null
    ed.stop()
    const tr = state.tr.delete(from, to)
    turn(tr, [f.node.attrs.id], t, a?.(m))
    return caretIn(tr, f.node.attrs.id, t === 'pre' ? 'end' : 'start')
  })
  const mark = (re: RegExp, n: string) => new InputRule(re, (state, m, from, to) => {
    const inner = m[2]
    if (!inner?.trim()) return null
    const lead = m[1]?.length || 0
    const side = (m[0].length - lead - inner.length) / 2
    ed.stop()
    const tr = state.tr
    const a = from + lead
    // The last typed character is not in the text yet.
    const end = to
    if (state.doc.textBetween(a, end, '\n', '\ufffc').length !== m[0].length - lead - 1) return null
    tr.delete(end - (side - 1), end)
    tr.delete(a, a + side)
    tr.addMark(a, a + inner.length, schema.marks[n].create())
    tr.removeStoredMark(schema.marks[n])
    return tr
  })
  const text = (re: RegExp, s: string) => new InputRule(re, (state, m, from, to) => { ed.stop(); return state.tr.insertText(m[0].replace(re, s), from, to) })
  const put = (n: () => Node, re: RegExp) => new InputRule(re, (state, _m, from, to) => {
    const f = blockAt(state.selection.$from)
    if (!f || !isText(f.node) || inCell(state.selection.$from) || from !== f.pos + 2 || lineOf(f.node).content.size !== to - from) return null
    ed.stop()
    const tr = state.tr.delete(from, to)
    const x = n()
    tr.insert(f.pos, x)
    turn(tr, [f.node.attrs.id], 'p')
    return caretIn(tr, f.node.attrs.id, 'start')
  })
  const T = (t: TextType) => t
  return inputRules({
    rules: [
      block(/^#\s$/, 'h1'), block(/^##\s$/, 'h2'), block(/^###\s$/, 'h3'), block(/^####\s$/, 'h4'),
      block(/^[-*+]\s$/, T('bullet')), block(/^(\d{1,4}|[٠-٩]{1,4})[.)-]\s$/, T('number'), (m) => { const n = +m[1].replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))); return n === 1 ? {} : { st: n } }), block(/^[aأ][.)]\s$/, T('number')),
      block(/^-?\s?\[\s?\]\s$/, T('todo')), block(/^-?\s?\[[xX]\]\s$/, T('todo'), () => ({ chk: true })), block(/^>\s$/, T('toggle')), block(/^["“”«|]\s$/, T('quote')),
      block(/^```$/, 'pre'), block(/^\$\$\s$/, 'math'),
      put(() => schema.nodes.divider.create({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 16) }), /^(?:---|—-|\*\*\*|___)$/),
      mark(/(^|[\s([{"'«،.])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 'b'), mark(/(^|[\s([{"'«،.])__([^_\s](?:[^_]*[^_\s])?)__$/, 'b'), mark(/(^|[\s([{"'«،.])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 'i'), mark(/(^|[\s([{"'«،.])_([^_\s](?:[^_]*[^_\s])?)_$/, 'i'),
      mark(/(^|[\s([{"'«،.])~~?([^~\s](?:[^~]*[^~\s])?)~~?$/, 's'), mark(/(^|[\s([{"'«،.\p{L}])`([^`]+)`$/u, 'code'),
      new InputRule(/(^|\s)\$\$([^$]+)\$\$$/, (state, m, from, to) => { ed.stop(); return state.tr.replaceWith(from + m[1].length, to, schema.nodes.imath.create({ tex: m[2].trim() })) }),
      text(/->$/, '→'), text(/<-$/, '←'), text(/=>$/, '⇒'), text(/(^|[^.])\.\.\.$/, '$1…'), text(/<=$/, '≤'), text(/>=$/, '≥'), text(/!=$/, '≠'),
      // An address becomes a link at the next space, or at Enter.
      new InputRule(/(?:https?:\/\/|www\.)\S{3,}\s$/i, (state, _m, _from, to) => { const tr = ed.link(state); if (!tr) return null; ed.stop(); return tr.insertText(' ', to) }),
      // The space after a mention is already there, so typing one more changes nothing.
      new InputRule(/\ufffc {2}$/, (state, _m, _from, to) => (ed.spaced === to ? state.tr : null)),
    ],
  })
}
