// The assistant inside a page: it writes in a box under the words it is about, and nothing changes until the person takes it.
import './css/ai.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TextSelection } from 'prosemirror-state'
import { ArrowUp, Check, ChevronLeft, ChevronRight, CircleHelp, Copy, CornerDownLeft, FilePlus2, Languages, Lightbulb, List, ListChecks, ListTree, Maximize2, Minimize2, MoreHorizontal, NotebookPen, PenLine, Pilcrow, RefreshCw, Replace, Smile, Sparkles, SpellCheck, Table2, TextQuote, Trash2, TriangleAlert, WandSparkles } from 'lucide-react'
import type { J } from '../../shared/schema.ts'
import { diffDocs } from '../../shared/diff.ts'
import { toHtml } from '../../shared/render.ts'
import { ApiError, call } from './api.ts'
import { errText, L, rtl } from './i18n.ts'
import { toast, useT } from './store.ts'
import { cx, Grow, Ib, menu, touch } from './ui.tsx'
import { copyAnswer, lean, TextV } from './aitext.tsx'
import { askInPage, beside, draftOf, shutWriter, writer, writers, type Job } from './aistore.ts'
import { outside, richBlocks, richMd, selected } from './editor/clip.ts'
import { blockAt, caretIn, childrenOf, find, fresh, fromJ, inCell, insertBlocks, isText, kidsOf, lineOf, pickBlocks, roots } from './editor/pm.ts'
import { useEd } from './editor/blocks.tsx'
import { Talkie } from './meet.tsx'

export function AiWriter() {
  useT('aiwriter')
  const v = writer.v
  useEffect(() => { if (v?.ed.dead) shutWriter() })
  return v && !v.ed.dead ? <Writer key={v.n} j={v} /> : null
}

/* ---------- what it is about ---------- */
interface Around { sel: string; js: J[]; before: string; after: string; plain: boolean }
function around(j: Job): Around {
  const { ed } = j, doc = ed.state.doc, md = (ns: any[]) => richMd(ns.map((n) => n.toJSON() as J))
  const rs = j.ids.length ? roots(doc, j.ids) : [], held = ed.held(), at = ed.keptAt() ?? ed.state.selection.to
  const [from, to] = rs.length ? [rs[0].pos, rs[rs.length - 1].pos + rs[rs.length - 1].node.nodeSize] : held || [at, at]
  let js: J[] = []
  if (rs.length) js = rs.map((r) => r.node.toJSON() as J)
  else if (held && j.kind !== 'write' && j.kind !== 'sum') { const s = selected(ed); js = s?.bs ? s.bs.map((n) => n.toJSON() as J) : s?.cells ? [s.cells.toJSON() as J] : s?.inl ? [{ type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line', content: s.inl.toJSON() as J[] }] }] : [] }
  const b: any[] = [], a: any[] = []
  let p = 0
  for (const n of childrenOf(doc)) {
    const s = p, e = (p += n.nodeSize)
    if (e <= from) b.push(n); else if (s >= to) a.push(n); else if (!js.length) {
      // The line with the cursor is cut in two where the cursor is.
      const off = isText(n) && !kidsOf(n).length ? at - s - 2 : -1, line = isText(n) ? lineOf(n) : null
      if (line && off >= 0 && off < line.content.size) { b.push(n.copy(n.content.replaceChild(0, line.cut(0, off)))); a.push(n.copy(n.content.replaceChild(0, line.cut(off)))) } else b.push(n)
    }
  }
  return { sel: js.length ? richMd(js) : '', js, before: md(b).slice(-40_000), after: md(a).slice(0, 20_000), plain: !rs.length && !!held && doc.resolve(held[0]).sameParent(doc.resolve(held[1])) }
}

/* ---------- what it can be asked ---------- */
interface Ask { k: string; icon: ReactNode; ar: string; en: string; find?: string; sub?: 'translate' | 'tone'; more?: [string, string] }
const EDIT: Ask[] = [
  { k: 'improve', icon: <WandSparkles />, ar: 'حسّن الكتابة', en: 'Improve the writing' }, { k: 'fix', icon: <SpellCheck />, ar: 'صحّح الأخطاء', en: 'Fix spelling and grammar' },
  { k: 'shorter', icon: <Minimize2 />, ar: 'اختصرها', en: 'Make shorter' }, { k: 'longer', icon: <Maximize2 />, ar: 'طوّلها', en: 'Make longer' }, { k: 'simple', icon: <Smile />, ar: 'بسّط الكلام', en: 'Use simpler words' },
  { k: 'tone', icon: <PenLine />, ar: 'غيّر الأسلوب', en: 'Change tone', sub: 'tone' }, { k: 'translate', icon: <Languages />, ar: 'ترجم', en: 'Translate', sub: 'translate' },
  { k: 'sumsel', icon: <TextQuote />, ar: 'لخّصها', en: 'Summarise' }, { k: 'explain', icon: <CircleHelp />, ar: 'اشرحها', en: 'Explain' }, { k: 'actions', icon: <ListChecks />, ar: 'طلّع المهام اللي فيها', en: 'Find action items' },
  { k: 'table', icon: <Table2 />, ar: 'خليها جدول', en: 'Turn into a table' }, { k: 'list', icon: <List />, ar: 'خليها قايمة', en: 'Turn into a list' },
]
const WRITE: Ask[] = [
  { k: 'continue', icon: <Pilcrow />, ar: 'كمّل الكتابة', en: 'Continue writing' }, { k: 'sum', icon: <TextQuote />, ar: 'لخّص الصفحة', en: 'Summarise the page' }, { k: 'actions', icon: <ListChecks />, ar: 'طلّع المهام من الصفحة', en: 'Find action items' }, { k: 'translate', icon: <Languages />, ar: 'ترجم الصفحة', en: 'Translate the page', sub: 'translate' },
  { k: 'draft', icon: <NotebookPen />, ar: 'اكتب مسودة عن…', en: 'Write a draft about…', more: ['المسودة عن إيه؟', 'What is the draft about?'] }, { k: 'outline', icon: <ListTree />, ar: 'خطة بعناوين عن…', en: 'Outline for…', more: ['الخطة لإيه؟', 'An outline for what?'] }, { k: 'ideas', icon: <Lightbulb />, ar: 'أفكار عن…', en: 'Ideas about…', more: ['أفكار عن إيه؟', 'Ideas about what?'] },
]
const SUBS: Record<string, [string, string, string][]> = {
  translate: [['English', 'إنجليزي', 'English'], ['Modern Standard Arabic', 'عربي فصحى', 'Arabic, formal'], ['Egyptian Arabic', 'عربي مصري', 'Arabic, Egyptian'], ['Saudi Arabic', 'عربي سعودي', 'Arabic, Saudi'], ['French', 'فرنساوي', 'French'], ['Urdu', 'أوردو', 'Urdu'], ['Hindi', 'هندي', 'Hindi'], ['Filipino', 'فلبيني', 'Filipino'], ['Bengali', 'بنغالي', 'Bengali'], ['Indonesian', 'إندونيسي', 'Indonesian'], ['Turkish', 'تركي', 'Turkish'], ['German', 'ألماني', 'German'], ['Spanish', 'إسباني', 'Spanish']],
  tone: [['professional', 'رسمي ومحترف', 'Professional'], ['friendly and warm', 'ودود', 'Friendly'], ['direct and confident', 'مباشر وواثق', 'Direct'], ['simple and everyday', 'بسيط ويومي', 'Casual'], ['persuasive, for a marketing text', 'تسويقي', 'Persuasive'], ['apologetic and caring', 'اعتذار واهتمام', 'Apologetic']],
}
/** New blocks take the ids of the ones they stand for, so that the two can be compared word by word. */
function lend(was: J[], now: J[]): J[] {
  const text = (n: J): string => (n.text || '') + (n.content || []).map(text).join(' '), words = (n: J) => new Set(text(n).split(/\s+/).filter(Boolean))
  const like = (a: J, b: J) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.max(1, Math.min(x.size, y.size)) }
  let at = 0
  return now.map((b, i) => {
    let k = -1
    if (was.length === now.length && was[i].type === b.type) k = i
    else for (let j = at; j < was.length; j++) if (was[j].type === b.type && like(was[j], b) > .34) { k = j; break }
    if (k < 0) return b
    at = k + 1
    const kids = (n: J) => n.content?.find((x) => x.type === 'kids')?.content || []
    return { ...b, attrs: { ...b.attrs, id: was[k].attrs?.id }, ...(b.type === 'blk' && kids(b).length ? { content: b.content!.map((x) => (x.type === 'kids' ? { ...x, content: lend(kids(was[k]), x.content || []) } : x)) } : {}) }
  })
}
/** Our own small tags are only for reading the text back, so they are not shown. */
const show = (s: string) => s.replace(/<callout icon="([^":<>]{1,8})"[^>]*>/g, '$1 ').replace(/<(page|database) url="([^"]*)"[^>]*>([^<]*)<\/\1>/g, '[$3]($2)').replace(/<br\s*\/?>/g, '\n').replace(/<\/?(callout|details|summary|columns?|tabs?|div|mention|span|toc|breadcrumbs|block|page|database|figure|figcaption|u)\b[^<>]*>/g, '')

function Writer({ j }: { j: Job }) {
  const { ed } = j
  useEd(ed, 'doc')
  const host = useMemo(() => ed.view.dom.closest('.body-a') as HTMLElement | null, [])
  const [a] = useState(() => around(j)), edit = !!a.sel
  const [st, setSt] = useState<'ask' | 'run' | 'done'>(j.text ? 'done' : 'ask'), [text, setText] = useState(j.text || ''), [q, setQ] = useState(''), [at, setAt] = useState(-1), [sub, setSub] = useState(''), [err, setErr] = useState(''), [y, setY] = useState<number | null>(null), [diff, setDiff] = useState(false), [cut, setCut] = useState(false), [want, setWant] = useState<Ask | null>(null)
  const box = useRef<HTMLDivElement>(null), last = useRef<{ kind: string; o: any } | null>(null), run_ = useRef('')
  const put = () => {
    if (!host || ed.dead) return
    const top = host.getBoundingClientRect().top, id = j.ids[j.ids.length - 1], el = id ? ed.el(id) : null
    if (el) { setY(el.getBoundingClientRect().bottom - top + 6); return }
    const p = Math.min(ed.keptAt() ?? 0, ed.state.doc.content.size), c = ed.view.coordsAtPos(p, -1), f = blockAt(ed.state.doc.resolve(p))
    setY(!edit && f && isText(f.node) && !lineOf(f.node).content.size ? c.top - top - 8 : c.bottom - top + 8)
  }
  useLayoutEffect(put, [ed.ver('doc')])
  useEffect(() => { addEventListener('resize', put); return () => { removeEventListener('resize', put); if (run_.current) { writers.delete(run_.current); call('ai.halt', { id: run_.current }).catch(() => {}) } } }, [])
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [text, st, y === null])
  // The keyboard belongs to the box from the moment it is in its place, so nothing typed lands in the page behind it.
  useEffect(() => { if (y !== null && (st !== 'done' || !touch)) box.current?.querySelector('textarea')?.focus({ preventScroll: true }) }, [y === null, st, sub, want])
  // A click elsewhere closes the box, unless there is something in it to lose.
  useEffect(() => { const d = (e: PointerEvent) => { const t = e.target as Element; if (st === 'ask' && !q && !err && j.kind !== 'meet' && !box.current?.contains(t) && !t.closest?.('[data-pop]')) shutWriter() }; addEventListener('pointerdown', d, true); return () => removeEventListener('pointerdown', d, true) }, [st, q, err])

  const run = async (kind: string, o: any = {}) => {
    const id = Math.random().toString(36).slice(2), was = text
    last.current = { kind, o }; run_.current = id
    setSt('run'); setText(''); setErr(''); setQ(''); setAt(-1); setSub(''); setWant(null); setDiff(false); setCut(false)
    let s = ''
    writers.set(id, (i, add) => { if (run_.current !== id) return; s = s.slice(0, i) + add; setText(s) })
    try {
      const r = await call('ai.write', { page: ed.id, id, kind, before: a.before, after: a.after, sel: o.sel ?? a.sel, ...o })
      if (run_.current !== id) return
      setText(r.text); setCut(!!r.cut); setSt('done')
      if (!r.text) { setErr('ai_failed'); setSt('ask') }
    } catch (e) {
      if (run_.current !== id) return
      const code = e instanceof ApiError ? e.code : 'ai_failed'
      if (code !== 'ai_stopped') setErr(code)
      if (s.trim()) setSt('done'); else { setText(was); setSt(was ? 'done' : 'ask') }
    } finally { writers.delete(id); if (run_.current === id) run_.current = '' }
  }
  useEffect(() => { if (j.kind === 'sum' && !j.text) run('sum') }, [])
  const stop = () => { const id = run_.current; if (id) call('ai.halt', { id }).catch(() => {}) }
  const drop = () => {
    const t = text, ids = j.ids
    shutWriter(); if (!ed.dead) ed.view.focus()
    if (t.trim()) toast(L('سبت الاقتراح من غير ما يتغير حاجة', 'Left out, and nothing changed'), { act: { label: L('رجّعه', 'Bring it back'), f: () => { if (!ed.dead) askInPage(ed, j.kind, { ids, text: t }) } } })
  }
  /** Puts the text in the page, as one step that Ctrl+Z takes back. */
  const take = async (how: 'replace' | 'below' | 'here') => {
    const hold = (id: string) => (find(ed.state.doc, id)?.node.toJSON() as J) || null
    const ns = fromJ(await richBlocks(text, hold)).map(fresh)
    if (!ns.length || ed.dead) { shutWriter(); return }
    const held = ed.held(), pos = ed.keptAt(), one = ns.length === 1 && isText(ns[0]) && ns[0].attrs.t === 'p' && ns[0].childCount === 1
    ed.edit((tr) => {
      const under = (p: number) => { const f = blockAt(tr.doc.resolve(Math.min(p, tr.doc.content.size))), e = f ? f.pos + f.node.nodeSize : tr.doc.content.size; tr.insert(e, ns); caretIn(tr, ns[ns.length - 1].attrs.id) }
      if (j.ids.length) {
        const rs = roots(tr.doc, j.ids), l = rs[rs.length - 1]
        if (!l) { tr.insert(tr.doc.content.size, ns) } else { tr.insert(l.pos + l.node.nodeSize, ns); if (how === 'replace') for (const r of [...rs].reverse()) tr.delete(r.pos, r.pos + r.node.nodeSize) }
        pickBlocks(tr, null); caretIn(tr, ns[ns.length - 1].attrs.id)
      } else if (how === 'replace' && held) {
        const $a = tr.doc.resolve(held[0]), $b = tr.doc.resolve(held[1])
        if ($a.parent.type.spec.code) tr.insertText(text, held[0], held[1])
        else if (one && $a.sameParent($b)) { const c = lineOf(ns[0]).content; tr.replaceWith(held[0], held[1], c); tr.setSelection(TextSelection.create(tr.doc, held[0], held[0] + c.size)) } else { const whole = !$a.parentOffset && $b.parentOffset === $b.parent.content.size; tr.setSelection(TextSelection.create(tr.doc, held[0], held[1])); insertBlocks(tr, ns, { join: !whole }) }
      } else if (how === 'here' && pos != null) {
        const $p = tr.doc.resolve(Math.min(pos, tr.doc.content.size)), f = blockAt($p), full = !!f && isText(f.node) && !!lineOf(f.node).content.size
        if (!full || inCell($p)) { tr.setSelection(TextSelection.near($p)); insertBlocks(tr, ns, { join: true }) } else if (last.current?.kind === 'continue' && isText(ns[0]) && ns[0].attrs.t === 'p') {
          // Going on from the middle of a line: one space between what was there and what comes.
          const prev = $p.parent.textBetween(Math.max(0, $p.parentOffset - 1), $p.parentOffset)
          if (prev && !/\s/.test(prev) && !/^[\s.,،؛:!?؟)]/.test(ns[0].textContent)) tr.insertText(' ', pos)
          tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(pos))); insertBlocks(tr, ns, { join: true })
        } else under(pos)
      } else under(held?.[1] ?? pos ?? tr.doc.content.size)
    })
    ed.stop(); shutWriter(); ed.view.focus(); ed.view.dispatch(ed.state.tr.scrollIntoView())
  }
  const main = edit && last.current?.kind !== 'explain' && last.current?.kind !== 'sumsel' && last.current?.kind !== 'actions' ? 'replace' : edit ? 'below' : 'here'
  const f = q.trim().toLowerCase(), all = edit ? EDIT : ed.isBlank() || !a.before.trim() ? WRITE.filter((x) => x.more) : WRITE
  const list: { icon?: ReactNode; t: string; go: () => void; deep?: boolean }[] = st === 'run' || want ? [] : sub ? SUBS[sub].filter((x) => !f || (x[1] + ' ' + x[2]).toLowerCase().includes(f)).map(([v, ar, en]) => ({ t: L(ar, en), go: () => run(sub, sub === 'tone' ? { tone: v } : { lang: v }) }))
    : st === 'done' ? [] : all.filter((x) => !f || (x.ar + ' ' + x.en).toLowerCase().includes(f)).map((x) => ({ icon: x.icon, t: L(x.ar, x.en), deep: !!x.sub, go: () => { setAt(-1); if (x.sub) { setSub(x.sub); setQ('') } else if (x.more) { setWant(x); setQ('') } else run(x.k) } }))
  const enter = () => {
    if (st === 'run') return
    if (at >= 0 && list[at]) { list[at].go(); return }
    if (!f) { if (st === 'done') take(main); return }
    if (sub && !list.length) { run(sub, sub === 'tone' ? { tone: q.trim() } : { lang: q.trim() }); return }
    if (sub && list.length === 1) { list[0].go(); return }
    if (st === 'done') run('custom', { ask: q.trim(), draft: text }); else run(want?.k || 'custom', { ask: q.trim() })
  }
  const beforeAfter = useMemo(() => (diff && a.js.length ? richBlocks(text).then((now) => toHtml(diffDocs({ type: 'doc', content: a.js }, { type: 'doc', content: lend(a.js, now) }).doc.content || [], { ...outside(), marks: true })) : null), [diff, text])
  if (!host) return null
  const Fw = rtl() ? ChevronLeft : ChevronRight, Bk = rtl() ? ChevronRight : ChevronLeft
  if (j.kind === 'meet' && st === 'ask') return createPortal(<div ref={box} className="ai-w nomarq" style={{ top: y ?? 0, visibility: y == null ? 'hidden' : undefined }}><Talkie page={ed.id} close={drop} err={err} done={(sel, notes) => run('meeting', { sel, ask: notes })} /></div>, host)
  return createPortal(<div ref={box} className={cx('ai-w nomarq', 'is-' + st)} dir={rtl() ? 'rtl' : 'ltr'} style={{ top: y ?? 0, visibility: y == null ? 'hidden' : undefined }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (st === 'run') stop(); else if (sub || want) { setSub(''); setWant(null); setQ('') } else drop() } }}>
    <div className="ai-w-in">
      {(st !== 'ask' || !!text) && <div className="ai-w-t">{diff && beforeAfter ? <Diffed p={beforeAfter} /> : text ? <TextV s={show(text)} live={st === 'run'} /> : <div className="ai-think"><Sparkles size={15} /><span className="ai-shine">{L('بكتب', 'Writing')}</span></div>}</div>}
      {cut && st === 'done' && <p className="ai-w-n">{L('النص طويل فوقف قبل ما يخلص. اكتب "كمّل" تحت.', 'The text was too long and stopped early. Write "continue" below.')}</p>}
      {err && <p className="ai-w-n bad"><TriangleAlert size={15} /><span className="sp">{errText(err)}</span>{last.current && <button className="btn sm" onClick={() => run(last.current!.kind, last.current!.o)}><RefreshCw size={14} />{L('جرب تاني', 'Try again')}</button>}</p>}
      <form className="ai-w-q" onSubmit={(e) => { e.preventDefault(); enter() }}>
        {sub || want ? <Ib tip={L('رجوع', 'Back')} onClick={() => { setSub(''); setWant(null); setQ('') }}><Bk size={17} /></Ib> : <Sparkles size={17} className="ai-c" />}
        <Grow rows={1} value={q} dir={lean(q)} readOnly={st === 'run'} placeholder={st === 'run' ? L('بكتب…', 'Writing…') : want?.more ? L(...want.more) : sub === 'translate' ? L('لأنهي لغة؟', 'Into which language?') : sub === 'tone' ? L('أنهي أسلوب؟', 'Which tone?') : st === 'done' ? L('عايز تغيّر فيها إيه؟', 'What should be different?') : edit ? L('قول عايز تعمل إيه في الجزء ده', 'Say what to do with this part') : L('قول عايز تكتب إيه', 'Say what to write')} onChange={(e: any) => { setQ(e.target.value); setAt(-1) }} onKeyDown={(e: any) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) { e.preventDefault(); setAt((n) => (e.key === 'ArrowDown' ? Math.min(list.length - 1, n + 1) : Math.max(-1, n - 1))) }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enter() }
        }} />
        {st === 'run' ? <button type="button" className="ai-go stop" aria-label={L('وقّف', 'Stop')} data-tip={L('وقّف', 'Stop') + '|Esc'} onClick={stop}><i /></button> : <button className="ai-go" disabled={!q.trim()} aria-label={L('ابعت', 'Send')}><ArrowUp size={17} /></button>}
      </form>
      {st === 'done' && !sub && <div className="ai-w-b">
        {edit && <button className={cx('btn sm', main === 'replace' && 'main')} onClick={() => take('replace')}><Replace size={15} />{L('استبدل', 'Replace')}{main === 'replace' && <CornerDownLeft size={13} className="flip" />}</button>}
        <button className={cx('btn sm', main !== 'replace' && 'main')} onClick={() => take(edit ? 'below' : 'here')}>{edit ? <FilePlus2 size={15} /> : <Check size={15} />}{edit ? L('ضيفها تحت', 'Insert below') : L('ضيفها للصفحة', 'Add to the page')}{main !== 'replace' && <CornerDownLeft size={13} className="flip" />}</button>
        {last.current && <button className="btn sm ghost" onClick={() => run(last.current!.kind, last.current!.o)}><RefreshCw size={14} />{L('جرب تاني', 'Try again')}</button>}
        <span className="sp" />
        {edit && a.js.every((b) => b.type === 'blk') && ['improve', 'fix', 'shorter', 'simple', 'tone', 'custom'].includes(last.current?.kind || '') && <button className={cx('btn sm ghost', diff && 'on')} aria-pressed={diff} onClick={() => setDiff(!diff)}>{L('ورّيني الفرق', 'Show changes')}</button>}
        <Ib tip={L('خيارات', 'More')} onClick={(e: any) => menu(e.currentTarget, [{ text: L('انسخ', 'Copy'), icon: <Copy />, f: () => { copyAnswer(show(text)) } }, { text: L('كمّل كلام في المساعد', 'Go on in the assistant'), icon: <Sparkles />, f: () => { beside.id = ''; Object.assign(draftOf('s:new'), { sel: text.slice(0, 20_000) }); shutWriter(); dispatchEvent(new CustomEvent('ai-open')) } }], { w: 220 })}><MoreHorizontal size={16} /></Ib>
        <Ib tip={L('سيبها', 'Discard') + '|Esc'} onClick={drop}><Trash2 size={16} /></Ib>
      </div>}
    </div>
    {!!list.length && <div className="ai-w-l" onMouseDown={(e) => e.preventDefault()}>{list.map((x, i) => <div key={x.t} className={cx('mi', i === at && 'at')} onPointerMove={() => i !== at && setAt(i)} onClick={x.go}>{x.icon && <span className="mic">{x.icon}</span>}<span className="mtx"><span>{x.t}</span></span>{x.deep && <Fw size={14} className="dim" />}</div>)}</div>}
  </div>, host)
}
function Diffed({ p }: { p: Promise<string> }) {
  const [h, setH] = useState('')
  useEffect(() => { let on = true; p.then((x) => on && setH(x)); return () => { on = false } }, [p])
  return <div className="ait ai-diff" dir={lean(h.replace(/<[^>]+>/g, ' '))} dangerouslySetInnerHTML={{ __html: h }} />
}
