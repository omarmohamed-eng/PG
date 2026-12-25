// Earlier versions of a page, and what has been happening on it.
import { useEffect, useMemo, useState } from 'react'
import { Bell, BellOff, BellRing, Copy, History, RotateCcw, X } from 'lucide-react'
import type { J } from '../../shared/schema.ts'
import { diffDocs } from '../../shared/diff.ts'
import { call } from './api.ts'
import { ago, count, L, when } from './i18n.ts'
import { nameOf, oops, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, cx, Face, Ib, Loading, menu, modal, PIcon, Sw } from './ui.tsx'
import { coverStyle } from './pickers.tsx'
import { auditText, viaName } from './settings.tsx'
import { levelName } from './spaces.tsx'
import { Body } from './editor/body.tsx'
import { editors } from './editor/ed.ts'
import { newPage, pageDir } from './actions.tsx'

const dayOf = (t: number) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? L('النهارده', 'Today') : new Date(+n - 864e5).toDateString() === d.toDateString() ? L('امبارح', 'Yesterday') : d.toLocaleDateString(L('ar-EG-u-nu-latn', 'en-GB'), { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== n.getFullYear() ? { year: 'numeric' } : {}) }) }
const clock = (t: number) => new Date(t).toLocaleTimeString(L('ar-EG-u-nu-latn', 'en-GB'), { hour: 'numeric', minute: '2-digit' })

/* ---------- versions ---------- */
interface Snap { id: string; ct: number; by: string | null; title: string; note: string | null }
interface Version extends Snap { doc: J; icon: any; cover: any; props?: any }
export function historyWin(id: string) { modal((close) => <Versions id={id} close={close} />, { cls: 'hist tall' }) }
function Versions({ id, close }: { id: string; close: () => void }) {
  const [l, setL] = useState<Snap[] | null>(null), [at, setAt] = useState(''), [v, setV] = useState<Record<string, Version>>({}), [show, setShow] = useState(true), [busy, setBusy] = useState(false)
  useEffect(() => { call('page.history', { id }).then((x: Snap[]) => { setL(x); if (x[0]) setAt(x[0].id) }).catch(oops) }, [id])
  const i = l ? l.findIndex((x) => x.id === at) : -1
  const before = l && i >= 0 ? l[i + 1]?.id : undefined
  useEffect(() => { for (const k of [at, before]) if (k && !v[k]) call('page.version', { id: k }).then((x) => setV((o) => ({ ...o, [k]: x }))).catch(oops) }, [at, before])
  const cur = v[at], old = before ? v[before] : undefined
  const d = useMemo(() => (cur && old ? diffDocs(old.doc, cur.doc) : null), [cur, old])
  const lit = show && !!d && !!(d.ins.length || d.del.length || d.words.ins || d.words.del)
  const p = S.pages.get(id)
  const may = p?.level === 'full' || p?.level === 'edit'
  const back = async () => {
    const n = [...editors].find((e) => e.id === id && !e.o.json)?.sugs().length
    if (!(await ask({ title: L('ترجع الصفحة للنسخة دي؟', 'Restore this version?'), text: L('النسخة الحالية هتتحفظ في القايمة، فتقدر ترجع لها في أي وقت.', 'The current version is kept in this list, so you can come back to it.') + (n ? ' ' + L('الاقتراحات اللي مستنية رد هتتشال.', 'Suggestions that still wait are dropped.') : ''), yes: L('رجّعها', 'Restore') }))) return
    setBusy(true)
    const r = await tryIt(call('page.revert', { id: at }))
    setBusy(false)
    if (r) { close(); toast(L('الصفحة رجعت للنسخة اللي اخترتها', 'Page restored')) }
  }
  let day = ''
  return <div className="hist-in">
    <section className="hist-p scroller">{cur ? <div className={cx('pg', 'still', 'f-' + (p?.opt.font || 'sans'))} dir={pageDir(cur.title, p)}>{cur.cover && <div className="cover" style={coverStyle(cur.cover)} />}<div className="p-head"><div className="p-t">{cur.icon && <span className="p-icon"><PIcon icon={cur.icon} s={34} /></span>}<div className="sp"><h1 className="p-title" dir="auto">{cur.title || UNTITLED()}</h1></div></div></div>
      <Body key={at + (lit ? 'd' : '') + (old ? 1 : 0)} id={id} edit={false} dir={pageDir(cur.title, p)} json={lit ? d!.doc : cur.doc} tint={lit ? { ins: d!.ins, del: d!.del } : undefined} /></div> : l && !l.length ? <div className="empty"><History size={30} /><h3>{L('لسه مفيش نسخ قديمة', 'No earlier versions yet')}</h3><p>{L('كل شوية تعديلات بتتحفظ نسخة لوحدها، وهتلاقيها هنا.', 'A version is kept on its own as the page changes.')}</p></div> : <Loading />}</section>
    <aside className="hist-s">
      <header className="row"><b className="sp">{L('النسخ القديمة', 'Version history')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
      <label className="set-row hist-w"><span>{L('وضّح اللي اتغير', 'Highlight changes')}</span><Sw on={show} set={setShow} /></label>
      {d && show && <p className="hist-c">{lit ? <><ins>+{count(d.words.ins, ['كلمة', 'كلمتين', 'كلمات', 'كلمة'], ['word', 'words'])}</ins><del>−{count(d.words.del, ['كلمة', 'كلمتين', 'كلمات', 'كلمة'], ['word', 'words'])}</del></> : <span className="dim">{L('مفيش فرق في الكلام عن اللي قبلها', 'No text changes since the one before')}</span>}</p>}
      <div className="hist-l">{!l ? <Loading /> : l.map((x) => { const h = dayOf(x.ct), first = h !== day; day = h; return <div key={x.id}>{first && <h6 className="day">{h}</h6>}<button className={cx('hist-r', at === x.id && 'on')} onClick={() => setAt(x.id)}><Face id={x.by} s={26} /><span className="sp"><b className="num">{clock(x.ct)}{x === l[0] && <span className="tag">{L('الحالية', 'Current')}</span>}</b><small className="ell">{x.note === 'before_restore' ? L('قبل ما ترجع لنسخة قديمة', 'Before a restore') : x.by ? nameOf(x.by) : L('تلقائي', 'Automatic')}</small></span></button></div> })}</div>
      <footer className="row"><Ib tip={L('افتحها كصفحة جديدة', 'Open as a new page')} disabled={!cur} onClick={() => { if (cur) { close(); newPage({}, { title: cur.title, icon: cur.icon, cover: cur.cover, blocks: cur.doc.content }) } }}><Copy size={17} /></Ib><button className="btn main sp" disabled={!cur || !may || busy || !i} onClick={back}><RotateCcw size={16} />{L('رجّع النسخة دي', 'Restore')}</button></footer>
    </aside>
  </div>
}

/* ---------- what happened ---------- */
type Lvl = 'all' | 'replies' | 'off'
const FOLLOW: [Lvl, any, string, string, string, string][] = [['all', BellRing, 'كل التعليقات', 'All comments', 'أي تعليق أو تغيير مهم على الصفحة', 'Every comment on this page'], ['replies', Bell, 'الردود والمنشن', 'Replies and mentions', 'اللي يخصك إنت بس', 'Only what involves you'], ['off', BellOff, 'ولا حاجة', 'Nothing', 'غير لو حد عملك منشن', 'Unless someone mentions you']]
export const followOf = new Map<string, Lvl | null>()
export function followItems(id: string, done?: () => void) {
  const now = followOf.get(id) || 'replies'
  return FOLLOW.map(([k, I, ar, en, d1, d2]) => ({ text: L(ar, en), desc: L(d1, d2), icon: <I />, on: now === k, f: async () => { if (await tryIt(call('page.follow', { id, lvl: k }))) { followOf.set(id, k); done?.() } } }))
}
const detail = (k: string, x: any): string => {
  if (!x) return ''
  if (k === 'share.set') return [x.kind === 'user' ? nameOf(x.sid) : x.kind === 'link' ? L('أي حد معاه اللينك', 'Anyone with the link') : x.kind === 'space' ? S.spaces.find((s) => s.id === x.sid)?.name : x.kind === 'group' ? S.groups.find((g) => g.id === x.sid)?.name : L('كل مساحة العمل', 'Everyone in the workspace'), x.level === 'none' ? '' : levelName(x.level)].filter(Boolean).join(L('، ', ', '))
  return x.title || x.name || ''
}
export function Updates({ id }: { id: string }) {
  useT('page:' + id)
  const [l, setL] = useState<any[] | null>(null), [, re] = useState(0)
  useEffect(() => {
    Promise.all([call('page.activity', { id }), call('page.history', { id }).catch(() => [])]).then(([a, h]) => setL([...a, ...h.filter((x: Snap) => x.note !== 'before_restore').map((x: Snap) => ({ id: 's' + x.id, user: x.by, kind: 'text', ct: x.ct }))].sort((x, y) => y.ct - x.ct).slice(0, 150))).catch(oops)
  }, [id])
  const f = FOLLOW.find((x) => x[0] === (followOf.get(id) || 'replies'))!
  return <><div className="pad-s"><button className="btn sm wide" onClick={(e) => menu(e.currentTarget, followItems(id, () => re((n) => n + 1)), { w: 280 })}>{(() => { const I = f[1]; return <I size={15} /> })()}{L('يوصلني: ', 'Notify me: ') + L(f[2], f[3])}</button></div>
    <div className="side-l">{!l ? <Loading /> : !l.length ? <div className="empty"><History size={26} /><h3>{L('مفيش نشاط لسه', 'Nothing yet')}</h3></div> : l.map((x) => <div className="act" key={x.id}><Face id={x.user} s={26} /><div className="sp"><b dir="auto">{x.user ? nameOf(x.user) : L('تلقائي', 'Automatic')}</b><p>{x.kind === 'text' ? L('عدّل محتوى الصفحة', 'Edited the page') : auditText(x.kind)}{detail(x.kind, x.data) && <span className="mut" dir="auto"> · {detail(x.kind, x.data)}</span>}</p><small className="dim" title={when(x.ct)}>{ago(x.ct)}{x.via && <> · {L('عن طريق ', 'through ')}<bdi>{viaName(x.via)}</bdi></>}</small></div></div>)}</div></>
}
