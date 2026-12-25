// The assistant: a page of its own with every conversation, and a panel beside the open page.
import './css/ai.css'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Brain, ChevronDown, Copy, CornerUpRight, Eye, FilePlus2, FileText, Folder, Globe, History, Key, ListChecks, Maximize2, MessageSquare, Mic, MicOff, MoreHorizontal, PanelRight, Paperclip, PencilLine, Plus, RefreshCw, RotateCcw, Search, Send, Sparkles, SquarePen, Table2, TextQuote, Trash2, TriangleAlert, Undo2, Users, X, Zap } from 'lucide-react'
import type { AiChat, AiPart, AiRef, AiSrc, AiStep, AiTurn } from '../../shared/ai.ts'
import { call, pickFiles, upload } from './api.ts'
import { ago, count, errText, fname, L, size } from './i18n.ts'
import { bump, did, isAdmin, isGuest, nameOf, oops, putPage, refOf, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, askText, cx, Face, Grow, Ib, Loading, menu, PIcon, pop, retype, Safe, Seg, Spin, touch, useSize, type Item } from './ui.tsx'
import { go, openPage, pagePath, queryOf, setQuery, useRoute } from './route.ts'
import { PagePick } from './pickers.tsx'
import { apart, copyAnswer, lean, TextV } from './aitext.tsx'
import { aiOn, beside, clearDraft, draftOf, how, list, loadList, put, useTalk, type Draft } from './aistore.ts'
import { canHear, listen, type Ear } from './voice.ts'
import { sayCause } from './agentwords.tsx'
import { agentPath } from './route.ts'
import type { Ed } from './editor/ed.ts'

/* ---------- what a step says ---------- */
type Words = [Icon: any, now: string, done: string, nowEn: string, doneEn: string]
const W: Record<string, Words> = {
  search: [Search, 'بدوّر على', 'دوّرت على', 'Searching for', 'Searched for'],
  fetch: [FileText, 'بقرا', 'قريت', 'Reading', 'Read'],
  list_pages: [Folder, 'بشوف الصفحات اللي جوه', 'شفت الصفحات اللي جوه', 'Looking through the pages in', 'Looked through the pages in'],
  get_database: [Table2, 'بشوف أعمدة', 'شفت أعمدة', 'Looking at the columns of', 'Looked at the columns of'],
  query_database: [Table2, 'بجيب بيانات من', 'جبت بيانات من', 'Reading rows of', 'Read rows of'],
  list_comments: [MessageSquare, 'بقرا التعليقات على', 'قريت التعليقات على', 'Reading the comments on', 'Read the comments on'],
  list_people: [Users, 'بشوف مين في الفريق', 'شفت مين في الفريق', 'Looking up people', 'Looked up people'],
  create_page: [FilePlus2, 'بكتب صفحة', 'عملت صفحة', 'Writing', 'Made'],
  create_database: [Table2, 'بعمل جدول', 'عملت جدول', 'Making the database', 'Made the database'],
  update_page: [PencilLine, 'بعدّل', 'عدّلت', 'Editing', 'Edited'],
  update_database: [Table2, 'بعدّل جدول', 'عدّلت جدول', 'Changing', 'Changed'],
  add_rows: [Plus, 'بضيف', 'ضفت', 'Adding', 'Added'],
  update_rows: [PencilLine, 'بعدّل', 'عدّلت', 'Updating', 'Updated'],
  add_comment: [MessageSquare, 'بكتب تعليق على', 'كتبت تعليق على', 'Commenting on', 'Commented on'],
  move_page: [CornerUpRight, 'بنقل', 'نقلت', 'Moving', 'Moved'],
  move_to_trash: [Trash2, 'بنقل للمهملات', 'نقلت للمهملات', 'Moving to the trash', 'Moved to the trash'],
  send_note: [Send, 'ببعت رسالة لـ', 'بعت رسالة لـ', 'Writing to', 'Wrote to'],
}
const BACK: Words = [RotateCcw, 'برجّع من المهملات', 'رجّعت من المهملات', 'Restoring', 'Restored']
/** Steps that only read. They are folded into one line once the answer goes on. */
const READS = new Set(['search', 'fetch', 'list_pages', 'get_database', 'query_database', 'list_comments', 'list_people'])
const WANT: Record<string, [string, string]> = { trash: ['عايز أنقل للمهملات', 'I would like to move to the trash'], comment: ['عايز أكتب تعليق على', 'I would like to comment on'], many: ['عايز أعدّل', 'I would like to update'], columns: ['عايز أمسح أعمدة من', 'I would like to remove columns from'], values: ['عايز أغيّر أعمدة في', 'I would like to change columns of'], move: ['عايز أنقل', 'I would like to move'], tell: ['عايز أبعت رسالة لـ', 'I would like to write to'] }
const WHY: Record<string, [string, string]> = {
  trash: ['هتفضل في المهملات وتقدر ترجّعها من هناك.', 'They stay in the trash, where you can restore them.'], comment: ['التعليق هيظهر باسمك، وهيوصل للي متابعين الصفحة.', 'It appears under your name, and people who follow the page are told.'],
  many: ['ده تعديل على صفوف كتير مرة واحدة.', 'This changes many rows at once.'], columns: ['القيم اللي في الأعمدة دي هتتمسح معاها.', 'The values in these columns go with them.'], values: ['فيه قيم موجودة ممكن تضيع مع التغيير ده.', 'Some values that are there now may be lost.'], move: ['مكانها الجديد بيشوفه ناس مختلفة.', 'Different people can see the new place.'], tell: ['هتوصلهم في الوارد باسمي.', 'It reaches their inbox under my name.'],
}
const WHAT: Record<string, [string, string]> = { title: ['العنوان', 'title'], icon: ['الأيقونة', 'icon'], cover: ['الغلاف', 'cover'], text: ['النص', 'text'], values: ['الأعمدة', 'columns'] }
/** Steps whose words are shown: other people read them. */
const SAYS = new Set(['add_comment', 'send_note'])
const rowsN = (n = 0) => count(n, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])

export function RefB({ r }: { r: AiRef }) {
  useT(r.id ? 'page:' + r.id : 'none')
  const now = r.id ? S.pages.get(r.id) || refOf(r.id) : null
  const title = (now && !(now as any).none && now.title) || r.title || UNTITLED(), body = <><PIcon icon={now?.icon ?? r.icon} kind={r.kind} s={15} /><bdi>{title}</bdi></>
  return r.id ? <a className="ai-ref" href={pagePath(r.id)} onClick={(e) => { e.preventDefault(); openPage(r.id, e) }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); openPage(r.id, e) } }}>{body}</a> : <span className="ai-ref is-off">{body}</span>
}
const Refs = ({ p }: { p: AiStep }) => <>{(p.on || []).slice(0, 4).map((r, i) => <RefB key={r.id || i} r={r} />)}{(p.n || 0) > Math.min(4, p.on?.length || 0) && !!p.on?.length && p.op !== 'add_rows' && p.op !== 'search' && p.op !== 'query_database' && <span className="mut num">+{p.n! - Math.min(4, p.on.length)}</span>}</>
const Place = ({ r }: { r: AiRef }) => (r.id ? <RefB r={r} /> : <bdi className="ai-b">{r.title || L('صفحاتك الخاصة', 'your private pages')}</bdi>)
function StepWords({ p }: { p: AiStep }): ReactNode {
  const w = p.op === 'move_to_trash' && p.what?.[0] === 'restore' ? BACK : W[p.op] || [Sparkles, p.op, p.op, p.op, p.op]
  const done = p.st === 'ok', verb = p.st === 'ask' && p.why && WANT[p.why] ? L(...WANT[p.why]) : done ? L(w[2], w[4]) : p.st === 'bad' ? L('حاولت ' + w[1].replace(/^ب/, 'أ'), 'Tried ' + w[3].toLowerCase()) : L(w[1], w[3])
  const q = p.q ? <bdi className="ai-b">«{p.q}»</bdi> : null
  switch (p.op) {
    case 'search': return <>{verb} {q}{p.to && <> {L('جوه', 'in')} <Place r={p.to} /></>}{done && <span className="mut"> · {p.n ? count(p.n, ['نتيجة واحدة', 'نتيجتين', 'نتايج', 'نتيجة'], ['result', 'results']) : L('مفيش نتايج', 'nothing found')}</span>}</>
    case 'list_people': return <>{verb}</>
    case 'list_pages': return p.to ? <>{verb} <Place r={p.to} /></> : <>{done ? L('شفت قايمة الصفحات', 'Looked through the pages') : L('بشوف قايمة الصفحات', 'Looking through the pages')}</>
    case 'query_database': return <>{verb} <Refs p={p} />{q && <> {q}</>}{done && p.n != null && <span className="mut"> · {rowsN(p.n)}</span>}</>
    case 'add_rows': return <>{verb} {p.n ? rowsN(p.n) : L('صفوف', 'rows')} {L('في', 'to')} <Refs p={p} /></>
    case 'update_rows': return <>{verb} {p.n ? rowsN(p.n) : L('صفوف', 'rows')}{(p.n || 0) <= 3 && <> <Refs p={p} /></>}{!!p.what?.length && <span className="mut"> · {p.what.slice(0, 4).map((x) => (x === 'title' ? L('العنوان', 'title') : x)).join(L('، ', ', '))}</span>}</>
    case 'update_page': return <>{verb} <Refs p={p} />{!!p.what?.length && <span className="mut"> · {p.what.map((x) => (WHAT[x] ? L(...WHAT[x]) : x)).join(L('، ', ', '))}</span>}</>
    case 'update_database': return <>{verb} <Refs p={p} />{!!p.what?.length && <span className="mut"> · {p.what.slice(0, 5).join(L('، ', ', '))}</span>}</>
    case 'create_page': case 'create_database': return <>{verb} <Refs p={p} />{(p.to || done) && <> {L('في', 'in')} <Place r={p.to || { id: '', title: '' }} /></>}</>
    case 'move_page': return <>{verb} <Refs p={p} /> {L('لـ', 'to')} {p.to && <Place r={p.to} />}</>
    case 'send_note': return <>{verb}{p.what?.length ? <bdi className="ai-b">{p.what.slice(0, 3).join(L('، ', ', '))}</bdi> : L('حد في الفريق', ' somebody in the team')}{(p.what?.length || 0) > 3 && <span className="mut num"> +{p.what!.length - 3}</span>}{!!p.on?.length && <> {L('عن', 'about')} <Refs p={p} /></>}</>
    default: return <>{verb} <Refs p={p} /></>
  }
}

/* ---------- an answer ---------- */
type Seg_ = { k: 'trail'; l: AiPart[] } | { k: 'acts'; l: AiStep[] } | { k: 'text'; p: Extract<AiPart, { k: 'text' }> } | { k: 'end'; code: string }
function segsOf(parts: AiPart[]): Seg_[] {
  const out: Seg_[] = []
  for (const p of parts) {
    const l = out.at(-1)
    if (p.k === 'text') { if (p.s.trim()) out.push({ k: 'text', p }) } else if (p.k === 'end') out.push({ k: 'end', code: p.code })
    else if (p.k === 'say' || p.k === 'web' || (p.k === 'step' && READS.has(p.op))) { if (l?.k === 'trail') l.l.push(p); else out.push({ k: 'trail', l: [p] }) } else if (p.k === 'step') { if (l?.k === 'acts') l.l.push(p); else out.push({ k: 'acts', l: [p] }) }
  }
  return out
}
const Think = ({ text }: { text?: ReactNode }) => <div className="ai-think"><Sparkles size={15} /><span className="ai-shine">{text || L('بفكّر', 'Thinking')}</span></div>
const site = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
function Srcs({ l }: { l: AiSrc[] }) { return <span className="ai-srcs">{l.slice(0, 8).map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" data-tip={s.title}><Globe size={12} /><bdi>{site(s.url)}</bdi></a>)}{l.length > 8 && <span className="mut num">+{l.length - 8}</span>}</span> }
function TrailLine({ p }: { p: AiPart }) {
  if (p.k === 'say') return <li className="is-say"><span className="ai-ic"><Sparkles size={14} /></span><div dir={lean(p.s)}>{p.s}</div></li>
  if (p.k === 'web') return <li><span className="ai-ic">{p.st === 'run' ? <Spin size={14} /> : <Globe size={14} />}</span><div>{p.st === 'run' ? L('ببحث في الويب', 'Searching the web') : L('بحثت في الويب', 'Searched the web')}{p.q && <> <bdi className="ai-b">«{p.q}»</bdi></>}{!!p.src?.length && <Srcs l={p.src} />}</div></li>
  if (p.k !== 'step') return null
  const I = (W[p.op] || W.search)[0]
  return <li className={'is-' + p.st}><span className="ai-ic">{p.st === 'run' || p.st === 'prep' ? <Spin size={14} /> : <I size={14} />}</span><div><StepWords p={p} />{p.st === 'bad' && <small className="bad-t">{L('ماظبطتش', 'did not work')}</small>}</div></li>
}
function Trail({ l, live }: { l: AiPart[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const steps = l.filter((p) => p.k !== 'say'), last = l.at(-1)!
  if (!live && !steps.length) return null
  const n = (ops: string[]) => l.filter((p) => p.k === 'step' && ops.includes(p.op)).length, read = new Set(l.flatMap((p) => (p.k === 'step' && p.op === 'fetch' ? (p.on || []).map((r) => r.id) : []))).size
  const dbs = new Set(l.flatMap((p) => (p.k === 'step' && ['query_database', 'get_database'].includes(p.op) ? (p.on || []).map((r) => r.id) : []))).size, look = n(['search', 'list_pages']), web = l.filter((p) => p.k === 'web').length
  const sum = [look && L(`دوّرت ${look === 1 ? 'مرة' : look === 2 ? 'مرتين' : look + (look > 10 ? ' مرة' : ' مرات')}`, `Searched ${look === 1 ? 'once' : look + ' times'}`), read && L(`قريت ${count(read, ['صفحة', 'صفحتين', 'صفحات', 'صفحة'], ['', ''])}`, `read ${read} ${read === 1 ? 'page' : 'pages'}`), dbs && L(`شفت بيانات ${count(dbs, ['جدول', 'جدولين', 'جداول', 'جدول'], ['', ''])}`, `looked at ${dbs} ${dbs === 1 ? 'database' : 'databases'}`), web && L('بحثت في الويب', 'searched the web')].filter(Boolean) as string[]
  const text = (sum.length ? sum : [L('شفت شوية تفاصيل', 'Looked a few things up')]).join(L('، ', ', '))
  const now = last.k === 'say' ? last.s : last.k === 'web' && last.st === 'run' ? L('ببحث في الويب', 'Searching the web') : last.k === 'step' && (last.st === 'run' || last.st === 'prep') ? <StepWords p={last} /> : null
  return <div className="ai-trail">
    {live ? <button className="ai-think" onClick={() => setOpen(!open)}><Sparkles size={15} /><span className="ai-shine">{now || L('بفكّر', 'Thinking')}</span>{steps.length > 1 && <ChevronDown size={14} className={cx('ai-ch', open && 'up')} />}</button>
      : <button className="ai-sum" onClick={() => setOpen(!open)} aria-expanded={open}><span>{text.charAt(0).toUpperCase() + text.slice(1)}</span><ChevronDown size={14} className={cx('ai-ch', open && 'up')} /></button>}
    {open && <ul>{l.map((p, i) => <TrailLine key={i} p={p} />)}</ul>}
  </div>
}
function Act({ p, chat, turn }: { p: AiStep; chat: string; turn: string }) {
  const [busy, setBusy] = useState(false)
  const w = p.op === 'move_to_trash' && p.what?.[0] === 'restore' ? BACK : W[p.op] || W.update_page, I = w[0]
  const back = async () => { setBusy(true); const r = await tryIt(call('ai.undo', { turn, id: p.id })); setBusy(false); if (r) toast(r.left ? L('رجّعتها، ما عدا اللي حد غيّره بعدها', 'Undone, except for what somebody changed since') : L('رجّعتها زي ما كانت', 'Put back as it was')) }
  const say = async (ok: string) => { setBusy(true); await tryIt(call('ai.answer', { chat, id: p.id, ok })); setBusy(false) }
  if (p.st === 'ask') return <div className="ai-ask">
    <div className="ai-ask-h"><span className="im-t c-orange"><I size={16} /></span><div className="sp"><b><StepWords p={p} /></b>{p.why && WHY[p.why] && <small>{L(...WHY[p.why])}</small>}</div></div>
    {SAYS.has(p.op) && p.q && <blockquote dir={lean(p.q)}>{p.q}</blockquote>}
    <div className="row wrap"><button className="btn sm main" disabled={busy} onClick={() => say('yes')}>{L('نفّذ', 'Allow')}</button><button className="btn sm" disabled={busy} onClick={() => say('no')}>{L('لأ', "Don't")}</button><span className="sp" /><button className="btn sm ghost" disabled={busy} onClick={() => say('all')}>{L('وافق على النوع ده في المحادثة كلها', 'Allow this kind for the whole chat')}</button></div>
  </div>
  const wait = p.st === 'prep' || p.st === 'run'
  return <div className={cx('ai-act', 'is-' + p.st, p.undone && 'is-undone')}>
    <span className="ai-ic">{wait ? <Spin size={16} /> : p.st === 'bad' ? <TriangleAlert size={16} /> : p.st === 'no' ? <X size={16} /> : <I size={16} />}</span>
    <div className="sp"><span><StepWords p={p} /></span>
      {p.st === 'prep' && !!p.len && p.len > 200 && <small className="num">{L(`${p.len.toLocaleString('en')} حرف لحد دلوقتي`, `${p.len.toLocaleString('en')} letters so far`)}</small>}
      {p.st === 'bad' && <small className="bad-t">{L('ماظبطتش', 'This did not work')}</small>}
      {p.st === 'no' && <small>{L('ماتنفذتش', 'Not done')}</small>}
      {!!p.undone && <small>{L('اتراجع عنها', 'Undone')}</small>}
      {SAYS.has(p.op) && p.st === 'ok' && p.q && <small dir={lean(p.q)} className="ell2">{p.q}</small>}</div>
    {p.undo && !p.undone && p.st === 'ok' && <button className="btn sm ghost" disabled={busy} onClick={back}>{busy ? <Spin size={14} /> : <Undo2 size={14} className="flip2" />}{L('تراجع', 'Undo')}</button>}
  </div>
}
function End({ code, retry }: { code: string; retry?: () => void }) {
  if (code === 'ai_stopped') return <p className="ai-end mut">{L('وقّفتها هنا', 'Stopped here')}</p>
  return <div className="ai-end warn"><TriangleAlert size={16} /><span className="sp">{errText(code)}</span>{['ai_key', 'ai_credit', 'ai_spend', 'ai_model'].includes(code) && isAdmin() ? <button className="btn sm" onClick={() => import('./settings.tsx').then((m) => m.openSettings('ai'))}>{L('الإعدادات', 'Settings')}</button> : retry && <button className="btn sm" onClick={retry}><RefreshCw size={14} />{L('جرب تاني', 'Try again')}</button>}</div>
}
const words = (t: AiTurn) => t.parts.filter((p): p is Extract<AiPart, { k: 'text' }> => p.k === 'text').map((p) => p.s).join('\n\n')
const Answer = memo(function Answer({ t, chat, last, title, page }: { t: AiTurn; chat: string; last: boolean; title: string; page?: string }) {
  const [quiet, setQuiet] = useState(false)
  useEffect(() => { setQuiet(false); if (!t.live) return; const h = setTimeout(() => setQuiet(true), 900); return () => clearTimeout(h) }, [t])
  const l = segsOf(t.parts), end = l.at(-1), all = words(t).trim(), did_ = t.parts.some((p) => p.k === 'step' && p.st === 'ok' && !READS.has(p.op) && !p.undone)
  const again = (deep = false) => tryIt(call('ai.again', { chat, deep, may: how.may }).then((r) => put(null, chat, [r.turn], r.gone)))
  const src = [...new Map(t.parts.flatMap((p) => (p.k === 'text' ? p.src || [] : [])).map((s) => [s.url, s])).values()]
  const undoable = t.parts.filter((p): p is AiStep => p.k === 'step' && !!p.undo && !p.undone && p.st === 'ok')
  const backAll = async () => { let left = 0; for (const p of [...undoable].reverse()) { const r = await tryIt(call('ai.undo', { turn: t.id, id: p.id })); if (!r) return; left += r.left } toast(left ? L('رجّعت كل حاجة، ما عدا اللي حد غيّره بعدها', 'All undone, except for what somebody changed since') : L('رجّعت كل حاجة زي ما كانت', 'Everything is back as it was')) }
  return <article className="ai-a">
    {l.map((s, i) => s.k === 'text' ? <TextV key={i} s={s.p.s} src={s.p.src} live={t.live && s === end} /> : s.k === 'trail' ? <Trail key={i} l={s.l} live={!!t.live && s === end} /> : s.k === 'acts' ? <div key={i} className="ai-acts">{s.l.map((p) => <Act key={p.id} p={p} chat={chat} turn={t.id} />)}</div> : <End key={i} code={s.code} retry={last && !did_ ? () => again() : undefined} />)}
    {t.live && (!end || (quiet && end.k === 'text') || (end.k === 'acts' && !end.l.some((p) => ['prep', 'run', 'ask'].includes(p.st)))) && <Think />}
    {!t.live && !!src.length && <Srcs l={src} />}
    {!t.live && !!all && <footer className={cx('ai-foot', last && 'on')}>
      <Ib tip={L('انسخ', 'Copy')} onClick={() => copyAnswer(all)}><Copy size={16} /></Ib>
      <Ib tip={page ? L('ضيفها لآخر الصفحة', 'Add to the end of the page') : L('اعملها صفحة', 'Make it a page')} onClick={() => (page ? toEnd(page, all) : toNew(title, all))}><FilePlus2 size={16} /></Ib>
      {last && !did_ && <Ib tip={L('جرب تاني', 'Try again')} onClick={(e: any) => menu(e.currentTarget, [{ text: L('إجابة تانية', 'Another answer'), icon: <RefreshCw />, f: () => { again() } }, { text: L('بتفكير أعمق', 'With deeper thinking'), icon: <Brain />, f: () => { again(true) } }], { w: 200 })}><RefreshCw size={16} /></Ib>}
      {undoable.length > 1 && <button className="btn sm ghost" onClick={backAll}><Undo2 size={14} className="flip2" />{L(undoable.length === 2 ? 'تراجع عن التعديلين' : `تراجع عن الـ${count(undoable.length, ['', '', 'تعديلات', 'تعديل'], ['', ''])}`, undoable.length === 2 ? 'Undo both changes' : `Undo all ${undoable.length} changes`)}</button>}
    </footer>}
  </article>
})
async function toEnd(page: string, s: string) {
  const { mdBlocks } = await import('./editor/clip.ts')
  if (await tryIt(call('page.append', { id: page, blocks: await mdBlocks(apart(s)) }))) toast(L('اتضافت لآخر الصفحة', 'Added to the end of the page'))
}
async function toNew(title: string, s: string) {
  const { mdBlocks } = await import('./editor/clip.ts')
  const p = await tryIt(call('page.create', { ws: S.ws.id, title: title.slice(0, 200), blocks: await mdBlocks(apart(s)) }))
  if (!p) return
  putPage(p); did({ undo: () => call('page.trash', { ids: [p.id] }), redo: () => call('page.restore', { ids: [p.id] }) } as any)
  openPage(p.id)
}

/* ---------- a question ---------- */
const aboutOf = (t?: AiTurn) => t?.parts.find((p) => p.k === 'about')?.on.map((r) => r.id).join() || ''
const Question = memo(function Question({ t, was }: { t: AiTurn; /** What the question before was about: said again only when it changes. */ was: string }) {
  const [all, setAll] = useState(false), text = words(t), long = text.length > 900 || text.split('\n').length > 14
  const files = t.parts.filter((p) => p.k === 'file'), sel = t.parts.find((p) => p.k === 'sel'), on = aboutOf(t) === was ? undefined : t.parts.find((p) => p.k === 'about'), from = t.parts.find((p) => p.k === 'cause')
  if (from) return <div className="ai-from"><Zap size={14} /><div><span>{sayCause({ ...from.c, on: null })}{from.c.k === 'assign' && from.c.s && <> · <bdi>{from.c.s}</bdi></>}</span>{from.c.on && <RefB r={from.c.on} />}{from.c.s && from.c.k !== 'assign' && <blockquote dir={lean(from.c.s)}>{from.c.s}</blockquote>}</div><small className="dim">{ago(t.ct)}</small></div>
  return <article className="ai-q">
    {on && <div className="ai-on">{on.on.map((r) => <RefB key={r.id} r={r} />)}</div>}
    {!!files.length && <div className="ai-files">{files.map((f) => f.mime.startsWith('image/') ? <a key={f.url} href={f.url} target="_blank" rel="noopener"><img src={f.url} alt={f.name} /></a> : <a key={f.url} className="chip" href={f.url} target="_blank" rel="noopener"><Paperclip size={13} /><bdi className="ell">{fname(f.name)}</bdi></a>)}</div>}
    {sel && <blockquote dir={lean(sel.s)} className="ell2">{sel.s}</blockquote>}
    {text && <div className={cx('ai-qt', long && !all && 'is-cut')} dir={lean(text)}>{text}</div>}
    {long && <button className="lnk" onClick={() => setAll(!all)}>{all ? L('اعرض أقل', 'Show less') : L('اعرض الكل', 'Show all')}</button>}
  </article>
})

/* ---------- the box to write in ---------- */
let nf = 0
function Box({ k, id, page, ed, live, open, auto, bot }: { k: string; id: string; page?: string; ed?: Ed | null; live: boolean; open: (id: string) => void; auto?: boolean; /** The agent spoken to: what it may do and how deep it thinks are in its own settings. */ bot?: string }) {
  useT('aidraft'); useT('aihow'); useT(page ? 'page:' + page : 'none')
  const d = draftOf(k), [busy, setBusy] = useState(false), [q, setQ] = useState<{ q: string; at: number } | null>(null), [found, setFound] = useState<any[]>([]), [n, setN] = useState(0), [ear, setEar] = useState<Ear | null>(null), [now, setNow] = useState('')
  const box = useRef<HTMLFormElement>(null), hear = useRef<Ear | null>(null)
  const ta = () => box.current!.querySelector('textarea')!
  const set = (x: Partial<Draft>) => { Object.assign(draftOf(k), x); bump('aidraft') }
  useEffect(() => { if (auto && !touch) setTimeout(() => { if (box.current) { const e = ta(); e.focus(); e.setSelectionRange(e.value.length, e.value.length) } }, 30) }, [k])
  useEffect(() => () => hear.current?.stop(), [])
  useEffect(() => { if (!q) { setFound([]); return } let on = true; const h = setTimeout(() => call('search', { ws: S.ws.id, q: q.q, titles: true, plain: true, n: 7 }).then((r) => { if (on) { setFound(r.list); setN(0) } }).catch(() => {}), q.q ? 130 : 0); return () => { on = false; clearTimeout(h) } }, [q?.q])
  const look = (v: string, c: number) => { const m = /(^|[\s(])@([^@\n]{0,40})$/.exec(v.slice(0, c)); setQ(m ? { q: m[2], at: c - m[2].length - 1 } : null) }
  const attach = (p: any) => { const cur = draftOf(k); if (!cur.about.some((x) => x.id === p.id) && p.id !== page) set({ about: [...cur.about, { id: p.id, title: p.title, icon: p.icon, kind: p.kind }] }) }
  const pick = (p: any) => { const e = ta(), t = p.title || UNTITLED(), v = d.text.slice(0, q!.at) + t + ' ' + d.text.slice(e.selectionStart); attach(p); retype(e, v, q!.at + t.length + 1); set({ text: v }); setQ(null) }
  const add = async (l: File[]) => {
    for (const f of l.slice(0, 10)) {
      const x = { id: ++nf, name: f.name || 'image.png', mime: f.type, size: f.size, p: 0, pic: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined } as Draft['files'][0]
      set({ files: [...draftOf(k).files, x] })
      try { const r = await upload(f, { ws: S.ws.id, on: (p) => { x.p = p; bump('aidraft') } }); x.url = r.url; x.p = 1; bump('aidraft') } catch (e) { oops(e); set({ files: draftOf(k).files.filter((y) => y.id !== x.id) }) }
    }
  }
  const up = d.files.some((f) => !f.url), can = (!!d.text.trim() || !!d.files.length) && !busy && !up && !live
  const send = async (text = d.text) => {
    if (!text.trim() && !d.files.length) return
    hear.current?.stop()
    setBusy(true)
    const r = await tryIt(call('ai.send', { chat: id || undefined, ws: S.ws.id, text: text.trim(), files: d.files.map((f) => f.url), page: page && d.noPage !== page ? page : undefined, about: d.about.map((x) => x.id), sel: d.sel, ...(bot ? { agent: bot } : { may: how.may, deep: how.deep }) }))
    setBusy(false)
    if (!r) return
    d.files.forEach((f) => f.pic && URL.revokeObjectURL(f.pic))
    put(r.chat, r.chat.id, r.turns); clearDraft(k)
    if (!id) open(r.chat.id)
    setTimeout(() => box.current && !touch && ta().focus())
  }
  sender.f = send
  const talk = () => {
    if (ear) { ear.stop(); return }
    const e = listen({ heard: (s) => set({ text: (draftOf(k).text.trimEnd() + ' ' + s).trimStart() }), now: setNow, end: () => { hear.current = null; setEar(null); setNow('') } })
    hear.current = e; setEar(e)
  }
  const grab = () => { if (!ed || ed.dead || ed.state.selection.empty) return; import('./editor/clip.ts').then((m) => { const s = m.selected(ed); if (s) { set({ sel: m.texts(s).md.slice(0, 20_000) }) } }) }
  const p = page ? S.pages.get(page) || refOf(page) : null, on = p && d.noPage !== page
  return <form ref={box} className={cx('ai-box', live && 'is-live')} onSubmit={(e) => { e.preventDefault(); if (can) send() }} onPaste={(e) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); add(l) } }} onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault() }} onDrop={(e) => { const l = [...e.dataTransfer.files]; if (l.length) { e.preventDefault(); e.stopPropagation(); add(l) } }}>
    {(p || !!d.about.length || !!d.files.length || !!d.sel) && <div className="ai-with">
      {on && <span className="chip"><PIcon icon={p.icon} kind={p.kind} s={15} /><span className="ell"><span className="mut">{L('المفتوحة: ', 'Open: ')}</span><bdi>{p.title || UNTITLED()}</bdi></span><button type="button" className="x" aria-label={L('من غيرها', 'Leave out')} onClick={() => set({ noPage: page })}><X size={13} /></button></span>}
      {p && !on && <button type="button" className="chip is-off" onClick={() => set({ noPage: '' })}><Plus size={13} />{L('الصفحة المفتوحة', 'Open page')}</button>}
      {d.sel && <span className="chip"><TextQuote size={14} /><bdi className="ell">{d.sel.slice(0, 60)}</bdi><button type="button" className="x" aria-label={L('شيل', 'Remove')} onClick={() => { set({ sel: '' }) }}><X size={13} /></button></span>}
      {d.about.map((r) => <span key={r.id} className="chip"><PIcon icon={r.icon} kind={r.kind} s={15} /><bdi className="ell">{r.title || UNTITLED()}</bdi><button type="button" className="x" aria-label={L('شيل', 'Remove')} onClick={() => set({ about: d.about.filter((x) => x.id !== r.id) })}><X size={13} /></button></span>)}
      {d.files.map((f) => f.pic ? <span key={f.id} className={cx('ai-pic', !f.url && 'is-wait')} title={f.name}><img src={f.pic} alt={f.name} />{!f.url && <Spin size={16} />}<button type="button" aria-label={L('شيل', 'Remove')} onClick={() => set({ files: d.files.filter((x) => x.id !== f.id) })}><X size={12} /></button></span>
        : <span key={f.id} className="chip">{f.url ? <Paperclip size={13} /> : <Spin size={13} />}<bdi className="ell">{fname(f.name)}</bdi><small className="dim">{size(f.size)}</small><button type="button" className="x" aria-label={L('شيل', 'Remove')} onClick={() => set({ files: d.files.filter((x) => x.id !== f.id) })}><X size={13} /></button></span>)}
    </div>}
    <Grow value={d.text} dir={lean(d.text) || (d.text ? 'auto' : undefined)} rows={1} placeholder={live ? L('استنى الرد، أو اكتب السؤال الجاي', 'Wait for the answer, or write the next question') : bot ? L(`اكتب لـ${nameOf(bot)}، و@ لاختيار صفحة`, `Write to ${nameOf(bot)}, @ for a page`) : L('اسأل أو اطلب أي حاجة، و@ لاختيار صفحة', 'Ask or request anything, @ for a page')} onFocus={grab} onChange={(e: any) => { set({ text: e.target.value }); look(e.target.value, e.target.selectionStart) }} onBlur={() => setTimeout(() => setQ(null), 160)} onKeyDown={(e: any) => {
      if (q && found.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setN((n + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); return } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(found[n]); return } if (e.key === 'Escape') { e.stopPropagation(); setQ(null); return } }
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touch) { e.preventDefault(); if (can) send() }
    }} />
    {now && <p className="ai-now" dir={lean(now)}>{now}</p>}
    <div className="ai-bar">
      <Ib tip={L('ملف أو صفحة', 'File or page')} onClick={(e: any) => { const el = e.currentTarget; menu(el, [{ text: L('ارفع ملف أو صورة', 'Upload a file or picture'), desc: L('صور، PDF، Word، Excel، نص', 'Pictures, PDF, Word, Excel, text'), icon: <Paperclip />, f: async () => add(await pickFiles('', true)) }, { text: L('ضيف صفحة أو جدول', 'Add a page or database'), icon: <FileText />, f: () => setTimeout(() => pop(el, (close) => <PagePick close={close} pick={attach} skip={(x) => x.id === page} />, { w: 320 })) }], { w: 260 }) }}><Plus size={18} /></Ib>
      {!bot && <><button type="button" className={cx('ai-tg', how.may && 'on')} data-tip={how.may ? L('يقدر يعمل صفحات ويعدّل فيها بصلاحياتك. كل تعديل ليه زرار تراجع.', 'It can make and change pages with your rights. Every change has an undo button.') : L('يقرا ويجاوب بس، من غير ما يغيّر حاجة.', 'It reads and answers, and changes nothing.')} aria-pressed={how.may} onClick={() => { how.may = !how.may }}>{how.may ? <PencilLine size={14} /> : <Eye size={14} />}<span>{how.may ? L('يقدر يعدّل', 'Can edit') : L('قراءة بس', 'Read only')}</span></button>
      <button type="button" className={cx('ai-tg', how.deep && 'on')} data-tip={L('بياخد وقت أطول وبيكلف أكتر، ومناسب للأسئلة الصعبة.', 'Slower and costs more. For hard questions.')} aria-pressed={how.deep} aria-label={L('تفكير أعمق', 'Think deeper')} onClick={() => { how.deep = !how.deep }}><Brain size={14} /><span className="hide-n">{L('تفكير أعمق', 'Think deeper')}</span></button></>}
      <span className="sp" />
      {canHear && <Ib tip={ear ? L('وقّف التسجيل', 'Stop listening') : L('اتكلم بدل ما تكتب', 'Speak instead of typing')} on={!!ear} onClick={talk}>{ear ? <MicOff size={17} /> : <Mic size={17} />}</Ib>}
      {live ? <button type="button" className="ai-go stop" aria-label={L('وقّف', 'Stop')} data-tip={L('وقّف', 'Stop')} onClick={() => tryIt(call('ai.stop', { chat: id }))}><i /></button> : <button className="ai-go" disabled={!can} aria-label={L('ابعت', 'Send')}>{busy ? <Spin size={16} /> : <ArrowUp size={18} />}</button>}
    </div>
    {q && !!found.length && <div className="ai-l" onMouseDown={(e) => e.preventDefault()}>{found.map((x, i) => <div key={x.id} className={cx('mi', i === n && 'at')} onPointerMove={() => i !== n && setN(i)} onClick={() => pick(x)}><span className="mic"><PIcon icon={x.icon} kind={x.kind} /></span><span className="mtx"><span dir="auto">{x.title || UNTITLED()}</span></span></div>)}</div>}
  </form>
}
const sender: { f: null | ((text: string) => void) } = { f: null }

/* ---------- a conversation ---------- */
type Idea = [icon: ReactNode, ar: string, en: string]
const ideas = (page?: string): Idea[] => {
  const p = page ? S.pages.get(page) : null
  if (p?.kind === 'db') return [[<Table2 />, 'لخص حالة الجدول ده', 'Summarise where this database stands'], [<TriangleAlert />, 'إيه المتأخر، ومين مسؤول عنه؟', 'What is late, and who has it?'], [<Plus />, 'اقترح أعمدة ناقصة تفيدنا', 'Suggest columns that would help us'], [<ListChecks />, 'رتب لي أهم 5 حاجات أبدأ بيها', 'Pick the 5 things to start with']]
  if (p) return [[<TextQuote />, 'لخص الصفحة دي', 'Summarise this page'], [<ListChecks />, 'طلّع المهام اللي في الصفحة', 'Pull the action items out of this page'], [<PencilLine />, 'راجع الكتابة واقترح تحسينات', 'Review the writing and suggest improvements'], [<Search />, 'هات صفحات عندنا ليها علاقة بدي', 'Find our pages that relate to this one']]
  return [[<Search />, 'إيه أهم اللي اتكتب في صفحاتنا الأسبوع ده؟', 'What mattered in our pages this week?'], [<ListChecks />, 'اعمل لي خطة مشروع جديد', 'Make a plan for a new project'], [<Table2 />, 'اعمل جدول متابعة عملاء', 'Make a client tracking database'], [<FileText />, 'ساعدني أكتب محضر اجتماع', 'Help me write up a meeting']]
}
function Hello({ page, side, send, bot }: { page?: string; side?: boolean; send: (t: string) => void; bot?: string }) {
  useT('team')
  const name = (S.me?.name || '').split(' ')[0]
  if (bot) return <div className="ai-hi"><Face id={bot} s={54} tip={false} /><h1><bdi>{nameOf(bot)}</bdi></h1><p dir="auto">{S.bots.get(bot)?.about || L('اطلب منه أي حاجة من شغلانته، أو اسأله عمل إيه.', 'Ask it for anything that is part of its job, or what it has done.')}</p></div>
  return <div className={cx('ai-hi', side && 'is-side')}>
    <span className="ai-mark"><Sparkles size={side ? 20 : 24} /></span>
    <h1>{side ? L('أساعدك في إيه هنا؟', 'What can I do here?') : L(`أهلا يا ${name}، أساعدك في إيه؟`, `Hello ${name}, what can I do for you?`)}</h1>
    {!side && <p>{L('بدوّر في صفحاتكم وجداولكم، وبكتب وبعدّل بصلاحياتك إنت.', 'I look through your pages and databases, and write and edit with your own access.')}</p>}
    <div className="ai-ideas">{ideas(page).map(([i, ar, en]) => <button key={en} onClick={() => send(L(ar, en))}>{i}<span>{L(ar, en)}</span></button>)}</div>
  </div>
}
function Chat({ id, page, ed, open, side, agent }: { id: string; page?: string; ed?: Ed | null; open: (id: string) => void; side?: boolean; agent?: string }) {
  const t = useTalk(id, () => open('')), bot = t?.chat.agent || (id ? undefined : agent), sc = useRef<HTMLDivElement>(null), pin = useRef(true), [low, setLow] = useState(true)
  const live = !!t?.chat.live, k = (side ? 's:' : '') + (id || (bot ? 'new:' + bot : 'new')), last = t?.turns.at(-1)
  const down = (smooth = false) => { const e = sc.current; if (e) e.scrollTo({ top: e.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }) }
  useLayoutEffect(() => { pin.current = true; down() }, [id, !!t?.ready])
  useLayoutEffect(() => { if (last?.role === 'assistant' && last.live && !last.parts.length) pin.current = true; if (pin.current) down() }, [last, t?.turns.length])
  const see = () => { const e = sc.current!; pin.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60; setLow(pin.current) }
  const hello = !id
  return <div className={cx('ai-chat', side && 'is-side', hello && 'is-hello')}>
    {hello && side && <div className="ai-sc"><Hello side page={page} send={(s) => sender.f?.(s)} /></div>}
    {hello && !side && <div className="ai-mid"><Hello page={page} bot={bot} send={(s) => sender.f?.(s)} /></div>}
    {!hello && <div className="ai-sc" ref={sc} onScroll={see}><div className="ai-col">
      {!t?.ready && !t?.turns.length && <Loading />}
      {t?.turns.map((x, i) => x.role === 'user' ? <Question key={x.id} t={x} was={aboutOf(t.turns.slice(0, i).findLast((y) => y.role === 'user'))} /> : <Safe key={x.id} small><Answer t={x} chat={id} last={i === t.turns.length - 1} title={t.chat.title} page={page && S.pages.get(page)?.kind === 'page' && ed?.o.edit ? page : undefined} /></Safe>)}
    </div></div>}
    <div className="ai-under">
      {!hello && !low && <button className="ai-down" aria-label={L('انزل لآخر الكلام', 'Go to the end')} onClick={() => { pin.current = true; down(true) }}><ArrowDown size={17} /></button>}
      {(t?.chat.size || 0) > 400_000 && !live && <p className="ai-long">{L('المحادثة بقت طويلة. لو الموضوع اتغير، ', 'This conversation has become long. If the subject has changed, ')}<button className="lnk" onClick={() => (bot && !side ? go('/ai?agent=' + encodeURIComponent(bot)) : open(''))}>{L('ابدأ واحدة جديدة', 'start a new one')}</button>{L(' وهترد أسرع.', '. It will answer faster.')}</p>}
      <Box k={k} id={id} page={page} ed={ed} live={live} open={open} auto={!side || !!id} bot={bot} />
      {!side && <small className="ai-fine">{L('المساعد بيشتغل بـClaude وممكن يغلط. راجع المهم قبل ما تعتمد عليه.', 'The assistant runs on Claude and can make mistakes. Check what matters.')}</small>}
    </div>
  </div>
}

/* ---------- earlier conversations ---------- */
export const chatItems = (c: AiChat, gone: () => void): Item[] => [
  { text: L('غيّر الاسم', 'Rename'), icon: <PencilLine />, f: async () => { const v = await askText({ title: L('اسم المحادثة', 'Name of the conversation'), value: c.title }); if (v?.trim()) tryIt(call('ai.rename', { id: c.id, title: v })) } },
  { text: L('امسح', 'Delete'), icon: <Trash2 />, danger: true, f: async () => { if (await ask({ title: L('تمسح المحادثة دي؟', 'Delete this conversation?'), text: L('الصفحات اللي المساعد عملها هتفضل زي ما هي.', 'Pages the assistant made stay as they are.'), yes: L('امسح', 'Delete'), danger: true })) if (await tryIt(call('ai.drop', { id: c.id }))) gone() } },
]
function Past({ at, pick, auto }: { at: string; pick: (id: string) => void; auto?: boolean }) {
  useT('ais'); useT('team')
  const [q, setQ] = useState('')
  useEffect(() => { const h = setTimeout(() => loadList(q).catch(oops), q ? 180 : 0); return () => clearTimeout(h) }, [q])
  useEffect(() => () => { loadList('').catch(() => {}) }, [])
  const today = new Date(), days = (t: number) => Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate()).getTime()) / 864e5)
  const head = (t: number) => { const d = days(t); return d <= 0 ? L('النهارده', 'Today') : d === 1 ? L('إمبارح', 'Yesterday') : d < 7 ? L('الأسبوع ده', 'This week') : d < 31 ? L('الشهر ده', 'This month') : L('أقدم', 'Older') }
  let was = ''
  return <>
    <label className="msearch"><Search size={15} /><input autoFocus={auto} value={q} placeholder={L('ابحث في المحادثات', 'Search conversations')} onChange={(e) => setQ(e.target.value)} /></label>
    <div className="ai-past">{!list.v ? <Loading /> : !list.v.length ? <p className="mempty">{q ? L('مفيش محادثة فيها الكلام ده', 'No conversation has these words') : L('محادثاتك هتظهر هنا', 'Your conversations appear here')}</p> : list.v.map((c) => { const h = head(c.et), first = h !== was; was = h; return <div key={c.id}>{first && <h6>{h}</h6>}
      <div className={cx('leaf', c.id === at && 'on')} onClick={() => pick(c.id)} title={ago(c.et)}>{c.ask ? <span className="ai-dot is-ask" /> : c.live ? <Spin size={13} /> : null}{c.agent && <Face id={c.agent} s={18} />}<span className="ell sp"><bdi>{c.title}</bdi></span><span className="leaf-b" onClick={(e) => e.stopPropagation()}><Ib className="s" tip={L('خيارات', 'More')} onClick={(e: any) => menu(e.currentTarget, chatItems(c, () => { if (c.id === at) pick('') }), { w: 180 })}><MoreHorizontal size={15} /></Ib></span></div></div> })}</div>
  </>
}

/* ---------- the page ---------- */
/** The two sides of the assistant: conversations, and agents that work by themselves. */
export const AiSeg = ({ at }: { at: 'ai' | 'agents' }) => <Seg value={at} set={(k) => go(k === 'ai' ? '/ai' : agentPath())} list={[['ai', L('محادثات', 'Conversations')], ['agents', L('مساعدين', 'Agents')]]} />
export function AiPage() {
  useT('me'); useT('team'); useRoute()
  const id = queryOf('c'), q = queryOf('q'), agent = queryOf('agent') || undefined, [ref, w] = useSize<HTMLDivElement>(), wide = w > 860
  const [hist, setHist] = useState(true)
  const open = (c: string) => setQuery({ c: c || null, q: null, agent: null }, !id && !!c)
  useEffect(() => { if (!q || !aiOn()) return; draftOf('new').text = q; setQuery({ q: null }, true); setTimeout(() => sender.f?.(q)) }, [q])
  const t = useTalk(id), bot = t?.chat.agent || (id ? undefined : agent)
  if (!aiOn()) return <><div className="topbar thin" /><div className="scroller"><NoKey /></div></>
  return <div className="ai-page" ref={ref}>
    {wide && hist && <aside className="ai-hist"><div className="row"><AiSeg at="ai" /><span className="sp" /><Ib tip={L('اخفي القايمة', 'Hide the list')} onClick={() => setHist(false)}><PanelRight size={17} className="flip" /></Ib></div><button className="btn line wide" onClick={() => open('')}><SquarePen size={15} />{L('محادثة جديدة', 'New conversation')}</button><Past at={id} pick={open} /></aside>}
    <section className="ai-main">
      <div className="topbar">
        {(!wide || !hist) && <Ib tip={L('المحادثات القديمة', 'Earlier conversations')} onClick={(e: any) => (wide ? setHist(true) : pop(e.currentTarget, (close) => <div className="ai-pop"><Past at={id} auto={!touch} pick={(c) => { close(); open(c) }} /></div>, { w: 320 }))}><History size={18} /></Ib>}
        {(!wide || !hist) && !id && !bot && <AiSeg at="ai" />}
        {bot && <button className="ai-bot" data-tip={L('افتح صفحته', 'Open its page')} onClick={() => go(agentPath(bot))}><Face id={bot} s={22} tip={false} /><bdi className="ell">{nameOf(bot)}</bdi></button>}
        {t && <button className="ai-tt" onClick={(e) => menu(e.currentTarget, chatItems(t.chat, () => open('')), { w: 180 })}><bdi className="ell">{t.chat.title}</bdi><ChevronDown size={14} /></button>}
        <span className="sp" />{(!wide || !hist || !!bot) && !!id && <button className="btn sm" onClick={() => (bot ? go('/ai?agent=' + encodeURIComponent(bot)) : open(''))}><SquarePen size={15} />{bot ? L('محادثة جديدة معاه', 'New with this agent') : L('محادثة جديدة', 'New')}</button>}
      </div>
      <Chat id={id} open={open} agent={agent} />
    </section>
  </div>
}
/** What an administrator sees before there is a key, and what everybody else sees. */
export function NoKey() {
  const admin = isAdmin(), out = isGuest()
  return <div className="empty gate-p"><span className="gate-i"><Sparkles size={26} /></span><h3>{out ? L('المساعد لأعضاء الفريق بس', 'The assistant is for members of the team') : L('المساعد لسه مش متوصل', 'The assistant is not connected yet')}</h3>
    <p>{out ? L('إنت هنا ضيف، والصفحات اللي متشاركة معاك مفتوحة لك عادي.', 'You are a guest here. The pages shared with you are open as usual.') : admin ? L('المساعد بيشتغل بـClaude، ومحتاج مفتاح API من حساب الشركة عند Anthropic. الاستخدام بيتحاسب على الحساب ده، وتقدر تحط حد شهري.', "The assistant runs on Claude and needs an API key from your company's Anthropic account. Use is billed there, and you can set a monthly limit.") : L('اطلب من مدير مساحة العمل يوصّله من الإعدادات.', 'Ask a workspace admin to connect it in settings.')}</p>
    {admin && <button className="btn main" onClick={() => import('./settings.tsx').then((m) => m.openSettings('ai'))}><Key size={16} />{L('حط المفتاح', 'Add the key')}</button>}</div>
}

/* ---------- beside a page ---------- */
export function AiSide({ page, ed, close }: { page: string; ed: Ed | null; close: () => void }) {
  useT('aiside')
  const id = beside.id, t = useTalk(id), open = (c: string) => { beside.id = c }
  return <aside className="panel ai-side">
    <header className="row"><button className="ai-tt sp" disabled={!t} onClick={(e) => t && menu(e.currentTarget, chatItems(t.chat, () => open('')), { w: 180 })}><Sparkles size={16} className="ai-c" /><bdi className="ell">{t?.chat.title || L('المساعد', 'Assistant')}</bdi></button>
      {!!id && <Ib tip={L('محادثة جديدة', 'New conversation')} onClick={() => open('')}><SquarePen size={16} /></Ib>}
      <Ib tip={L('المحادثات القديمة', 'Earlier conversations')} onClick={(e: any) => pop(e.currentTarget, (shut) => <div className="ai-pop"><Past at={id} auto={!touch} pick={(c) => { shut(); open(c) }} /></div>, { w: 320 })}><History size={16} /></Ib>
      <Ib tip={L('افتحها صفحة كاملة', 'Open as full page')} onClick={() => go(id ? '/ai?c=' + id : '/ai')}><Maximize2 size={15} /></Ib>
      <Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={17} /></Ib></header>
    <Chat id={id} page={page} ed={ed} open={open} side />
  </aside>
}
