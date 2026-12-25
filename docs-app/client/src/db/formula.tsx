// The formula window: write it, see the answer on a real row while typing, and look up any function.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, CircleCheck, Sparkles, TriangleAlert } from 'lucide-react'
import type { Prop, PropType } from '../../../shared/types.ts'
import { FN_NAMES, toShown } from '../../../shared/formula.ts'
import { fold } from '../../../shared/engine.ts'
import { GROUPS, type Fn } from '../../../shared/fnwords.ts'
import { call } from '../api.ts'
import { oops, S, UNTITLED } from '../store.ts'
import { errText, L } from '../i18n.ts'
import { cx, keys, pop, Spin, type Anchor } from '../ui.tsx'
import { aiOn } from '../aistore.ts'
import { Fv } from './cells.tsx'
import { rowOf, setProp } from './core.tsx'
import { PropIcon, typeName } from './types.tsx'

const ALL = GROUPS.flatMap((g) => g[2])
const NAMES = new Set([...FN_NAMES, 'and', 'or', 'not'])
const PROP_HINT: Partial<Record<PropType, [string, string]>> = { date: ['تاريخ أو فترة. جرب dateStart وdateBetween.', 'A date or range. Try dateStart and dateBetween.'], relation: ['قايمة صفحات. جرب map وfilter.', 'A list of pages. Try map and filter.'], person: ['قايمة ناس. جرب first وname.', 'A list of people. Try first and name.'], multi: ['قايمة نصوص. جرب includes وjoin.', 'A list of texts. Try includes and join.'], number: ['رقم.', 'A number.'], checkbox: ['صح أو غلط.', 'True or false.'], select: ['اسم الاختيار كنص.', "The option's name as text."], status: ['اسم الحالة كنص.', "The status's name as text."] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** Colours the text behind the box. It never changes a single letter, so the two stay on top of each other. */
function paint(src: string, at: number | null, names: Set<string>): string {
  const re = /(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|(prop\(\s*"(?:\\.|[^"\\])*"?\s*\)?)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(\d+(?:\.\d+)?)|(true|false|current|index)\b|([A-Za-z_]\w*)/g
  let out = '', i = 0
  const put = (from: number, to: number, cls?: string) => { if (to <= from) return; const mark = at != null && at >= from && at < to; const t = esc(src.slice(from, to)); out += cls || mark ? `<span class="${cx(cls, mark && 'bad')}">${t}</span>` : t }
  for (let m; (m = re.exec(src)); ) { put(i, m.index); const c = m[1] ? 'x-c' : m[2] ? (names.has((/"((?:\\.|[^"\\])*)/.exec(m[2])?.[1] || '').replace(/\\(.)/g, '$1')) || /\.\s*$/.test(src.slice(0, m.index)) ? 'x-p' : 'x-p no') : m[3] ? 'x-s' : m[4] ? 'x-n' : m[5] ? 'x-k' : NAMES.has(m[6]) ? 'x-f' : ''; put(m.index, m.index + m[0].length, c); i = m.index + m[0].length }
  put(i, src.length)
  return out + '\n'
}

export const formulaPop = (a: Anchor, db: string, p: Prop, row?: string) => pop(a, (close) => <Formula db={db} p={p} row={row} close={close} />, { w: 'min(720px, calc(100vw - 16px))', cls: 'fx-pop' })
export function Formula({ db, p, row, close, value, save, vars }: { db: string; p?: Prop; row?: string; close: () => void; value?: string; save?: (src: string) => void; vars?: string[] }) {
  const props = S.dbs.get(db)?.db.props || []
  const first = toShown(value ?? p?.formula?.src ?? '', props)
  const [src, setSrc] = useState(first)
  const [out, setOut] = useState<any>(null)
  const [pick, setPick] = useState<{ fn?: Fn; p?: Prop } | null>(null)
  const [word, setWord] = useState<{ from: number; to: number; q: string } | null>(null)
  const ta = useRef<HTMLTextAreaElement>(null), back = useRef<HTMLPreElement>(null), list = useRef<HTMLDivElement>(null)
  const names = useMemo(() => new Set(props.map((x) => x.name)), [props])
  useEffect(() => {
    if (!src.trim()) { setOut(null); return }
    let live = true
    const t = setTimeout(() => { call('formula.test', { db, src, id: p?.id, row }).then((r) => live && setOut(r)).catch(() => {}) }, 160)
    return () => { live = false; clearTimeout(t) }
  }, [src])
  useLayoutEffect(() => { const e = ta.current!; e.style.height = '0'; e.style.height = Math.max(84, Math.min(280, e.scrollHeight)) + 'px'; back.current!.style.height = e.style.height }, [src])
  useEffect(() => { const e = ta.current!; e.focus(); e.setSelectionRange(9e6, 9e6) }, [])
  const [ask, setAsk] = useState(''), [asking, setAsking] = useState(false), [note, setNote] = useState<{ t: string; was?: string } | null>(null)
  /** Says it in words, and the assistant writes the formula. What was there can be put back. */
  const askAi = async () => {
    const q = ask.trim()
    if (!q || asking) return
    setAsking(true); setNote(null)
    try {
      const r = await call('ai.formula', { db, id: p?.id, ask: q, now: src.trim() })
      if (r.formula) { setNote({ t: r.note, was: src }); setSrc(r.formula); setWord(null); setAsk('') } else setNote({ t: r.note || L('الأعمدة الموجودة مش كفاية للحساب ده.', 'The columns here are not enough for this.') })
    } catch (e) { oops(e) }
    setAsking(false)
  }
  const f = fold(word?.q || '')
  const hitP = props.filter((x) => x.id !== p?.id && x.type !== 'button' && (!f || fold(x.name).includes(f)))
  const hitF = GROUPS.map(([ar, en, l]) => [L(ar, en), l.filter((x) => !f || x[0].toLowerCase().startsWith(f) || (f.length > 2 && fold(x[2] + x[3]).includes(f)))] as const).filter((g) => g[1].length)
  const flat: { fn?: Fn; p?: Prop }[] = [...hitP.map((x) => ({ p: x })), ...hitF.flatMap((g) => g[1].map((fn) => ({ fn })))]
  const cur = pick && flat.some((x) => (x.p ? x.p.id === pick.p?.id : x.fn === pick.fn)) ? pick : word ? flat[0] : pick
  const look = (v: string, at: number) => {
    const left = v.slice(0, at)
    // Inside quotes only a column name makes sense, and only right after prop(.
    const inProp = /\bprop\(\s*"([^"]*)$/.exec(left)
    if (inProp) return setWord({ from: at - inProp[0].length, to: v[at] === '"' ? at + (v[at + 1] === ')' ? 2 : 1) : at, q: inProp[1] })
    if (((left.match(/"/g) || []).length % 2)) return setWord(null)
    const w = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(left)
    setWord(w ? { from: at - w[0].length, to: at, q: w[0] } : null)
  }
  const put = (x: { fn?: Fn; p?: Prop }) => {
    const e = ta.current!
    const from = word?.from ?? e.selectionStart, to = word?.to ?? e.selectionEnd
    const op = x.fn && ['and', 'or', 'not'].includes(x.fn[0])
    const t = x.p ? `prop("${x.p.name.replace(/(["\\])/g, '\\$1')}")` : op ? x.fn![0] + ' ' : x.fn![0] + '()'
    const n = src.slice(0, from) + t + src.slice(to), at = from + t.length - (x.fn && !op && !['now', 'today', 'pi', 'e', 'id'].includes(x.fn[0]) ? 1 : 0)
    setSrc(n); setWord(null)
    requestAnimationFrame(() => { e.focus(); e.setSelectionRange(at, at) })
  }
  const bad = out?.err
  const done = async () => { if (bad) return; if (save) { save(src.trim()); close(); return } if (src.trim() === first.trim() || (await setProp(db, p!.id, { formula: { src: src.trim() } }))) close() }
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') return
    e.stopPropagation()
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); done(); return }
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); if (word && cur) put(cur); else { const t = e.currentTarget, at = t.selectionStart; setSrc(src.slice(0, at) + '  ' + src.slice(t.selectionEnd)); requestAnimationFrame(() => t.setSelectionRange(at + 2, at + 2)) } return }
    if (word && flat.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); const i = flat.findIndex((x) => x === cur || (x.p ? x.p.id === cur?.p?.id : x.fn === cur?.fn)); setPick(flat[(i + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length]); return }
    if (word && cur && e.key === 'Enter' && !e.shiftKey && word.q.length > 0 && (cur.p ? fold(cur.p.name) !== f || /prop\(/.test(src.slice(word.from, word.to)) : cur.fn![0] !== word.q)) { e.preventDefault(); put(cur); return }
    // Brackets and quotes close themselves, and typing the closing one steps over it.
    const t = e.currentTarget, a = t.selectionStart, b = t.selectionEnd, pair = ({ '(': ')', '[': ']', '"': '"' } as Record<string, string>)[e.key]
    if ([')', ']', '"'].includes(e.key) && a === b && src[a] === e.key) { e.preventDefault(); t.setSelectionRange(a + 1, a + 1); look(src, a + 1); return }
    if (pair && !(e.key === '"' && /[\w"]$/.test(src.slice(0, a)) && a === b)) { e.preventDefault(); const n = src.slice(0, a) + e.key + src.slice(a, b) + pair + src.slice(b); setSrc(n); requestAnimationFrame(() => { t.setSelectionRange(a + 1, b + 1); look(n, a + 1) }) }
    if (e.key === 'Backspace' && a === b && a > 0 && ['()', '[]', '""'].includes(src.slice(a - 1, a + 1))) { e.preventDefault(); const n = src.slice(0, a - 1) + src.slice(a + 1); setSrc(n); requestAnimationFrame(() => { t.setSelectionRange(a - 1, a - 1); look(n, a - 1) }) }
  }
  useEffect(() => { list.current?.querySelector('.mi.at')?.scrollIntoView({ block: 'nearest' }) }, [cur])
  const r = row ? rowOf(db, row) : null
  const same = (x: { fn?: Fn; p?: Prop }) => (x.p ? x.p.id === cur?.p?.id : x.fn === cur?.fn)
  return <div className="fx">
    {aiOn() && !vars?.length && <div className={cx('fx-ask', asking && 'on')}><Sparkles size={16} /><input dir="auto" value={ask} readOnly={asking} maxLength={2000} aria-label={L('اكتبها بالكلام', 'Say it in words')} placeholder={src.trim() ? L('قول عايز تغيّر إيه في المعادلة', 'Say what to change in the formula') : L('قول عايز تحسب إيه بالكلام العادي، والمساعد يكتب المعادلة', 'Say what you want to work out, and the assistant writes the formula')} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); askAi() } }} />{asking ? <Spin size={16} /> : <button className="ib s" disabled={!ask.trim()} data-tip={L('اكتب المعادلة', 'Write the formula')} aria-label={L('اكتب المعادلة', 'Write the formula')} onClick={askAi}><ArrowUp size={16} /></button>}</div>}
    <div className="fx-in"><pre ref={back} dir="ltr" aria-hidden dangerouslySetInnerHTML={{ __html: paint(src, bad ? out.at : null, names) }} /><textarea ref={ta} dir="ltr" spellCheck={false} value={src} placeholder={'prop("' + (props.find((x) => x.type === 'number')?.name || 'Price') + '") * 2'} aria-label={L('المعادلة', 'Formula')} onChange={(e) => { setSrc(e.target.value); look(e.target.value, e.target.selectionStart) }} onKeyDown={key} onClick={(e) => look(src, e.currentTarget.selectionStart)} onScroll={(e) => { back.current!.scrollTop = e.currentTarget.scrollTop }} /></div>
    <div className={cx('fx-out', bad && 'bad')}>{!src.trim() ? <span className="dim">{L('اكتب المعادلة، والنتيجة هتظهر هنا على صف حقيقي.', 'Write the formula and the answer shows here on a real row.')}</span> : bad ? <><TriangleAlert size={15} /><span>{errText(out.err)}</span></> : out ? <><CircleCheck size={15} className="okc" /><span className="mut ell" dir="auto">{out.title ?? r?.title ?? UNTITLED()}</span><b>=</b><span className="fx-v" dir="auto">{out.v == null || out.v === '' || (Array.isArray(out.v) && !out.v.length) ? <i className="dim">{L('فاضي', 'Empty')}</i> : <Fv v={out.v} p={p} />}</span></> : null}
      <span className="sp" /><button className="btn sm main" disabled={!!bad} onClick={done} data-tip={L('احفظ', 'Save') + '|Mod+Enter'}>{L('تمام', 'Done')}</button></div>
    {note && <div className="fx-n"><Sparkles size={14} /><span className="sp" dir="auto">{note.t}</span>{note.was != null && <button className="lnk" onClick={() => { setSrc(note.was!); setNote(null) }}>{note.was.trim() ? L('رجّع القديمة', 'Put the old one back') : L('امسحها', 'Clear it')}</button>}</div>}
    <div className="fx-b"><div className="fx-l" ref={list}>
      {!!vars?.length && <><div className="mhead">{L('قيم من الخطوات', 'Values from steps')}</div>{vars.map((v) => <div key={v} className="mi" onMouseDown={(e) => { e.preventDefault(); const t = ta.current!, at = word?.from ?? t.selectionStart; setSrc(src.slice(0, at) + v + src.slice(word?.to ?? t.selectionEnd)) }}><span className="mtx"><span dir="ltr">{v}</span></span></div>)}</>}
      {!!hitP.length && <div className="mhead">{L('الأعمدة', 'Properties')}</div>}
      {hitP.map((x) => <div key={x.id} className={cx('mi', same({ p: x }) && 'at')} onPointerMove={() => !same({ p: x }) && setPick({ p: x })} onMouseDown={(e) => { e.preventDefault(); put({ p: x }) }}><span className="mic"><PropIcon p={x} s={15} /></span><span className="mtx"><span dir="auto">{x.name}</span></span></div>)}
      {hitF.map(([n, l]) => <div key={n}><div className="mhead">{n}</div>{l.map((x) => <div key={x[0]} className={cx('mi', same({ fn: x }) && 'at')} onPointerMove={() => !same({ fn: x }) && setPick({ fn: x })} onMouseDown={(e) => { e.preventDefault(); put({ fn: x }) }}><span className="mic fxf">ƒ</span><span className="mtx"><span dir="ltr">{x[0]}</span></span></div>)}</div>)}
      {!flat.length && <div className="mempty">{L('مفيش حاجة بالاسم ده', 'Nothing by that name')}</div>}
    </div><div className="fx-h">{cur?.fn ? <><b dir="ltr">{cur.fn[0]}</b><p>{L(cur.fn[2], cur.fn[3])}</p><small className="mut">{L('شكلها', 'How to write it')}</small><code dir="ltr">{cur.fn[1]}</code><small className="mut">{L('مثال', 'Example')}</small><code dir="ltr">{cur.fn[4]}</code></> : cur?.p ? <><b className="row"><PropIcon p={cur.p} />{cur.p.name}</b><p>{L('عمود من نوع ', 'Column type: ')}{typeName(cur.p.type)}. {L(...(PROP_HINT[cur.p.type] || ['', '']))}</p><code dir="ltr">{`prop("${cur.p.name}")`}</code></> : <><b><Sparkles size={15} /> {L('ازاي تكتب معادلة', 'How formulas work')}</b><p>{L('دوس على عمود أو دالة من القايمة عشان تتحط في المعادلة. تقدر كمان تكتبها بالنقطة زي Notion:', 'Click a column or function in the list to add it. You can also use dots, as in Notion:')}</p><code dir="ltr">{'prop("Tasks").filter(current.prop("Done")).length()'}</code><p className="dim">{L(`احفظ بـ ${keys('Mod+Enter')}، وكمّل الاسم بـ Tab.`, `Save with ${keys('Mod+Enter')}, complete a name with Tab.`)}</p></>}</div></div>
  </div>
}
export const FN_HELP = ALL
