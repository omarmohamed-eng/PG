// Meeting notes: it listens while people talk, or reads a transcript that is there already, and writes the minutes into the page.
import './css/ai.css'
import './css/meet.css'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, FileUp, Mic, Minus, Pause, Play, RefreshCw, Sparkles, Square, TriangleAlert, X } from 'lucide-react'
import type { J } from '../../shared/schema.ts'
import { bid, T } from '../../shared/schema.ts'
import { addSaid, clockOf, readTranscript, saidText, type Said } from '../../shared/transcript.ts'
import { fmtDate } from '../../shared/dates.ts'
import { ApiError, call, pickFiles } from './api.ts'
import { bump, env, local, oops, setLocal, toast, UNTITLED, useT } from './store.ts'
import { errText, L, lang, rtl } from './i18n.ts'
import { ask, cx, Grow, Ib, Spin } from './ui.tsx'
import { go, pagePath, parse } from './route.ts'
import { writers } from './aistore.ts'
import { TextV } from './aitext.tsx'
import { canHear, listen, VOICES } from './voice.ts'
import { editors } from './editor/ed.ts'
import { find, fresh, fromJ, isText, lineOf } from './editor/pm.ts'
import { richBlocks } from './editor/clip.ts'
import { keepMeet, meet, meetMs, type Meet } from './meetstore.ts'

let run = '', awake: any = null
const change = (o: Partial<Meet>) => { if (meet.v) { Object.assign(meet.v, o); bump('meet'); keepMeet() } }
const voiceNow = () => local<string>('voice', lang === 'en' ? 'en-US' : 'ar-EG')
/** The screen stays on while a phone listens. */
const stayOn = async (on: boolean) => { try { if (on) awake = await (navigator as any).wakeLock?.request('screen'); else { await awake?.release(); awake = null } } catch { /* not allowed here */ } }

function begin() {
  const v = meet.v
  if (!v) return
  meet.ear?.stop()
  meet.since = Date.now(); meet.err = ''
  meet.ear = listen({
    voice: voiceNow(),
    heard: (s) => { if (!meet.v) return; addSaid(meet.v.said, { at: Math.max(0, Math.round(meetMs() / 1000) - Math.round(s.length / 14)), s }, 260); meet.now = ''; bump('meet'); keepMeet() },
    now: (s) => { if (meet.now !== s) { meet.now = s; bump('meet') } },
    end: (why) => { meet.ear = null; if (why && meet.v?.st === 'on') pause() },
  })
  if (!v.said.length && !v.ms) v.day = Date.now()
  change({ st: 'on' }); stayOn(true)
}
function pause() { const v = meet.v; if (v?.st !== 'on') return; const ms = meetMs(); v.st = 'hold'; v.ms = ms; meet.ear?.stop(); meet.ear = null; meet.now = ''; change({}); keepMeet(true); stayOn(false) }
async function write() {
  const v = meet.v
  if (!v) return
  // The last words are still on their way for a moment after the microphone closes.
  if (v.st === 'on') { pause(); await new Promise((r) => setTimeout(r, 900)) }
  if (!v.said.length && !v.notes.trim()) { toast(L('لسه ماتقالش حاجة تتلخص', 'Nothing has been said yet')); return }
  const id = Math.random().toString(36).slice(2)
  let s = ''
  run = id; meet.err = ''
  writers.set(id, (at, add) => { if (run !== id || !meet.v) return; s = s.slice(0, at) + add; meet.v.text = s; bump('meet') })
  change({ st: 'write', text: '', open: true })
  try {
    const r = await call('ai.minutes', { page: v.page, id, said: saidText(v.said), notes: v.notes, at: v.day })
    if (run !== id) return
    change({ st: 'done', text: r.text })
    if (!r.text) { meet.err = 'ai_failed'; change({ st: 'hold' }) }
  } catch (e) {
    if (run !== id) return
    const code = e instanceof ApiError ? e.code : 'ai_failed'
    if (code !== 'ai_stopped') meet.err = code
    change(s.trim() ? { st: 'done', text: s } : { st: 'hold', text: '' })
  } finally { writers.delete(id); if (run === id) run = '' }
}
const halt = () => { if (run) call('ai.halt', { id: run }).catch(() => {}) }
const line = (s: J[]): J => ({ type: 'blk', attrs: { t: 'p', id: bid() }, content: [{ type: 'line', content: s }] })
/** The talk as paragraphs, each with its time and who said it. */
const talk = (l: Said[]): J[] => l.map((x) => line([...(x.at >= 0 ? [T(clockOf(x.at) + '  ', ['fg', { c: 'gray' }])] : []), ...(x.who ? [T(x.who + ': ', 'b')] : []), T(x.s)]))

/** Puts the minutes in the page they were started from, whichever page is showing now. */
async function put() {
  const v = meet.v
  if (!v) return
  const min = await richBlocks(v.text), notes = v.notes.trim() ? await richBlocks(v.notes) : []
  const tab = (label: string, content: J[]): J => ({ type: 'tab', attrs: { label }, content })
  const day = new Date(v.day), two = (n: number) => String(n).padStart(2, '0'), stamp = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}T${two(day.getHours())}:${two(day.getMinutes())}`
  const more = [...(notes.length ? [tab(L('ملاحظاتي', 'My notes'), notes)] : []), ...(v.said.length ? [tab(L('الكلام كله', 'Transcript'), talk(v.said))] : [])]
  const body: J[] = more.length ? [{ type: 'tabs', attrs: { id: bid() }, content: [tab(L('الملخص', 'Summary'), min), ...more] }] : min
  const ed = [...editors].find((e) => e.id === v.page && e.o.edit && !e.o.offer && !e.o.nested && !e.dead)
  const head = ed?.isBlank() ? [] : await richBlocks(`## ${L('اجتماع', 'Meeting')} <mention date="${stamp}">`), all = [...head, ...body]
  try {
    if (ed) {
      const at = v.after ? find(ed.state.doc, v.after) : null, blank = !!at && isText(at.node) && at.node.attrs.t === 'p' && !lineOf(at.node).content.size
      const ns = fromJ(all).map(fresh)
      ed.insert(ns, { ...(at ? (blank ? { before: v.after } : { after: v.after }) : { after: ed.state.doc.lastChild?.attrs.id }), focus: false })
      setTimeout(() => ed.el(ns[0].attrs.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
      toast(L('الملخص اتحط في الصفحة', 'The minutes are in the page'))
    } else {
      await call('page.append', { id: v.page, blocks: all })
      toast(L(`الملخص اتحط في "${v.title || UNTITLED()}"`, `The minutes are in "${v.title || UNTITLED()}"`), { act: { label: L('افتحها', 'Open'), f: () => go(pagePath(v.page)) }, ms: 9000 })
    }
    close()
  } catch (e) { oops(e) }
}
function close() { meet.ear?.stop(); meet.ear = null; if (run) halt(); run = ''; meet.v = null; meet.now = ''; meet.err = ''; setLocal('meet', null); stayOn(false); bump('meet') }
async function leave() {
  const v = meet.v
  if (!v) return
  if ((v.said.length || v.notes.trim() || v.text) && !(await ask({ title: L('نمسح الاجتماع ده؟', 'Throw this meeting away?'), text: L('الكلام والملاحظات والملخص هيتمسحوا.', 'What was said, the notes and the minutes will be gone.'), yes: L('امسحه', 'Throw away'), danger: true }))) return
  close()
}
async function fromFile() {
  const f = (await pickFiles('.vtt,.srt,.txt,.md,text/plain,text/vtt'))[0]
  if (!f || !meet.v) return
  if (f.size > 5e6) { toast(L('الملف كبير. لازم يكون ملف كلام مكتوب، مش صوت.', 'That file is too large. It has to be a written transcript, not a recording.'), { bad: true }); return }
  take(await f.text())
}
function take(src: string) {
  const l = readTranscript(src)
  if (!l.length) { toast(L('مالقيناش كلام في الملف ده', 'No words were found in that file'), { bad: true }); return }
  const end = l[l.length - 1].at
  change({ said: [...(meet.v?.said || []), ...l], st: 'hold', ...(end > 0 && !meet.v?.ms ? { ms: end * 1000 } : {}) })
}

/** The tags for people and days, as words, while the minutes are still in this panel. */
const seen = (s: string) => s
  .replace(/<mention user="([^"]*)"[^>]*>(?:([^<]*)<\/mention>)?/g, (_m, id, name) => `**${name || id}**`)
  .replace(/<mention date="(\d{4}-\d{2}-\d{2})[^>]*>(?:[^<]*<\/mention>)?/g, (_m, d) => fmtDate({ s: d }, env().now, lang))
export function MeetDock() {
  useT('meet')
  const v = meet.v, on = v?.st === 'on'
  useEffect(() => { if (!on) return; const w = (e: BeforeUnloadEvent) => { e.preventDefault() }; addEventListener('beforeunload', w); return () => removeEventListener('beforeunload', w) }, [on])
  if (!v) return null
  return v.open ? <Panel v={v} /> : <Pill v={v} />
}
function Clock() {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  return <span className="num ltr">{clockOf(meetMs() / 1000)}</span>
}
const last = (v: Meet) => meet.now || v.said[v.said.length - 1]?.s || ''
function Pill({ v }: { v: Meet }) {
  const st = v.st
  return <div className={cx('meet-p', 'is-' + st)} dir={rtl() ? 'rtl' : 'ltr'}>
    <button className="meet-o" onClick={() => change({ open: true })}>{st === 'on' ? <i className="meet-dot" /> : st === 'write' ? <Spin size={16} /> : st === 'done' ? <Check size={17} /> : <Mic size={16} />}
      <span className="meet-w">{st === 'on' ? <><Clock /><bdi className="ell dim">{last(v).slice(-70)}</bdi></> : st === 'write' ? L('بكتب ملخص الاجتماع', 'Writing the minutes') : st === 'done' ? L('ملخص الاجتماع جاهز', 'The minutes are ready') : L('اجتماع لسه ماتلخصش', 'A meeting without minutes')}</span></button>
    {st === 'on' && <Ib className="s" tip={L('استنى شوية', 'Pause')} onClick={pause}><Pause size={16} /></Ib>}
    {st === 'hold' && !!v.said.length && canHear && <Ib className="s" tip={L('كمّل', 'Go on')} onClick={begin}><Play size={16} /></Ib>}
  </div>
}
function Panel({ v }: { v: Meet }) {
  const box = useRef<HTMLDivElement>(null), end = useRef(true), [paste, setPaste] = useState<string | null>(null)
  const { st } = v, has = v.said.length > 0
  // The words that were just said stay in sight, unless the person scrolled up to read.
  useEffect(() => { const e = box.current; if (e && end.current) e.scrollTop = e.scrollHeight })
  const here = (parse() as any).id === v.page
  const talkV = (has || st === 'on') && <div className="meet-t" ref={box} onScroll={(e) => { const t = e.currentTarget; end.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40 }}>
    {v.said.map((x, i) => <p key={i} dir="auto">{x.at >= 0 && <small><span className="num ltr">{clockOf(x.at)}</span></small>}{x.who && <b>{x.who}: </b>}{x.s}</p>)}
    {meet.now && <p dir="auto" className="meet-n">{meet.now}</p>}
    {st === 'on' && !has && !meet.now && <div className="meet-e"><span className="meet-wave"><i /><i /><i /><i /></span>{L('سامعكم. الكلام هيظهر هنا وانتوا بتتكلموا.', 'Listening. The words show here as you talk.')}</div>}</div>
  return <section className={cx('meet', 'is-' + st)} dir={rtl() ? 'rtl' : 'ltr'} aria-label={L('ملخص اجتماع', 'Meeting notes')} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); change({ open: false }); if (st === 'new' && !v.notes.trim()) close() } }}>
    <header><span className="im-t s c-orange"><Mic size={17} /></span><div className="sp"><b>{L('ملخص اجتماع', 'Meeting notes')}</b><small className="ell">{here ? L('هيتحط في الصفحة دي', 'Goes into this page') : <>{L('هيتحط في ', 'Goes into ')}<button className="lnk" onClick={() => go(pagePath(v.page))}><bdi>{v.title || UNTITLED()}</bdi></button></>}</small></div>
      {(st !== 'new' || !!v.notes) && <Ib className="s" tip={L('صغّره', 'Make small')} onClick={() => change({ open: false })}><Minus size={17} /></Ib>}<Ib className="s" tip={L('إغلاق', 'Close')} onClick={leave}><X size={17} /></Ib></header>
    <div className="meet-b">
      {st === 'new' && paste === null && <div className="meet-s">
        {canHear ? <><label className="fld"><span>{L('هتتكلموا بأنهي لغة؟', 'Which language will you speak?')}</span><span className="meet-v"><select className="sel" defaultValue={voiceNow()} onChange={(e) => setLocal('voice', e.target.value)}>{VOICES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></span></label>
          <button className="btn main lg wide" onClick={begin}><Mic size={18} />{L('ابدأ', 'Start')}</button></> : <p className="note-b"><TriangleAlert size={17} />{L('المتصفح ده مابيحوّلش الكلام لكتابة. افتح البرنامج من Chrome أو Edge أو Safari، أو حط تفريغ جاهز.', 'This browser cannot turn speech into text. Use Chrome, Edge or Safari, or add a transcript.')}</p>}
        <div className="meet-or"><span>{L('أو عندك الكلام مكتوب من Zoom أو Teams', 'Or use a transcript from Zoom or Teams')}</span></div>
        <div className="row"><button className="btn sp" onClick={fromFile}><FileUp size={16} />{L('ارفع الملف', 'Upload the file')}</button><button className="btn sp" onClick={() => setPaste('')}>{L('الصق الكلام', 'Paste the text')}</button></div>
        {canHear && <p className="meet-f">{L('الصوت مابيتسجلش عندنا. خدمة المتصفح (زي Google في Chrome) هي اللي بتسمعه وتكتبه، فقول للحاضرين قبل ما تبدأ.', 'No sound is kept here. The browser’s own service (Google’s, in Chrome) does the listening, so tell everyone before you start.')}</p>}</div>}
      {st === 'new' && paste !== null && <div className="meet-s"><textarea className="inp" dir="auto" autoFocus rows={9} value={paste} placeholder={L('الصق كلام الاجتماع هنا', 'Paste what was said here')} onChange={(e) => setPaste(e.target.value)} /><div className="row"><button className="btn main sp" disabled={!paste.trim()} onClick={() => { take(paste); setPaste(null) }}>{L('تمام', 'Use it')}</button><button className="btn" onClick={() => setPaste(null)}>{L('رجوع', 'Back')}</button></div></div>}
      {(st === 'on' || st === 'hold') && <>{talkV}<div className="meet-m"><Grow className="inp" value={v.notes} maxLength={60000} placeholder={L('ملاحظاتك. المساعد بيصدّقها أكتر من اللي سمعه.', 'Your notes. The assistant trusts them over what it heard.')} aria-label={L('ملاحظاتك', 'Your notes')} onChange={(e: any) => change({ notes: e.target.value })} onKeyDown={(e: any) => e.key !== 'Escape' && e.stopPropagation()} /></div></>}
      {(st === 'write' || st === 'done') && <div className="meet-r">{v.text ? <TextV s={seen(v.text)} live={st === 'write'} /> : <div className="ai-think"><Sparkles size={15} /><span className="ai-shine">{L('بقرا الكلام وبكتب الملخص', 'Reading and writing the minutes')}</span></div>}</div>}
    </div>
    {meet.err && <p className="meet-x"><TriangleAlert size={15} />{errText(meet.err)}</p>}
    {st !== 'new' && <footer>
      {st === 'on' && <><span className="meet-c"><i className="meet-dot" /><Clock /></span><button className="btn" onClick={pause}><Pause size={16} />{L('استنى', 'Pause')}</button><button className="btn main sp" onClick={write}><Sparkles size={16} />{L('خلّص ولخّص', 'Finish and write')}</button></>}
      {st === 'hold' && <>{v.ms > 0 && <span className="meet-c"><span className="num ltr">{clockOf(v.ms / 1000)}</span></span>}{canHear && <button className="btn" onClick={begin}><Mic size={16} />{has ? L('كمّل', 'Go on') : L('ابدأ', 'Start')}</button>}<button className="btn main sp" onClick={write}><Sparkles size={16} />{L('لخّص الاجتماع', 'Write the minutes')}</button></>}
      {st === 'write' && <button className="btn wide" onClick={halt}><Square size={13} fill="currentColor" />{L('وقّف', 'Stop')}</button>}
      {st === 'done' && <><button className="btn main sp" onClick={put}><Check size={16} />{L('حطه في الصفحة', 'Put it in the page')}</button><Ib tip={L('اكتبه من جديد', 'Write it again')} onClick={write}><RefreshCw size={16} /></Ib><Ib tip={L('ارجع للكلام والملاحظات', 'Back to the talk and notes')} onClick={() => change({ st: 'hold' })}><ChevronDown size={18} /></Ib></>}
    </footer>}
  </section>
}
