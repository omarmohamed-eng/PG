// Teamspaces: making one, who is in it, and what they can do there.
import { useEffect, useState } from 'react'
import { Archive, Link2, Lock, LogOut, Plus, Settings, Trash2, Users, X, Globe, EyeOff } from 'lucide-react'
import { atLeast, type Level } from '../../shared/types.ts'
import { call } from './api.ts'
import { bump, isAdmin, person, S, toast, tryIt, useT, type SpaceOut } from './store.ts'
import { count, L } from './i18n.ts'
import { ask, cx, Face, Ib, Loading, menu, modal, PIcon, pop, Sw, type Item } from './ui.tsx'
import { PeoplePick, pickIcon } from './pickers.tsx'
import { newPage, spaceIcon } from './actions.tsx'

export const levelName = (l: Level | string): string => ({ full: L('تحكم كامل', 'Full access'), edit: L('تعديل', 'Can edit'), content: L('تعديل المحتوى', 'Can edit content'), comment: L('تعليق', 'Can comment'), view: L('قراءة', 'Can view'), none: L('من غير صلاحية', 'No access') } as any)[l] || l
export const KIND: Record<string, [any, () => string, () => string]> = {
  open: [Globe, () => L('مفتوح', 'Open'), () => L('كل اللي في مساحة العمل يقدر يشوفه ويدخله', 'Everyone in the workspace can see and join it')],
  closed: [Lock, () => L('مقفول', 'Closed'), () => L('ظاهر للكل، بس الدخول بدعوة', 'Everyone can see it, but joining needs an invitation')],
  private: [EyeOff, () => L('خاص', 'Private'), () => L('محدش يشوفه غير اللي فيه', 'Only its members can see it')],
}
const put = (s: SpaceOut) => { const i = S.spaces.findIndex((x) => x.id === s.id); if (i >= 0) S.spaces[i] = s; else S.spaces.push(s); bump('tree', 'team') }
export const setSpace = async (id: string | null, patch: any) => { const s = await tryIt(call('space.set', { ws: S.ws.id, id: id || undefined, ...patch })); if (s) put(s); return s as SpaceOut | undefined }
export function spaceMenu(s: SpaceOut): Item[] {
  const boss = s.role === 'owner' || isAdmin()
  return [
    { text: L('صفحة جديدة', 'New page'), icon: <Plus />, off: !atLeast(s.level, 'content'), f: () => { newPage({ space: s.id }) } },
    { text: L('جدول جديد', 'New database'), icon: <Plus />, off: !atLeast(s.level, 'content'), f: () => { newPage({ space: s.id }, { kind: 'db' }) } },
    { sep: true },
    { text: L('الأعضاء والإعدادات', 'Members and settings'), icon: <Settings />, f: () => { spaceWin(s.id) } },
    { sep: true },
    ...(boss ? [{ text: L('أرشف الفريق', 'Archive teamspace'), icon: <Archive />, f: async () => { if (await ask({ title: L(`نأرشف "${s.name}"؟`, `Archive "${s.name}"?`), text: L('صفحاته هتختفي من القايمة، وتقدر ترجعه من صفحة فرق العمل.', 'Its pages leave the sidebar. You can bring it back from the teamspaces page.'), yes: L('أرشفه', 'Archive') })) { await setSpace(s.id, { arch: true }); S.spaces = S.spaces.filter((x) => x.id !== s.id); bump('tree') } } } as Item] : []),
    { text: L('اخرج من الفريق', 'Leave teamspace'), icon: <LogOut />, danger: true, f: async () => { const r = await tryIt(call('space.join', { id: s.id, on: false })); if (r) put(r) } },
  ]
}
export function newSpace() { modal((close) => <NewSpace close={close} />, { cls: 'small' }) }
function NewSpace({ close }: { close: () => void }) {
  const [n, setN] = useState(''), [icon, setIcon] = useState<any>(null), [kind, setKind] = useState('open')
  return <form className="ask" onSubmit={async (e) => { e.preventDefault(); if (!n.trim()) return; const s = await setSpace(null, { name: n, icon, kind }); if (s) { close(); toast(L('الفريق اتعمل', 'Teamspace created')) } }}>
    <h3>{L('فريق جديد', 'New teamspace')}</h3><p>{L('مكان لصفحات فريق أو مشروع، ليه أعضاؤه وصلاحياته.', 'A place for the pages of a team or project, with its own members and permissions.')}</p>
    <div className="row"><button type="button" className="ib big" onClick={(e) => pickIcon(e.currentTarget, setIcon)}>{icon ? <PIcon icon={icon} s={22} /> : <Users size={19} />}</button><input className="inp" autoFocus dir="auto" placeholder={L('مثلا: التسويق', 'For example: Marketing')} value={n} onChange={(e) => setN(e.target.value)} /></div>
    <div className="choices">{Object.entries(KIND).map(([k, [I, a, b]]) => <button type="button" key={k} className={cx('choice', kind === k && 'on')} onClick={() => setKind(k)}><I size={17} /><span><b>{a()}</b><small>{b()}</small></span></button>)}</div>
    <div className="row end"><button type="button" className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={!n.trim()}>{L('اعمله', 'Create')}</button></div>
  </form>
}
export function spaceWin(id: string) { modal((close) => <SpaceWin id={id} close={close} />, { cls: 'mid' }) }
function SpaceWin({ id, close }: { id: string; close: () => void }) {
  useT('team'); useT('tree')
  const s = S.spaces.find((x) => x.id === id)
  if (!s) return <Loading />
  const boss = s.role === 'owner' || isAdmin()
  const save = (members: SpaceOut['members']) => setSpace(id, { members })
  const lv = (k: 'member' | 'ws', from: Level[]) => <button className="btn sm" disabled={!boss} onClick={(e) => menu(e.currentTarget, from.map((l): Item => ({ text: levelName(l), on: (s.settings[k] || (k === 'member' ? 'full' : 'edit')) === l, f: () => { setSpace(id, { settings: { [k]: l } }) } })))}>{levelName(s.settings[k] || (k === 'member' ? 'full' : 'edit'))}</button>
  return <div className="spacewin">
    <header className="row"><button className="ib big" disabled={!boss} onClick={(e) => pickIcon(e.currentTarget, (icon) => { setSpace(id, { icon }) })}>{spaceIcon(s, 24)}</button><input className="inp ttl" dir="auto" disabled={!boss} defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && setSpace(id, { name: e.target.value })} /><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="scroll">
      <input className="inp" dir="auto" disabled={!boss} defaultValue={s.descr} placeholder={L('وصف قصير للفريق', 'What this teamspace is for')} onBlur={(e) => e.target.value !== s.descr && setSpace(id, { descr: e.target.value })} />
      <h4>{L('نوع الفريق', 'Type')}</h4><div className="choices three">{Object.entries(KIND).map(([k, [I, a, b]]) => <button key={k} disabled={!boss} className={cx('choice', s.kind === k && 'on')} onClick={() => setSpace(id, { kind: k })}><I size={17} /><span><b>{a()}</b><small>{b()}</small></span></button>)}</div>
      <h4>{L('الصلاحيات', 'Permissions')}</h4>
      <div className="set-row"><span>{L('أعضاء الفريق', 'Teamspace members')}</span>{lv('member', ['full', 'edit', 'content', 'comment', 'view'])}</div>
      {s.kind === 'open' && <div className="set-row"><span>{L('باقي اللي في مساحة العمل', 'Everyone else in the workspace')}</span>{lv('ws', ['full', 'edit', 'content', 'comment', 'view', 'none'])}</div>}
      <div className="set-row"><span>{L('مديرين الفريق بس يعدلوا قايمة الصفحات', 'Only owners can change the page list')}</span><Sw on={!!s.settings.ownersEdit} off={!boss} set={(v) => setSpace(id, { settings: { ownersEdit: v } })} /></div>
      {isAdmin() && <div className="set-row"><span>{L('أي عضو جديد يدخله لوحده', 'New members join automatically')}</span><Sw on={!!s.settings.def} set={(v) => setSpace(id, { settings: { def: v } })} /></div>}
      <div className="row"><h4 className="sp">{L('الأعضاء', 'Members')} <small className="dim">{s.members.length}</small></h4>{boss && <button className="btn sm main" onClick={(e) => pop(e.currentTarget, (cl) => <PeoplePick value={s.members.filter((m) => m.k === 'user').map((m) => m.id)} close={cl} set={(ids) => { const keep = s.members.filter((m) => m.k !== 'user' || ids.includes(m.id)); save([...keep, ...ids.filter((i) => !keep.some((m) => m.id === i)).map((i) => ({ k: 'user' as const, id: i, role: 'member' as const }))]) }} />, { w: 290 })}><Plus size={14} />{L('ضيف', 'Add')}</button>}{boss && !!S.groups.length && <button className="btn sm" onClick={(e) => menu(e.currentTarget, S.groups.map((g): Item => ({ text: g.name, icon: <Users />, on: s.members.some((m) => m.k === 'group' && m.id === g.id), f: () => { save(s.members.some((m) => m.id === g.id) ? s.members.filter((m) => m.id !== g.id) : [...s.members, { k: 'group', id: g.id, role: 'member' }]) } })))}>{L('مجموعة', 'Group')}</button>}</div>
      {s.members.map((m) => { const u = m.k === 'user' ? person(m.id) : null, g = m.k === 'group' ? S.groups.find((x) => x.id === m.id) : null; if (!u && !g) return null; return <div className="who" key={m.k + m.id}>{u ? <Face p={u} s={30} tip={false} /> : <span className="tile"><Users size={15} /></span>}<div className="sp"><b dir="auto">{u?.name || g!.name}</b><small className="ltr">{u?.email || count(g!.users.length, ['شخص واحد', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])}</small></div>
        <button className="btn sm ghost" disabled={!boss} onClick={(e) => menu(e.currentTarget, [{ text: L('مدير الفريق', 'Owner'), on: m.role === 'owner', f: () => { save(s.members.map((x) => (x === m ? { ...x, role: 'owner' } : x))) } }, { text: L('عضو', 'Member'), on: m.role !== 'owner', f: () => { save(s.members.map((x) => (x === m ? { ...x, role: 'member' } : x))) } }, { sep: true }, { text: L('شيله من الفريق', 'Remove'), danger: true, icon: <Trash2 />, f: () => { save(s.members.filter((x) => x !== m)) } }])}>{m.role === 'owner' ? L('مدير', 'Owner') : L('عضو', 'Member')}</button></div> })}
    </div>
  </div>
}
/** Every teamspace people may see, to join or bring back. */
export function SpacesPage() {
  const [l, setL] = useState<any[] | null>(null)
  useT('team')
  const load = () => tryIt(call('space.list', { ws: S.ws.id })).then((x) => x && setL(x))
  useEffect(() => { load() }, [])
  if (!l) return <Loading />
  return <div className="plainpage"><header className="row"><h1 className="sp">{L('فرق العمل', 'Teamspaces')}</h1><button className="btn main" onClick={newSpace}><Plus size={16} />{L('فريق جديد', 'New teamspace')}</button></header>
    <div className="cards3">{l.map((s) => <div className="spcard" key={s.id}><div className="row">{spaceIcon(s, 26)}<b className="sp ell" dir="auto">{s.name}</b><span className="dim row" style={{ gap: 4 }}>{(() => { const I = KIND[s.kind][0]; return <I size={13} /> })()}<small>{KIND[s.kind][1]()}</small></span></div><p dir="auto">{s.descr || L('من غير وصف', 'No description')}</p><div className="row"><small className="dim sp">{count(s.members.length, ['عضو واحد', 'عضوين', 'أعضاء', 'عضو'], ['member', 'members'])} · {count(s.pages, ['صفحة واحدة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages'])}</small>{s.arch ? <button className="btn sm" onClick={async () => { await setSpace(s.id, { arch: false }); load() }}>{L('رجّعه', 'Restore')}</button> : s.role ? <button className="btn sm" onClick={() => { if (!S.spaces.some((x) => x.id === s.id)) S.spaces.push(s); spaceWin(s.id) }}>{L('الإعدادات', 'Settings')}</button> : <button className="btn sm main" disabled={s.kind !== 'open' && !isAdmin()} onClick={async () => { const r = await tryIt(call('space.join', { id: s.id })); if (r) { put(r); load(); const { boot } = await import('./store.ts'); boot(S.ws.id) } }}>{L('ادخل', 'Join')}</button>}</div></div>)}</div></div>
}
export { Link2 }
