// Suggested edits: the mode that turns writing into suggestions, and the card on which one is read, answered and talked about.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, MessageSquare, Undo2, X } from 'lucide-react'
import { tag, type Item } from '../../shared/suggest.ts'
import { call } from './api.ts'
import { ago, count, L, when } from './i18n.ts'
import { bump, local, nameOf, oops, S, setLocal, toast, useT } from './store.ts'
import { cx, Face, Fwd, Ib, pop, touch, type Anchor } from './ui.tsx'
import { Composer, loadThreads, put, ThreadBox, threadsOf } from './comments.tsx'
import { useEd } from './editor/blocks.tsx'
import { hooks, type Ed } from './editor/ed.ts'
import { TURN } from './editor/menus.tsx'

/* ---------- the mode ---------- */
/** The pages on which this person suggests, instead of changing them. */
let on = local<string[]>('suggest', [])
export const suggesting = (page: string) => on.includes(page)
export function setSuggesting(page: string, yes: boolean) {
  on = [...on.filter((x) => x !== page), ...(yes ? [page] : [])].slice(-200)
  setLocal('suggest', on.length ? on : null)
  bump('suggest')
}
let said = 0
/** Says why nothing happened, once for a row of tries. */
export function cannot(page: string, text: string, leave: boolean) {
  if (Date.now() - said < 4000) return
  said = Date.now()
  toast(text, leave ? { act: { label: L('اقفل الوضع', 'Stop suggesting'), f: () => setSuggesting(page, false) } } : {})
}
hooks.no = (ed, why) => cannot(ed.id, why === 'holds' ? L('الصفحات والجداول والزراير والبلوكات المتزامنة مابتتغيرش باقتراح', 'Pages, databases, buttons and synced blocks cannot be changed by a suggestion') : why === 'look' ? L('عرض الأعمدة وألوان الخلايا مابيتغيروش باقتراح', 'Column widths and cell colours cannot be changed by a suggestion') : L('مفيش نقل لصفحة تانية وإنت بتقترح', 'Nothing can be moved to another page while suggesting'), !ed.o.only)

/* ---------- answers ---------- */
/** What waits on a page, for those who may see it. */
export const waitingOn = (ed: Ed | null): Item[] => (ed && !ed.dead && !ed.agreed ? ed.sugs() : [])
export const mayAnswer = (ed: Ed) => ed.o.edit && !ed.o.only
const mayDrop = (ed: Ed, i: Item) => i.by === S.me?.id && !!ed.o.comment && !S.pages.get(ed.id)?.opt.lock
/** Accepts or rejects. One's own that is turned down is only taken back, and nobody has to hear of that. */
export function decide(ed: Ed, l: readonly Item[], ok: boolean) {
  const list = l.map((i) => ({ by: i.by, id: i.id }))
  if (!ed.answer(list, ok) || !mayAnswer(ed)) return
  const tell = ok ? list : list.filter((x) => x.by !== S.me?.id)
  if (tell.length) call('sug.done', { page: ed.id, list: tell, ok }).catch(() => {})
}
/** Many at once, with a way back. */
export function decideAll(ed: Ed, l: readonly Item[], ok: boolean) {
  decide(ed, l, ok)
  const n = count(l.length, ['اقتراح واحد', 'اقتراحين', 'اقتراحات', 'اقتراح'], ['suggestion', 'suggestions'])
  toast(ok ? L('اتقبل ', 'Accepted ') + n : L('اترفض ', 'Rejected ') + n, { act: { label: L('تراجع', 'Undo'), f: () => { if (!ed.dead) ed.undo() } } })
}

/* ---------- in words ---------- */
const KIND: Record<string, [string, string]> = { add: ['إضافة', 'Add'], cut: ['مسح', 'Delete'], swap: ['تبديل', 'Replace'], style: ['تنسيق', 'Format'], lines: ['تقسيم السطور', 'Lines'], turn: ['تغيير الشكل', 'Change'], move: ['نقل', 'Move'] }
const STYLE: Record<string, [string, string]> = { b: ['عريض', 'Bold'], i: ['مايل', 'Italic'], u: ['خط تحت الكلام', 'Underline'], s: ['مشطوب', 'Strikethrough'], code: ['كود', 'Code'], link: ['لينك', 'Link'], fg: ['لون الكلام', 'Text colour'], bg: ['لون الخلفية', 'Highlight'] }
const WHAT: Record<string, [string, string]> = { blk: ['سطر فاضي', 'Empty line'], pre: ['كود', 'Code'], divider: ['خط فاصل', 'Divider'], media: ['ملف', 'File'], bookmark: ['لينك بمعاينة', 'Bookmark'], embed: ['محتوى من موقع', 'Embed'], math: ['معادلة', 'Equation'], toc: ['فهرس', 'Table of contents'], crumbs: ['مسار الصفحة', 'Breadcrumb'], cols: ['أعمدة', 'Columns'], tabs: ['تابات', 'Tabs'], table: ['جدول بسيط', 'Table'] }
const FIELD: Record<string, [string, string]> = { c: ['اللون', 'Colour'], icon: ['الأيقونة', 'Icon'], al: ['المحاذاة', 'Alignment'], w: ['العرض', 'Width'], cap: ['الوصف', 'Caption'], alt: ['وصف الصورة', 'Alt text'], src: ['الملف', 'File'], url: ['اللينك', 'Link'], lang: ['لغة الكود', 'Language'], tex: ['المعادلة', 'Equation'], label: ['العنوان', 'Label'], st: ['بداية الترقيم', 'First number'] }
const word = (x: [string, string] | undefined) => (x ? L(x[0], x[1]) : '')
const form = (a: Record<string, any>) => { const t = a.tog && /^h/.test(a.t) ? 't' + a.t : a.t, x = TURN.find(([k]) => k === t); return x ? L(x[2], x[3]) : '' }
function about(i: Item): ReactNode {
  if (i.style) return [...i.style.on.map((k) => word(STYLE[k])), ...i.style.off.map((k) => L('من غير ', 'No ') + word(STYLE[k]).toLowerCase())].filter(Boolean).join(L('، ', ', '))
  if (!i.set) return null
  const { was, now } = i.set, ks = Object.keys(was).filter((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]))
  if (ks.includes('t') || ks.includes('tog')) { const a = form({ ...now, ...was }), b = form(now); if (a && b && a !== b) return <>{a} <Fwd size={13} /> {b}</> }
  if (ks.includes('chk')) return now.chk ? L('علامة خلصت', 'Checked') : L('شيل علامة خلصت', 'Unchecked')
  return [...new Set(ks.map((k) => word(FIELD[k])).filter(Boolean))].join(L('، ', ', '))
}
const shown = (t: string) => (t && !t.trim() ? L('مسافة', 'Space') : t)
export interface Said { kind: string; was: string; now: string }
/** What a suggestion takes away and puts in. */
export function Words({ i, item, onJump }: { i: Said; item?: Item; onJump?: () => void }) {
  const same = ['turn', 'move', 'style', 'lines'].includes(i.kind), more = item && about(item), t = i.now || i.was
  return <button className="sg-w" disabled={!onJump} onClick={onJump}>
    <span className="sg-k">{word(KIND[i.kind])}{more ? <span className="sg-m">{more}</span> : null}</span>
    {same ? t && <span className="sg-t" dir="auto">{shown(t)}</span> : <>{i.was && <del className="sg-t" dir="auto">{shown(i.was)}</del>}{i.now && <ins className="sg-t" dir="auto">{shown(i.now)}</ins>}</>}
    {!t && item && <span className="sg-t mut">{word(WHAT[item.what])}</span>}
  </button>
}

/* ---------- the card ---------- */
/** The suggestions whose words are lit on the page, because they are open. */
export const litS = { tags: [] as string[] }
export function SugCard({ ed, i, onJump }: { ed: Ed; i: Item; onJump?: () => void }) {
  const page = ed.id, k = tag(i), t = threadsOf(page).find((x) => x.sug === k), may = mayAnswer(ed)
  const [write, setWrite] = useState(false)
  return <article className="sg" data-sg={k}>
    <header className="sg-h"><Face id={i.by} s={26} /><b className="ell" dir="auto">{nameOf(i.by)}</b><small className="dim" title={when(i.at)}>{ago(i.at)}</small>
      <span className="sg-a">{may ? <><Ib className="s is-yes" tip={L('اقبل', 'Accept')} onClick={() => decide(ed, [i], true)}><Check size={17} /></Ib><Ib className="s is-no" tip={L('ارفض', 'Reject')} onClick={() => decide(ed, [i], false)}><X size={17} /></Ib></> : mayDrop(ed, i) && <button className="btn sm ghost" onClick={() => decide(ed, [i], false)}><Undo2 size={14} />{L('اسحب الاقتراح', 'Withdraw')}</button>}</span></header>
    <Words i={i} item={i} onJump={onJump} />
    {t ? <ThreadBox t={t} page={page} may={S.pages.get(page)?.level === 'full'} bare reply={!!ed.o.comment} />
      : ed.o.comment && S.me?.id && (write || !touch ? <div className="thr-r sg-r"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} small auto={write} place={L('اكتب تعليق', 'Add a comment')} send={async (body, files) => { put(await call('thread.add', { page, sug: { by: i.by, id: i.id }, body, files })) }} /></div> : <button className="thr-more sg-r" onClick={() => setWrite(true)}><MessageSquare size={14} />{L('علّق', 'Comment')}</button>)}
  </article>
}
/** Opens the suggestions at one place on the page. */
export function openSugs(ed: Ed, tags: string[], a: Anchor) {
  if (!waitingOn(ed).some((i) => tags.includes(tag(i)))) return false
  const light = (l: string[]) => { litS.tags = l; bump('sugs:' + ed.id) }
  pop(a, (close) => <Few ed={ed} tags={tags} close={close} />, { w: 370, cls: 'cm-pop', id: 'sg' + tags[0], onClose: () => light([]) })
  light(tags)
  return true
}
function Few({ ed, tags, close }: { ed: Ed; tags: string[]; close: () => void }) {
  useEd(ed, 'doc'); useEd(ed, 'edit'); useT('threads:' + ed.id)
  useEffect(() => { loadThreads(ed.id).catch(oops) }, [ed])
  const l = waitingOn(ed).filter((i) => tags.includes(tag(i)))
  useEffect(() => { if (!l.length) close() }, [l.length])
  return <div className={cx('sg-l', l.length > 1 && 'is-many')}>{l.map((i) => <SugCard key={tag(i)} ed={ed} i={i} />)}</div>
}
