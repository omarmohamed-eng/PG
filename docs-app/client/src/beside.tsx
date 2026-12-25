// What stands beside the text of a page: marks where something is said or suggested, and the panel that lists all of it.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Check, CheckCheck, MessageSquare, MessageSquareText, PencilLine, X } from 'lucide-react'
import { tag, type Item } from '../../shared/suggest.ts'
import { call } from './api.ts'
import { ago, L, when } from './i18n.ts'
import { nameOf, oops, S, useT } from './store.ts'
import { cx, Face, Seg, Spin } from './ui.tsx'
import { Composer, known, litT, loadThreads, openThread, put, ThreadBox, threadsOf, type Thread } from './comments.tsx'
import { decideAll, litS, mayAnswer, openSugs, SugCard, waitingOn, Words } from './suggested.tsx'
import { outline } from './editor/pm.ts'
import type { Ed } from './editor/ed.ts'
import { jump, useEd } from './editor/blocks.tsx'

interface Mark { k: 'cm' | 'sg'; id: string; top: number; n: number }
/** Lights the words with open threads, and shows a small mark beside blocks where something is said or suggested. */
export function Marks({ ed, off }: { ed: Ed; off?: boolean }) {
  useT('threads:' + ed.id); useT('sugs:' + ed.id); useEd(ed, 'doc'); useEd(ed, 'edit')
  const [, again] = useState(0)
  useEffect(() => { loadThreads(ed.id).catch(() => {}) }, [ed.id])
  useEffect(() => { const o = new ResizeObserver(() => again((n) => n + 1)); o.observe(ed.view.dom); return () => o.disconnect() }, [ed])
  const open = off ? [] : threadsOf(ed.id).filter((t) => !t.done && !t.sug), sugs = waitingOn(ed)
  const css = open.filter((t) => t.quote).map((t) => `.cm[data-cm="${t.id}"]`).join(',')
  const by = useMemo(() => { const m = new Map<string, Thread[]>(); for (const t of open) if (t.block) m.set(t.block, [...(m.get(t.block) || []), t]); return m }, [open.map((t) => t.id + t.comments.length).join()])
  const at = useMemo(() => { const m = new Map<string, string[]>(); for (const i of sugs) m.set(i.block, [...(m.get(i.block) || []), tag(i)]); return m }, [sugs])
  const [l, setL] = useState<Mark[]>([])
  useLayoutEffect(() => {
    const w = ed.view.dom.closest('.body-w')?.getBoundingClientRect()
    if (!w) return
    const next: Mark[] = []
    const add = (k: Mark['k'], id: string, n: number) => { const e = ed.el(id); if (e?.offsetHeight) next.push({ k, id, n, top: Math.round(e.getBoundingClientRect().top - w.top) }) }
    for (const [id, ts] of by) add('cm', id, ts.reduce((s, t) => s + t.comments.length, 0))
    for (const [id, ts] of at) add('sg', id, ts.length)
    next.sort((a, b) => a.top - b.top || (a.k < b.k ? -1 : 1))
    for (let i = 1; i < next.length; i++) next[i].top = Math.max(next[i].top, next[i - 1].top + 26)
    if (JSON.stringify(next) !== JSON.stringify(l)) setL(next)
  })
  return <>{css && <style>{`${css}{background:var(--cm);box-shadow:0 2px 0 var(--cml)}${litT.id ? `.cm[data-cm="${litT.id}"]{background:var(--cm2)!important}` : ''}`}</style>}
    {!!litS.tags.length && <style>{`${litS.tags.map((t) => `ins[data-sug="${CSS.escape(t)}"]`).join()}{--sgp:38%}${litS.tags.map((t) => `del[data-sug="${CSS.escape(t)}"]`).join()}{--sgm:32%}`}</style>}
    {l.map((x) => x.k === 'cm'
      ? <button key={'c' + x.id} className="cm-m" style={{ top: x.top }} aria-label={L('التعليقات', 'Comments')} onClick={(e) => { const t = by.get(x.id)?.[0]; if (t) openThread(ed.id, t.id, e.currentTarget, { ed }) }}><MessageSquareText size={15} /><span className="num">{x.n}</span></button>
      : <button key={'s' + x.id} className="cm-m is-sg" style={{ top: x.top }} aria-label={L('الاقتراحات', 'Suggestions')} onClick={(e) => { openSugs(ed, at.get(x.id) || [], e.currentTarget) }}><PencilLine size={14} /><span className="num">{x.n}</span></button>)}</>
}

interface Done { by: string; id: string; at: number; kind: string; was: string; now: string; block: string; done: number; ok: number; dby: string | null }
export function CommentsPanel({ page, ed, may, first = 'open' }: { page: string; ed: Ed | null; may: boolean; first?: 'open' | 'done' }) {
  useT('threads:' + page)
  const [f, setF] = useState<'open' | 'done'>(first), [wait, setWait] = useState(!known(page))
  useEffect(() => setF(first), [first])
  useEffect(() => { loadThreads(page, true).catch(oops).finally(() => setWait(false)) }, [page])
  return <><div className="row pad-s"><Seg value={f} set={setF} list={[['open', L('مفتوحة', 'Open')], ['done', L('خلصت', 'Resolved')]]} /></div>
    {may && f === 'open' && <div className="thr-r pad-s"><Face id={S.me.id} s={26} tip={false} /><Composer page={page} small place={L('اكتب تعليق على الصفحة', 'Add a comment to the page')} send={async (body, files) => { put(await call('thread.add', { page, body, files })) }} /></div>}
    {wait ? <div className="side-l"><div className="loading"><Spin /></div></div> : f === 'done' ? <DoneL page={page} ed={ed} /> : ed ? <OpenL key={page} page={page} ed={ed} may={may} /> : <List page={page} ed={null} may={may} sugs={[]} />}</>
}
function OpenL({ page, ed, may }: { page: string; ed: Ed; may: boolean }) {
  useEd(ed, 'doc'); useEd(ed, 'edit')
  const l = waitingOn(ed)
  return <>{l.length > 1 && mayAnswer(ed) && <div className="row pad-s sg-all"><button className="btn sm sp" onClick={() => decideAll(ed, waitingOn(ed), true)}><CheckCheck size={15} />{L('اقبل كل الاقتراحات', 'Accept all')}</button><button className="btn sm sp" onClick={() => decideAll(ed, waitingOn(ed), false)}><X size={15} />{L('ارفض الكل', 'Reject all')}</button></div>}
    <List page={page} ed={ed} may={may} sugs={l} /></>
}
const whole = (page: string) => S.pages.get(page)?.level === 'full'
/** Everything that waits for somebody, in the order of the page. */
function List({ page, ed, may, sugs }: { page: string; ed: Ed | null; may: boolean; sugs: Item[] }) {
  useT('threads:' + page)
  const doc = ed && !ed.dead ? ed.state.doc : null
  const order = useMemo(() => { const m = new Map<string, number>(); if (doc) outline(doc, true).forEach((x, i) => m.set(x.node.attrs.id, i)); return m }, [doc])
  const where = (b: string | null) => (b ? order.get(b) ?? 1e6 : -1)
  const l = [...threadsOf(page).filter((t) => !t.done && !t.sug).map((t) => ({ t, i: null, at: where(t.block), ct: t.ct })), ...sugs.map((i) => ({ t: null, i, at: where(i.block), ct: i.at }))].sort((a, b) => a.at - b.at || a.ct - b.ct)
  return <div className="side-l">{!l.length ? <div className="empty"><MessageSquare size={26} /><h3>{L('مفيش تعليقات مفتوحة', 'No open comments')}</h3><p>{L('أو علّم على أي كلام في الصفحة ودوس "علّق".', 'Or select any words on the page and press Comment.')}</p></div>
    : l.map(({ t, i }) => t ? <div key={t.id} className="card-t"><ThreadBox t={t} page={page} may={whole(page)} reply={may} onJump={t.block && ed ? () => { jump(ed, t.block!) } : undefined} /></div> : <div key={tag(i!)} className="card-t"><SugCard ed={ed!} i={i!} onJump={() => { jump(ed!, i!.block) }} /></div>)}</div>
}
/** What was settled, the latest first. */
function DoneL({ page, ed }: { page: string; ed: Ed | null }) {
  useT('threads:' + page)
  const news = useT('sugs:' + page), [had, setHad] = useState<Done[] | null>(null)
  useEffect(() => { let on = true; call('sug.list', { page }).then((l) => on && setHad(l)).catch((e) => { if (on) { setHad([]); oops(e) } }); return () => { on = false } }, [page, news])
  if (!had) return <div className="side-l"><div className="loading"><Spin /></div></div>
  const talk = threadsOf(page), keys = new Set(had.map(tag))
  const l = [...talk.filter((t) => t.done && !(t.sug && keys.has(t.sug))).map((t) => ({ t, i: null, at: t.done! })), ...had.map((i) => ({ t: null, i, at: i.done }))].sort((a, b) => b.at - a.at)
  return <div className="side-l">{!l.length ? <div className="empty"><MessageSquare size={26} /><h3>{L('مفيش حاجة خلصت لسه', 'Nothing resolved yet')}</h3></div>
    : l.map(({ t, i }) => t ? <div key={t.id} className="card-t"><ThreadBox t={t} page={page} may={whole(page)} reply={false} bare={!!t.sug} onJump={t.block && ed ? () => { jump(ed, t.block!) } : undefined} /></div> : <Past key={tag(i!)} i={i!} page={page} talk={talk.find((x) => x.sug === tag(i!))} />)}</div>
}
function Past({ i, page, talk }: { i: Done; page: string; talk?: Thread }) {
  return <div className="card-t"><article className="sg is-done"><header className="sg-h"><Face id={i.by} s={26} /><b className="ell" dir="auto">{nameOf(i.by)}</b><small className="dim" title={when(i.at)}>{ago(i.at)}</small></header>
    <Words i={i} />
    <p className={cx('sg-e', i.ok ? 'is-yes' : 'is-no')} title={when(i.done)}>{i.ok ? <Check size={14} /> : <X size={14} />}<span className="ell">{(i.ok ? L('اتقبل من ', 'Accepted by ') : L('اترفض من ', 'Rejected by ')) + nameOf(i.dby) + ' · ' + ago(i.done)}</span></p>
    {talk && <ThreadBox t={talk} page={page} may={whole(page)} bare reply={false} />}</article></div>
}
