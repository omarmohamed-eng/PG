// The row of tools above the keyboard on phones and tablets.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AtSign, Bold, ChevronDown, Image as ImageI, IndentDecrease, IndentIncrease, Italic, ArrowDown, ArrowUp, ListChecks, MessageSquare, MoreHorizontal, Paintbrush, Plus, Redo2, Strikethrough, Trash2, Type, Underline, Undo2 } from 'lucide-react'
import { L, rtl } from '../i18n.ts'
import { menu, touch } from '../ui.tsx'
import { colorItems } from '../pickers.tsx'
import { allMarked, indentCmd, outdentCmd, swap, toggleMark } from './pm.ts'
import type { Ed } from './ed.ts'
import { justMade, useEd } from './blocks.tsx'
import { blockItems, colorText, comment, turnItems } from './menus.tsx'
import { schema, bid } from '../../../shared/schema.ts'

export function Phone({ ed }: { ed: Ed }) {
  useEd(ed, 'state'); useEd(ed, 'focus')
  const [y, setY] = useState(0)
  const keep = useRef(0)
  useEffect(() => { const v = window.visualViewport; if (!v) return; const f = () => setY(Math.max(0, innerHeight - v.height - v.offsetTop)); f(); v.addEventListener('resize', f); v.addEventListener('scroll', f); return () => { v.removeEventListener('resize', f); v.removeEventListener('scroll', f) } }, [])
  const on = touch && !ed.dead && ed.o.edit && (ed.view.hasFocus() || Date.now() - keep.current < 400)
  useEffect(() => { document.body.classList.toggle('typing', on); return () => document.body.classList.remove('typing') }, [on])
  if (!on) return null
  const s = ed.state, words = !s.selection.empty
  const b = (icon: any, label: string, f: (el: Element) => void, lit = false) => <button key={label} aria-label={label} className={lit ? 'on' : ''} onPointerDown={(e) => { e.preventDefault(); keep.current = Date.now() }} onClick={(e) => f(e.currentTarget)}>{icon}</button>
  const mk = (n: string, icon: any, label: string) => b(icon, label, () => { ed.run(toggleMark(n)); ed.view.focus() }, allMarked(s, n))
  const ids = ed.current()
  const list = words
    ? [mk('b', <Bold />, L('تقيل', 'Bold')), mk('i', <Italic />, L('مايل', 'Italic')), mk('u', <Underline />, L('تحته خط', 'Underline')), mk('s', <Strikethrough />, L('مشطوب', 'Strikethrough')), b(<Paintbrush />, L('اللون', 'Colour'), (el) => menu(el, colorItems(null, (c) => colorText(ed, c)))), ...(ed.o.comment ? [b(<MessageSquare />, L('علّق', 'Comment'), () => { import('../comments.tsx').then((m) => m.newThread(ed, { sel: true })) })] : [])]
    : [b(<Plus />, L('ضيف', 'Add'), () => ed.openSlash()), b(<Type />, L('حوّله لـ', 'Turn into'), (el) => menu(el, turnItems(ed, ids))), b(<ListChecks />, L('مهمة', 'To-do'), () => ed.turn(ids, 'todo')), b(<ImageI />, L('صورة', 'Image'), () => { const id = bid(); justMade.add(id); ed.insert([schema.nodes.media.create({ id, k: 'image' })]) }), b(<AtSign />, L('منشن', 'Mention'), () => { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText('@')) }), b(rtl() ? <IndentDecrease /> : <IndentIncrease />, L('للجوه', 'Indent'), () => { ed.run(indentCmd) }), b(rtl() ? <IndentIncrease /> : <IndentDecrease />, L('للبرة', 'Outdent'), () => { ed.run(outdentCmd) }), b(<ArrowUp />, L('فوق', 'Move up'), () => { ed.edit((tr) => swap(tr, ids, true)) }), b(<ArrowDown />, L('تحت', 'Move down'), () => { ed.edit((tr) => swap(tr, ids, false)) }), b(<Undo2 />, L('تراجع', 'Undo'), () => ed.undo()), b(<Redo2 />, L('إعادة', 'Redo'), () => ed.redo()), ...(ed.o.comment ? [b(<MessageSquare />, L('علّق', 'Comment'), () => comment(ed, ids))] : []), b(<Trash2 />, L('امسح', 'Delete'), () => ed.remove(ids)), b(<MoreHorizontal />, L('خيارات', 'More'), (el) => menu(el, blockItems(ed, ids, el)))]
  return createPortal(<div className="phone-t" style={{ bottom: y }}><div>{list}</div><button aria-label={L('تم', 'Done')} onPointerDown={(e) => e.preventDefault()} onClick={() => ed.view.dom.blur()}><ChevronDown /></button></div>, document.body)
}
