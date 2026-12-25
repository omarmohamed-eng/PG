// Who can open a page: people, groups, the whole workspace, anyone with the link, and the open web.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, CalendarClock, ChevronDown, Copy, ExternalLink, EyeOff, Globe, KeyRound, Link2, Lock, Mail, Split, Trash2, Users, X } from 'lucide-react'
import { accentOf } from '../../shared/custom.ts'
import type { Level, PubCfg } from '../../shared/types.ts'
import { call, copyText } from './api.ts'
import { count, iso, L, when } from './i18n.ts'
import { isAdmin, isGuest, nameOf, oops, person, putPage, S, toast, tryIt, UNTITLED, useT, refOf } from './store.ts'
import { cx, Face, Grow, Ib, Loading, Menu, menu, people, PIcon, pop, Seg, Spin, Sw, touch, type Anchor, type Item } from './ui.tsx'
import { fold } from '../../shared/engine.ts'
import { coverStyle, DatePick, Swatches } from './pickers.tsx'
import { copyLink, spaceIcon } from './actions.tsx'
import { levelName } from './spaces.tsx'
import { agentPath, go, openPage } from './route.ts'

export function sharePop(a: Anchor, id: string, tab: 'share' | 'web' = 'share') { pop(a, () => <Share id={id} start={tab} />, { w: 470, side: 'bottom-end', id: 'share' }) }
const WHAT: Record<string, () => string> = { full: () => L('يعدل ويعلق ويشارك الصفحة مع غيره', 'Edit, comment and share with others'), edit: () => L('يعدل ويعلق', 'Edit and comment'), content: () => L('يعدل الصفوف من غير ما يغير شكل الجدول', 'Edit rows, but not columns or views'), comment: () => L('يقرا ويكتب تعليقات', 'Read and comment'), view: () => L('يقرا بس', 'Read only') }
const levels = (db: boolean): Level[] => (db ? ['full', 'edit', 'content', 'comment', 'view'] : ['full', 'edit', 'comment', 'view'])

/** A button that shows a level and lets people pick another. */
function LevelB({ now, set, list, more, off }: { now: Level; set: (l: Level) => void; list: Level[]; more?: Item[]; off?: boolean }) {
  return <button type="button" className="btn sm ghost lv" disabled={off} onClick={(e) => menu(e.currentTarget, [...list.map((l): Item => ({ text: levelName(l), desc: WHAT[l]?.(), on: l === now, f: () => set(l) })), ...(more?.length ? [{ sep: true } as Item, ...more] : [])], { w: 270, side: 'bottom-end' })}>{levelName(now)}{!off && <ChevronDown size={14} />}</button>
}
type Pick = { k: 'user' | 'group' | 'space'; id: string } | { k: 'mail'; id: string }

function Share({ id, start }: { id: string; start: 'share' | 'web' }) {
  useT('page:' + id)
  const p = S.pages.get(id) || (refOf(id) as any)
  const [d, setD] = useState<any>(null), [tab, setTab] = useState(start)
  useEffect(() => { call('share.get', { id }).then(setD).catch(oops) }, [id])
  if (!d || !p) return <Loading />
  const full = d.level === 'full', db = p.kind === 'db'
  const set = async (a: any) => { const r = await tryIt(call('share.set', { id, ...a })); if (r) setD(r) }
  const drop = async (g: any) => { const r = await tryIt(call('share.drop', { id, kind: g.kind, sid: g.sid })); if (r && !r.gone) setD(r) }
  const link = d.list.find((g: any) => g.kind === 'link'), ws = d.list.find((g: any) => g.kind === 'ws')
  const open: 'link' | 'ws' | 'none' = link ? 'link' : ws ? 'ws' : 'none'
  const og = link || ws
  const rows = d.list.filter((g: any) => g.kind !== 'link' && g.kind !== 'ws')
  const until = (g: any): Item => ({ text: g.until ? L('لحد ', 'Until ') + when(g.until) : L('حط تاريخ نهاية', 'Set an end date'), icon: <CalendarClock />, sub: () => <DatePick range={false} reminder={false} value={g.until ? { s: new Date(g.until).toISOString().slice(0, 10) } : null} set={(v) => set({ kind: g.kind, sid: g.sid, level: g.level, until: v ? +new Date(v.s.length > 10 ? v.s : v.s + 'T23:59') : null })} />, subW: 290 })
  const from = (g: any) => (g.from ? <small className="dim ell">{L('من صفحة ', 'From ')}<button className="lnk" onClick={(e) => openPage(g.from.id, e)}>{g.from.title || UNTITLED()}</button></small> : g.until ? <small className="dim">{L('لحد ', 'Until ') + when(g.until)}</small> : null)
  return <div className="share">
    {full && !isGuest() ? <div className="sh-t"><Seg value={tab} set={setTab} list={[['share', L('المشاركة', 'Share')], ['web', L('النشر على الويب', 'Publish')]]} /></div> : <h4 className="sh-h">{L('المشاركة', 'Share')}</h4>}
    {tab === 'web' ? <Publish id={id} p={p} off={d.noPublic} /> : <>
      {full && <Invite id={id} db={db} d={d} done={setD} />}
      <div className="sh-l">
        {d.owner && <div className="who"><Face id={d.owner} s={30} tip={false} /><div className="sp"><b dir="auto">{nameOf(d.owner)}{d.owner === S.me?.id && <span className="dim"> {L('(إنت)', '(you)')}</span>}</b><small className="ltr">{person(d.owner)?.email}</small></div><span className="mut lv-t">{L('صاحب الصفحة', 'Owner')}</span></div>}
        {rows.filter((g: any) => !(g.kind === 'user' && g.sid === d.owner)).map((g: any) => {
          const u = g.kind === 'user' ? person(g.sid) : null, gr = g.kind === 'group' ? d.groups.find((x: any) => x.id === g.sid) : null, s = g.kind === 'space' ? S.spaces.find((x) => x.id === g.sid) : null
          const gone = !u && !gr && !s
          if (gone && g.kind !== 'user') return null
          return <div className="who" key={g.kind + g.sid}>{g.kind === 'user' ? <Face id={g.sid} s={30} tip={false} /> : s ? spaceIcon(s, 28) : <span className="tile big30"><Users size={16} /></span>}
            <div className="sp"><b className="ell" dir="auto">{u?.name || gr?.name || (s ? L('فريق ', '') + s.name : L('شخص خرج من مساحة العمل', 'Someone who left'))}{g.sid === S.me?.id && <span className="dim"> {L('(إنت)', '(you)')}</span>}{u?.role === 'guest' && <span className="tag c-yellow">{L('ضيف', 'Guest')}</span>}</b>{from(g) || (u ? <small className="ltr">{u.email}</small> : gr ? <small>{gr.n} {L('شخص', 'people')}</small> : null)}</div>
            <LevelB now={g.level} off={!full && g.sid !== S.me?.id} list={full ? levels(db) : []} set={(l) => set({ kind: g.kind, sid: g.sid, level: l, until: g.until })} more={[...(full ? [until(g)] : []), ...(g.own ? [{ text: g.sid === S.me?.id ? L('اخرج من الصفحة', 'Leave this page') : L('شيل', 'Remove'), icon: <Trash2 />, danger: true, f: () => { drop(g) } } as Item] : [])]} /></div>
        })}
        {d.space && <div className="who">{spaceIcon(d.space, 28)}<div className="sp"><b dir="auto">{L('كل فريق ', 'Everyone in ') + d.space.name}</b><small>{d.space.kind === 'open' ? L('وباقي مساحة العمل: ', 'Rest of the workspace: ') + levelName(d.space.settings.ws || 'edit') : L('الأعضاء بس', 'Members only')}</small></div>
          <LevelB now={d.space.settings.member || 'full'} off={!full} list={levels(db)} set={(l) => set({ kind: 'space', sid: d.space.id, level: l })} /></div>}
        {d.invites.map((i: any) => <div className="who" key={i.email}><span className="tile big30"><Mail size={15} /></span><div className="sp"><b className="ltr ell">{i.email}</b><small>{L('الدعوة مستنية', 'Invitation pending')}</small></div><span className="mut lv-t">{levelName(i.level)}</span></div>)}
      </div>
      <Crew id={id} />
      <h5 className="sh-s">{L('الوصول العام', 'General access')}</h5>
      <div className="who"><span className={cx('tile', 'big30', open === 'link' && 'web')}>{open === 'link' ? <Globe size={16} /> : open === 'ws' ? <Building2 size={16} /> : <Lock size={15} />}</span>
        <div className="sp"><button className="sh-o" disabled={!full} onClick={(e) => menu(e.currentTarget, [
          { text: L('اللي متشاركة معاهم بس', 'Only people invited'), icon: <Lock />, on: open === 'none', f: async () => { if (link) await set({ kind: 'link', level: 'none' }); if (ws) await set({ kind: 'ws', level: 'none' }) } },
          { text: L(`كل اللي في ${S.ws?.name || ''} ومعاه اللينك`, `Everyone at ${S.ws?.name || ''} with the link`), icon: <Building2 />, on: open === 'ws', f: async () => { if (link) await set({ kind: 'link', level: 'none' }); await set({ kind: 'ws', level: og?.level || 'view' }) } },
          { text: L('أي حد معاه اللينك', 'Anyone with the link'), desc: d.noPublic ? L('مدير مساحة العمل قافل الاختيار ده', 'Turned off by a workspace admin') : L('من غير حساب، وللقراءة بس لو مش مسجل', 'No account needed'), icon: <Globe />, off: d.noPublic, on: open === 'link', f: async () => { if (ws) await set({ kind: 'ws', level: 'none' }); await set({ kind: 'link', level: ['full'].includes(og?.level) ? 'edit' : og?.level || 'view' }) } },
        ], { w: 300 })}><b>{open === 'link' ? L('أي حد معاه اللينك', 'Anyone with the link') : open === 'ws' ? L(`كل ${S.ws?.name || ''}`, `Everyone at ${S.ws?.name || ''}`) : L('اللي متشاركة معاهم بس', 'Only people invited')}</b>{full && <ChevronDown size={14} />}</button>{og && from(og)}</div>
        {og && <LevelB now={og.level} off={!full} list={open === 'link' ? ['edit', 'comment', 'view'] : levels(db)} set={(l) => set({ kind: og.kind, level: l, until: og.until })} more={full ? [until(og)] : []} />}</div>
      {(p.parent || d.restricted) && full && <div className="set-row sh-r"><span><b>{L('صلاحيات خاصة بالصفحة دي', 'Separate access for this page')}</b><small className="mut">{d.restricted ? L('مش بتاخد صلاحياتها من الصفحة اللي فوقها', 'It no longer follows the page above it') : L('دلوقتي بتاخد صلاحيات الصفحة اللي فوقها', 'It now follows the page above it')}</small></span><Sw on={d.restricted} set={async (on) => { const r = await tryIt(call('share.restrict', { id, on })); if (r) setD(r) }} /></div>}
      {d.above && <p className="mut sh-n"><Split size={14} /> {L('الصلاحيات هنا واخدة من ', 'Access here follows ')}<button className="lnk" onClick={(e) => openPage(d.above.id, e)}>{d.above.title || UNTITLED()}</button></p>}
      <footer className="sh-f">{isAdmin() || full ? <span className="sp" /> : <span className="sp mut">{L('عشان تشارك الصفحة محتاج تحكم كامل.', 'You need full access to share this page.')}</span>}<button className="btn sm" onClick={() => copyLink(id)}><Link2 size={15} />{L('انسخ اللينك', 'Copy link')}</button></footer>
    </>}
  </div>
}

/** Agents that can reach the page, so that nobody shares it without knowing. Those of other people stay without a link. */
function Crew({ id }: { id: string }) {
  const [l, setL] = useState<any[]>([]), [all, setAll] = useState(false)
  useEffect(() => { if (!isGuest() && S.me?.id) call('agent.here', { page: id }).then(setL).catch(() => {}) }, [id])
  if (!l.length) return null
  return <><h5 className="sh-s">{L('مساعدين بيوصلوا للصفحة دي', 'Agents that can reach this page')}</h5><div className="sh-l">{(all ? l : l.slice(0, 3)).map((a) => { const mine = S.bots.has(a.id) || isAdmin(), in1 = <><Face id={a.id} s={30} tip={false} /><div className="sp"><b className="ell"><bdi>{a.name}</bdi></b><small>{L(`بصلاحيات ${iso(nameOf(a.by))}`, `With the access of ${iso(nameOf(a.by))}`)}{!a.on && L('، ومتوقف', ', switched off')}</small></div><span className="mut lv-t">{levelName(a.level)}</span></>; return mine ? <button className="who" key={a.id} onClick={() => go(agentPath(a.id))}>{in1}</button> : <div className="who" key={a.id}>{in1}</div> })}{!all && l.length > 3 && <button className="lnk sh-m" onClick={() => setAll(true)}>{L(`كمان ${l.length - 3}`, `${l.length - 3} more`)}</button>}</div></>
}

/* ---------- inviting ---------- */
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
function Invite({ id, db, d, done }: { id: string; db: boolean; d: any; done: (d: any) => void }) {
  const [q, setQ] = useState(''), [l, setL] = useState<Pick[]>([]), [level, setLevel] = useState<Level>(db ? 'content' : 'edit'), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [links, setLinks] = useState<any[]>([])
  const box = useRef<HTMLInputElement>(null)
  const has = (k: string, i: string) => d.list.some((g: any) => g.kind === k && g.sid === i && g.own) || l.some((x) => x.k === k && x.id === i)
  const sug = useMemo((): Item[] => {
    const f = fold(q.trim())
    if (!f) return []
    const hit = (...s: (string | undefined)[]) => s.some((x) => x && fold(x).includes(f))
    const add = (x: Pick) => { setL((o) => [...o, x]); setQ(''); box.current?.focus() }
    const out: Item[] = [
      ...people().filter((p) => p.id !== S.me.id && p.id !== d.owner && !has('user', p.id) && hit(p.name, p.email)).slice(0, 6).map((p): Item => ({ text: p.name, desc: p.email, icon: <Face p={p} s={24} tip={false} />, f: () => add({ k: 'user', id: p.id }) })),
      ...(d.groups || []).filter((g: any) => !has('group', g.id) && hit(g.name)).slice(0, 4).map((g: any): Item => ({ text: g.name, desc: L('مجموعة، ', 'Group, ') + g.n, icon: <Users size={17} />, f: () => add({ k: 'group', id: g.id }) })),
      ...S.spaces.filter((s) => !has('space', s.id) && s.id !== d.space?.id && hit(s.name)).slice(0, 4).map((s): Item => ({ text: s.name, desc: L('فريق', 'Teamspace'), icon: spaceIcon(s, 18), f: () => add({ k: 'space', id: s.id }) })),
    ]
    for (const e of q.split(/[\s,;،]+/)) if (MAIL.test(e) && !people().some((p) => p.email === e.toLowerCase()) && !l.some((x) => x.id === e)) out.push({ text: L('ادعي ', 'Invite ') + e, desc: L('هيدخل كضيف على الصفحة دي بس', 'As a guest, on this page only'), icon: <Mail size={17} />, off: d.noGuests && !isAdmin(), f: () => add({ k: 'mail', id: e }) })
    return out
  }, [q, l, d])
  const send = async () => {
    const mail = q.trim() && MAIL.test(q.trim()) ? [...l, { k: 'mail', id: q.trim() } as Pick] : l
    if (!mail.length) return
    setBusy(true)
    try {
      let last: any = null
      for (const x of mail) if (x.k !== 'mail') last = await call('share.set', { id, kind: x.k, sid: x.id, level, msg })
      const em = mail.filter((x) => x.k === 'mail').map((x) => x.id)
      if (em.length) { const r = await call('share.invite', { id, emails: em, level, msg }); last = r.share; setLinks(r.sent.filter((s: any) => s.link && !s.sent)) }
      if (last) done(last)
      setL([]); setQ(''); setMsg('')
      toast(L('اتشاركت الصفحة', 'Page shared'))
    } catch (e) { oops(e) } finally { setBusy(false) }
  }
  const label = (x: Pick) => (x.k === 'user' ? nameOf(x.id) : x.k === 'group' ? d.groups.find((g: any) => g.id === x.id)?.name : x.k === 'space' ? S.spaces.find((s) => s.id === x.id)?.name : x.id)
  return <div className="sh-i">
    <div className="row"><div className="sh-q" onClick={() => box.current?.focus()}>{l.map((x) => <span className="chip" key={x.k + x.id}>{x.k === 'user' ? <Face id={x.id} s={18} tip={false} /> : x.k === 'mail' ? <Mail size={13} /> : <Users size={13} />}<span className="ell" dir="auto">{label(x)}</span><button className="x" aria-label={L('شيل', 'Remove')} onClick={() => setL((o) => o.filter((y) => y !== x))}><X size={13} /></button></span>)}
      <input ref={box} autoFocus={!touch} value={q} dir="auto" placeholder={l.length ? '' : L('اسم أو إيميل أو فريق', 'Name, email or team')} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !q && l.length) setL((o) => o.slice(0, -1)); if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (sug.length && q.trim()) sug.find((s) => !s.off)?.f?.(); else send() } }} />
      {(!!l.length || MAIL.test(q)) && <LevelB now={level} list={levels(db)} set={setLevel} />}</div>
      <button className="btn main" disabled={busy || (!l.length && !MAIL.test(q.trim()))} onClick={send}>{busy ? <Spin size={16} /> : L('شارك', 'Share')}</button></div>
    {!!sug.length && <div className="sh-sug"><Menu items={sug} close={() => {}} search={undefined} /></div>}
    {!!l.length && !sug.length && <Grow className="inp" value={msg} placeholder={L('رسالة مع المشاركة (اختياري)', 'Add a message (optional)')} onChange={(e: any) => setMsg(e.target.value)} />}
    {!!links.length && <div className="sh-k"><p>{L('الإيميل مش متظبط لسه، ابعتلهم اللينك بنفسك:', 'Email is not set up yet, so send them these links yourself:')}</p>{links.map((s) => <div className="row" key={s.email}><span className="sp ell ltr">{s.email}</span><button className="btn sm" onClick={async () => { if (await copyText(s.link)) toast(L('اللينك اتنسخ', 'Link copied')) }}><Copy size={14} />{L('انسخ', 'Copy')}</button></div>)}</div>}
  </div>
}

/* ---------- on the web ---------- */
function Publish({ id, p, off }: { id: string; p: any; off: boolean }) {
  const pub: PubCfg = p.pub || { on: false }
  const [busy, setBusy] = useState(false), [slug, setSlug] = useState(pub.slug || ''), [more, setMore] = useState(false)
  useEffect(() => { setSlug(pub.slug || '') }, [pub.slug])
  const save = async (on: boolean, patch: Partial<PubCfg> = {}) => { setBusy(true); const r = await tryIt(call('page.publish', { id, on, pub: { ...pub, ...patch } })); setBusy(false); if (r) putPage(r); return r }
  const url = `${location.origin}/s/${pub.slug || id}`
  const Pic = <div className="pub-pic"><div className="pub-bar"><i /><i /><i /><span className="ltr">{location.host}/s/{(pub.slug || '…').slice(0, 26)}</span></div><div className="pub-cov" style={p.cover ? coverStyle(p.cover) : undefined} /><div className="pub-in"><PIcon icon={p.icon} kind={p.kind} s={26} /><b dir="auto">{p.title || UNTITLED()}</b><i /><i /><i /></div></div>
  if (!pub.on) return <div className="pub">{Pic}<h3>{L('انشر الصفحة على الويب', 'Publish to the web')}</h3><p>{off ? L('مدير مساحة العمل قافل النشر على الويب.', 'A workspace admin has turned off publishing.') : L('أي حد يقدر يشوفها من لينك خاص بيها، من غير حساب. أي تعديل بيظهر على طول.', 'Anyone can read it at its own address, without an account. Your edits show up right away.')}</p><button className="btn main lg wide" disabled={off || busy} onClick={async () => { if (await save(true)) toast(L('الصفحة اتنشرت', 'Published')) }}>{busy ? <Spin /> : L('انشر', 'Publish')}</button></div>
  return <div className="pub on">{Pic}
    <div className="pub-u"><span className="dim ltr">{location.host}/s/</span><input className="sp ltr" value={slug} aria-label={L('عنوان الصفحة', 'Page address')} onChange={(e) => setSlug(e.target.value)} onBlur={() => { if (slug.trim() && slug !== pub.slug) save(true, { slug }).then((r) => { if (!r) setSlug(pub.slug || '') }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /><Ib tip={L('انسخ العنوان', 'Copy address')} onClick={async () => { if (await copyText(url)) toast(L('اللينك اتنسخ', 'Link copied')) }}><Copy size={16} /></Ib></div>
    <div className="set-row"><span>{L('الناس تقدر تاخد نسخة كقالب', 'Let people duplicate it as a template')}</span><Sw on={!!pub.dup} set={(dup) => { save(true, { dup }) }} /></div>
    <div className="set-row"><span>{L('تظهر في جوجل ومحركات البحث', 'Show in search engines')}</span><Sw on={!!pub.index} set={(index) => { save(true, { index }) }} /></div>
    <div className="set-row"><span>{L('زرار بحث جوه الموقع', 'Search inside the site')}</span><Sw on={pub.search !== false} set={(search) => { save(true, { search }) }} /></div>
    <button className="lnk sh-more" onClick={() => setMore(!more)}>{more ? L('أخفي الباقي', 'Fewer options') : L('خيارات أكتر', 'More options')}</button>
    {more && <>
      <div className="set-row"><span>{L('الشكل', 'Theme')}</span><Seg value={pub.theme || 'auto'} set={(theme) => { save(true, { theme }) }} list={[['auto', L('حسب الجهاز', 'Auto')], ['light', L('فاتح', 'Light')], ['dark', L('غامق', 'Dark')]]} /></div>
      <div className="set-row"><span>{L('الستايل', 'Style')}</span><Seg value={pub.look || 'dt'} set={(look) => { save(true, { look }) }} list={[['dt', L('هادي', 'Calm')], ['classic', L('كلاسيك', 'Classic')]]} /></div>
      <div className="set-row is-tall"><span>{L('اللون', 'Colour')}</span><Swatches value={accentOf(pub.acc)} set={(acc) => { save(true, { acc }) }} none={L('الأصلي', 'Usual')} /></div>
      {p.kind !== 'db' && <div className="set-row"><span>{L('الصفحات الفرعية فوق كقايمة', 'Subpages as links along the top')}</span><Sw on={!!pub.nav} set={(nav) => { save(true, { nav }) }} /></div>}
      <div className="set-row"><span>{L('مسار الصفحة فوق', 'Breadcrumb bar')}</span><Sw on={pub.crumbs !== false} set={(crumbs) => { save(true, { crumbs }) }} /></div>
      <div className="set-row"><span>{L('ينتهي النشر في', 'Link expires')}</span><button className="btn sm" onClick={(e) => pop(e.currentTarget, (c) => <DatePick day close={c} value={pub.until ? { s: new Date(pub.until).toISOString().slice(0, 10) } : null} set={(v) => { save(true, { until: v ? +new Date(v.s.slice(0, 10) + 'T23:59') : null }) }} />, { w: 290 })}>{pub.until ? when(pub.until) : L('من غير نهاية', 'Never')}</button></div>
      <div className="set-row"><span className="row" style={{ gap: 6 }}><KeyRound size={14} />{L('باسورد للزوار', 'Password')}</span><input className="inp sm" style={{ width: 170 }} type="password" autoComplete="new-password" placeholder={pub.pass ? '••••••' : L('من غير', 'None')} onBlur={(e) => { if (e.target.value) { save(true, { pass: e.target.value }); e.target.value = '' } }} />{pub.pass && <button className="lnk" onClick={() => save(true, { pass: '' })}>{L('شيله', 'Remove')}</button>}</div>
      <label className="fld"><span>{L('وصف يظهر في نتايج البحث ومع اللينك', 'Description for search results and link previews')}</span><textarea className="inp" rows={2} dir="auto" defaultValue={pub.desc || ''} onBlur={(e) => { if (e.target.value !== (pub.desc || '')) save(true, { desc: e.target.value }) }} /></label>
      <label className="fld"><span>{L('دومين خاص بالموقع', 'Its own domain')}</span><input className="inp ltr" key={pub.host || ''} defaultValue={pub.host || ''} placeholder="help.example.com" spellCheck={false} autoCapitalize="off" onBlur={(e) => { const el = e.target; if (el.value.trim() !== (pub.host || '')) save(true, { host: el.value.trim() }).then((r) => { if (!r) el.value = pub.host || '' }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
      {pub.host && <div className="sh-k"><span>{L('فاضل خطوتين عشان يشتغل:', 'Two steps are left before it works:')}</span><span>1. {L('من لوحة الدومين اعمل سجل', 'At your domain provider, add a')} <b className="ltr">{/^[\d.]+$/.test(location.hostname) ? 'A' : 'CNAME'}</b> {L('من', 'record from')} <bdi><b className="ltr">{pub.host}</b></bdi> {L('على', 'to')} <bdi><b className="ltr">{location.hostname}</b></bdi></span><span>2. {L('ابعت الدومين لمسؤول السيرفر يضيفه في إعدادات الدومينات.', 'Ask the server admin to add the domain to the server’s list.')}</span></div>}
      <div className="set-row"><span>Google Analytics</span><input className="inp sm ltr" style={{ width: 170 }} defaultValue={pub.ga || ''} placeholder="G-XXXXXXX" onBlur={(e) => { if (e.target.value !== (pub.ga || '')) save(true, { ga: e.target.value.trim() }) }} /></div>
    </>}
    <Unseen id={id} at={p.at} />
    <footer className="row"><button className="btn sp" disabled={busy} onClick={async () => { if (await save(false)) toast(L('النشر اتوقف', 'Unpublished')) }}>{L('وقّف النشر', 'Unpublish')}</button><a className="btn main sp" href={url} target="_blank" rel="noopener"><ExternalLink size={16} />{L('افتح الموقع', 'View site')}</a></footer>
  </div>
}
/** Pages these pages link to that visitors cannot open: their links are left out of the site. */
function Unseen({ id, at }: { id: string; at: number }) {
  const [r, setR] = useState<{ list: { id: string; title: string; icon: any; kind: string; on: string }[]; n: number } | null>(null), [open, setOpen] = useState(false)
  useEffect(() => { let on = true; call('site.check', { id }).then((x) => { if (on) setR(x) }, () => {}); return () => { on = false } }, [id, at])
  if (!r?.n) return null
  return <div className="sh-k unseen"><button className="row" aria-expanded={open} onClick={() => setOpen(!open)}><EyeOff size={15} /><span className="sp">{count(r.n, ['لينك واحد مخفي عن الزوار', 'لينكين مخفيين عن الزوار', 'لينكات مخفية عن الزوار', 'لينك مخفي عن الزوار'], ['link is hidden from visitors', 'links are hidden from visitors'])}</span><ChevronDown size={14} className={cx('turn', open && 'up')} /></button>
    {open && <><span className="dim">{L('بتوصل لصفحات مش منشورة. لو عايزها تظهر، انشرها أو انقلها تحت الصفحة دي.', 'They open pages that are not published. To show them, publish those pages or move them under this one.')}</span>{r.list.map((x) => <button key={x.id} className="row un-i" onClick={(e) => openPage(x.id, e)}><PIcon icon={x.icon} kind={x.kind} s={16} /><span className="sp ell" dir="auto">{x.title || UNTITLED()}</span></button>)}</>}
  </div>
}
