// The row of tools above the keyboard on phones and tablets.
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, AtSign, Baseline, Bold, Braces, ChevronDown, Image as ImageI, IndentDecrease, IndentIncrease, Italic, Link2, ListChecks, MessageSquare, MoreHorizontal, Plus, Redo2, Sparkles, Strikethrough, Trash2, Type, Underline, Undo2 } from 'lucide-react'
import { L, rtl } from '../i18n.ts'
import { cx, menu, touch } from '../ui.tsx'
import { colorItems } from '../pickers.tsx'
import { aiOn } from '../aistore.ts'
import { allMarked, indentCmd, outdentCmd, swap, toggleMark } from './pm.ts'
import type { Ed } from './ed.ts'
import { justMade, useEd } from './blocks.tsx'
import { ask, blockItems, colorText, comment, linkPop, turnItems } from './menus.tsx'
import { schema, bid } from '../../../shared/schema.ts'

export function Phone({ ed }: { ed: Ed }) {
  useEd(ed, 'state'); useEd(ed, 'focus')
  const keep = useRef(0)
  const on = touch && !ed.dead && ed.o.edit && (ed.view.hasFocus() || Date.now() - keep.current < 400)
  useEffect(() => { document.body.classList.toggle('typing', on); return () => document.body.classList.remove('typing') }, [on])
  // The keyboard takes half the screen as it opens: the line being written stays in sight.
  useEffect(() => {
    if (!on) return
    const f = () => requestAnimationFrame(() => { if (!ed.dead && ed.view.hasFocus()) ed.view.dispatch(ed.state.tr.scrollIntoView()) })
    addEventListener('keyboard', f); f()
    return () => removeEventListener('keyboard', f)
  }, [on])
  if (!on) return null
  const s = ed.state, words = !s.selection.empty && !ed.picked().length, ids = ed.current(), code = s.selection.$from.parent.type.spec.code
  const b = (icon: ReactNode, label: string, f: (el: Element) => void, lit = false) => <button key={label} aria-label={label} className={cx(lit && 'on')} onPointerDown={() => { keep.current = Date.now() }} onClick={(e) => f(e.currentTarget)}>{icon}</button>
  const mk = (n: string, icon: ReactNode, label: string) => b(icon, label, () => { ed.stop(); ed.run(toggleMark(n)); ed.view.focus() }, allMarked(s, n))
  const gap = (k: string) => <i key={k} />
  const talk = L('علّق', 'Comment'), ai = L('المساعد', 'Assistant')
  const list = words && !code ? [
    ...(aiOn() ? [b(<Sparkles className="ai" />, ai, () => ask(ed, 'edit')), gap('g0')] : []),
    mk('b', <Bold />, L('تقيل', 'Bold')), mk('i', <Italic />, L('مايل', 'Italic')), mk('u', <Underline />, L('تحته خط', 'Underline')), mk('s', <Strikethrough />, L('مشطوب', 'Strikethrough')), gap('g1'),
    b(<Link2 />, L('لينك', 'Link'), (el) => linkPop(ed, el), allMarked(s, 'link')),
    b(<Baseline />, L('اللون', 'Colour'), (el) => menu(el, colorItems(null, (c) => colorText(ed, c)))),
    ...(ed.o.comment ? [b(<MessageSquare />, talk, () => { import('../comments.tsx').then((m) => m.newThread(ed, { sel: true })) })] : []),
    mk('code', <Braces />, L('كود', 'Code')), gap('g2'),
    b(<Undo2 />, L('تراجع', 'Undo'), () => ed.undo()),
  ] : [
    b(<Plus />, L('ضيف', 'Add'), () => ed.openSlash()),
    ...(aiOn() ? [b(<Sparkles className="ai" />, ai, () => ask(ed, 'write'))] : []),
    b(<Type />, L('حوّله لـ', 'Turn into'), (el) => menu(el, turnItems(ed, ids))),
    b(<ListChecks />, L('مهمة', 'To-do'), () => ed.turn(ids, 'todo')),
    b(<AtSign />, L('منشن', 'Mention'), () => { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText('@')) }),
    b(<ImageI />, L('صورة', 'Image'), () => { const id = bid(); justMade.add(id); ed.insert([schema.nodes.media.create({ id, k: 'image' })]) }), gap('g1'),
    b(rtl() ? <IndentDecrease /> : <IndentIncrease />, L('للجوه', 'Indent'), () => { ed.run(indentCmd) }),
    b(rtl() ? <IndentIncrease /> : <IndentDecrease />, L('للبرة', 'Outdent'), () => { ed.run(outdentCmd) }),
    b(<ArrowUp />, L('فوق', 'Move up'), () => { ed.edit((tr) => swap(tr, ids, true)) }),
    b(<ArrowDown />, L('تحت', 'Move down'), () => { ed.edit((tr) => swap(tr, ids, false)) }), gap('g2'),
    b(<Undo2 />, L('تراجع', 'Undo'), () => ed.undo()), b(<Redo2 />, L('إعادة', 'Redo'), () => ed.redo()), gap('g3'),
    ...(ed.o.comment ? [b(<MessageSquare />, talk, () => comment(ed, ids))] : []),
    b(<Trash2 />, L('امسح', 'Delete'), () => ed.remove(ids)),
    b(<MoreHorizontal />, L('خيارات', 'More'), (el) => menu(el, blockItems(ed, ids, el))),
  ]
  // Pressing a tool must not take the caret away: the keyboard would close.
  return createPortal(<div className="phone-t" role="toolbar" aria-label={L('أدوات الكتابة', 'Writing tools')} onMouseDown={(e) => e.preventDefault()}><div key={words ? 'w' : 'b'}>{list}</div><button className="done" aria-label={L('تم', 'Done')} onClick={() => ed.view.dom.blur()}><ChevronDown /></button></div>, document.body)
}
