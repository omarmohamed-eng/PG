// The settings window: a person's own account, and the workspace for its admins.
import { useEffect, useState, type ReactNode } from 'react'
import { Activity, Bell, Bot, Building2, ChartNoAxesColumn, Check, Copy, Download, Globe, KeyRound, Link2, Mail, Paintbrush, Plus, Search, Shield, Smile, Trash2, Upload, User, UserPlus, Users, X, Monitor } from 'lucide-react'
import { ApiError, call, copyText, pickFiles, upload } from './api.ts'
import { ago, count, L, lang, setLang, size, when } from './i18n.ts'
import { boot, bump, isAdmin, isGuest, nameOf, oops, S, savePrefs, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, askText, cx, drag, Edit, Face, Ib, Loading, menu, modal, people, PIcon, pop, Seg, Sw, type Item } from './ui.tsx'
import { look, setLook, type Look, type Mode } from './look.ts'
import { openPage } from './route.ts'
import { PeoplePick, pickIcon } from './pickers.tsx'
import { copyLink, urlOf } from './actions.tsx'

let shut: (() => void) | null = null
export function openSettings(tab?: string) { if (shut) shut(); shut = modal((close) => <SettingsWin close={close} first={tab} />, { cls: 'settings tall', onClose: () => { shut = null } }) }
const Row = ({ t, d, children }: { t: ReactNode; d?: ReactNode; children?: ReactNode }) => <div className="st-row"><div className="sp"><div>{t}</div>{d && <small>{d}</small>}</div>{children}</div>
const H = ({ children, sub }: { children: ReactNode; sub?: ReactNode }) => <div className="st-h"><h2>{children}</h2>{sub && <p>{sub}</p>}</div>
const Pick = ({ v, list, set, off }: { v: any; list: [any, string][]; set: (v: any) => void; off?: boolean }) => <select className="sel" disabled={off} value={v} onChange={(e) => set(e.target.value)}>{list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
const wsSet = async (p: any) => { const w = await tryIt(call('ws.set', { id: S.ws.id, ...p })); if (w) { S.ws = { ...S.ws, ...w, role: S.ws.role }; bump('me', 'team') } return w }
export const roleName = (r?: string) => ({ owner: L('مالك', 'Owner'), admin: L('مدير', 'Admin'), member: L('عضو', 'Member'), guest: L('ضيف', 'Guest') } as any)[r || ''] || ''

type Tab = [id: string, icon: any, ar: string, en: string, admin?: boolean]
const MINE: Tab[] = [['me', User, 'حسابي', 'My account'], ['prefs', Paintbrush, 'الشكل والتفضيلات', 'Appearance'], ['notif', Bell, 'الإشعارات', 'Notifications'], ['link', Link2, 'الربط ومفاتيح الوصول', 'Connections and keys']]
const WS: Tab[] = [['ws', Building2, 'عام', 'General', true], ['people', Users, 'الناس والمجموعات', 'People and groups'], ['sites', Globe, 'المنشور على الويب', 'Published pages'], ['emoji', Smile, 'إيموجي الفريق', 'Custom emoji'], ['safe', Shield, 'الأمان', 'Security', true], ['sso', KeyRound, 'الدخول الموحد', 'Single sign-on', true], ['mail', Mail, 'الإيميل', 'Email', true], ['ai', Bot, 'المساعد الذكي', 'AI assistant', true], ['stats', ChartNoAxesColumn, 'الإحصائيات', 'Analytics', true], ['audit', Activity, 'سجل النشاط', 'Audit log', true]]
function SettingsWin({ close, first }: { close: () => void; first?: string }) {
  const [t, setT] = useState(first || 'me')
  useT('me'); useT('team')
  const ws = isGuest() ? [] : WS.filter((x) => !x[4] || isAdmin())
  const cur = [...MINE, ...ws].some((x) => x[0] === t) ? t : 'me'
  const item = ([k, I, ar, en]: Tab) => <button key={k} className={cx('s-nav', cur === k && 'on')} onClick={() => setT(k)}><I /><span>{L(ar, en)}</span></button>
  const V = { me: Me, prefs: Prefs, notif: Notif, link: Link, ws: Ws, people: PeopleTab, sites: Sites, emoji: Emoji, safe: Safe, sso: Sso, mail: MailTab, ai: AiTab, stats: Stats, audit: Audit }[cur] as () => ReactNode
  return <div className="st"><aside><h6>{L('حسابي', 'Account')}</h6>{MINE.map(item)}{!!ws.length && <h6 dir="auto">{S.ws.name}</h6>}{ws.map(item)}</aside><main key={cur}><Ib className="st-x" tip={L('إغلاق', 'Close')} onClick={close}><X size={19} /></Ib><V /></main></div>
}

function Me() {
  const [ses, setSes] = useState<any[] | null>(null)
  useEffect(() => { call('me.sessions').then(setSes).catch(() => {}) }, [])
  const save = async (p: any) => { const r = await tryIt(call('me.set', p)); if (r) { S.me = r.me; const o = S.people.get(S.me.id); if (o) S.people.set(S.me.id, { ...o, name: r.me.name, avatar: r.me.avatar, color: r.me.color }); bump('me', 'team', 'tree') } }
  const pic = async () => { const f = (await pickFiles('image/*'))[0]; if (!f) return; const b = await cropSquare(f); const r = await tryIt(upload(b, { ws: S.ws.id, name: 'photo.jpg' })); if (r) save({ avatar: r.url }) }
  return <><H>{L('حسابي', 'My account')}</H>
    <div className="row" style={{ gap: 18 }}><button className="st-pic" onClick={pic} aria-label={L('غيّر الصورة', 'Change photo')}><Face id={S.me.id} s={76} tip={false} /><span><Upload size={17} /></span></button><div className="sp"><label className="fld"><span>{L('الاسم', 'Name')}</span><input className="inp" dir="auto" defaultValue={S.me.name} onBlur={(e) => e.target.value.trim() && e.target.value !== S.me.name && save({ name: e.target.value })} /></label>{S.me.avatar && <button className="lnk" style={{ marginTop: 7, fontSize: 13 }} onClick={() => save({ avatar: null })}>{L('شيل الصورة', 'Remove photo')}</button>}</div></div>
    <Row t={L('الإيميل', 'Email')} d={<span className="ltr">{S.me.email}</span>} />
    <Row t={L('الباسورد', 'Password')} d={S.me.hasPass ? L('عندك باسورد خاص بالبرنامج.', 'You have a password for this app.') : L('بتدخل بباسورد Project Management. تقدر تحط باسورد خاص هنا.', 'You sign in with your Project Management password. You can set one just for this app.')}><button className="btn sm" onClick={() => modal((c) => <PassForm close={c} />, { cls: 'small' })}>{S.me.hasPass ? L('غيّره', 'Change') : L('حط باسورد', 'Set password')}</button></Row>
    <h3>{L('الأجهزة اللي داخلة بحسابك', 'Devices signed in')}</h3>
    {!ses ? <Loading /> : ses.map((s, i) => <Row key={s.id} t={<span className="row"><Monitor size={16} className="dim" />{device(s.ua)}</span>} d={<><span className="ltr">{s.ip}</span> · {i === 0 ? L('الجهاز ده', 'This device') : ago(s.seen)}</>}>{i > 0 && <button className="btn sm" onClick={async () => { await tryIt(call('me.signout', { id: s.id })); setSes(ses.filter((x) => x !== s)) }}>{L('اخرج منه', 'Sign out')}</button>}</Row>)}
    {!!ses && ses.length > 1 && <button className="btn sm red" onClick={async () => { await tryIt(call('me.signout', { keep: ses[0].id })); setSes(ses.slice(0, 1)) }}>{L('اخرج من كل الأجهزة التانية', 'Sign out everywhere else')}</button>}
  </>
}
const device = (ua = '') => [/(Edg|OPR|Chrome|Firefox|Safari)/.exec(ua)?.[1]?.replace('Edg', 'Edge').replace('OPR', 'Opera') || L('متصفح', 'Browser'), /Windows|Android|iPhone|iPad|Mac OS|Linux/.exec(ua)?.[0]?.replace('Mac OS', 'Mac')].filter(Boolean).join(' · ')
async function cropSquare(f: File): Promise<Blob> { try { const b = await createImageBitmap(f); const s = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 320; c.getContext('2d')!.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 320, 320); return await new Promise((ok) => c.toBlob((x) => ok(x || f), 'image/jpeg', 0.88)) } catch { return f } }
function PassForm({ close }: { close: () => void }) {
  const [o, setO] = useState(''), [p, setP] = useState(''), [err, setErr] = useState('')
  return <form className="ask" onSubmit={async (e) => { e.preventDefault(); try { await call('me.password', { old: o, password: p }); S.me.hasPass = true; bump('me'); toast(L('الباسورد اتغير', 'Password changed')); close() } catch (x) { setErr(x instanceof ApiError ? x.message : String(x)) } }}><h3>{L('الباسورد', 'Password')}</h3>{S.me.hasPass && <input className="inp" type="password" required autoFocus dir="ltr" autoComplete="current-password" placeholder={L('الباسورد الحالي', 'Current password')} value={o} onChange={(e) => setO(e.target.value)} />}<input className="inp" type="password" required minLength={8} dir="ltr" autoComplete="new-password" placeholder={L('الجديد، 8 حروف على الأقل', 'New password, at least 8 characters')} value={p} onChange={(e) => setP(e.target.value)} />{err && <p className="err">{err}</p>}<div className="row end"><button type="button" className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main">{L('حفظ', 'Save')}</button></div></form>
}

function Prefs() {
  useT('look')
  const p = S.me.prefs
  const zones: string[] = (Intl as any).supportedValuesOf?.('timeZone') || ['Asia/Riyadh', 'Africa/Cairo', 'UTC']
  return <><H>{L('الشكل والتفضيلات', 'Appearance')}</H>
    <div className="looks">{([['dt', 'DigiTell'], ['classic', L('كلاسيك', 'Classic')]] as [Look, string][]).map(([k, t]) => <button key={k} className={cx('lk', look.v === k && 'on')} onClick={() => setLook({ v: k })}><span className={'lk-p ' + k}><i /><u><b /><b /><b /></u></span>{t}</button>)}</div>
    <Row t={L('الإضاءة', 'Theme')}><Seg<Mode> value={look.mode} set={(mode) => setLook({ mode })} list={[['light', L('فاتح', 'Light')], ['dark', L('غامق', 'Dark')], ['auto', L('زي الجهاز', 'Match system')]]} /></Row>
    <Row t={L('تباين أعلى', 'High contrast')} d={L('نصوص وخطوط أوضح.', 'Stronger text and lines.')}><Sw on={look.high} set={(high) => setLook({ high })} /></Row>
    <Row t={L('اللغة', 'Language')}><Seg value={lang} set={(l) => { call('me.set', { prefs: { lang: l } }).finally(() => setLang(l)) }} list={[['ar', 'العربية'], ['en', 'English']]} /></Row>
    <Row t={L('أول يوم في الأسبوع', 'Start of the week')}><Pick v={p.weekStart ?? 0} set={(v) => savePrefs({ weekStart: +v })} list={[[6, L('السبت', 'Saturday')], [0, L('الأحد', 'Sunday')], [1, L('الاثنين', 'Monday')]]} /></Row>
    <Row t={L('المنطقة الزمنية', 'Time zone')} d={L('بتتحسب بيها التذكيرات و"النهارده".', 'Used for reminders and for "today".')}><Pick v={p.tz || Intl.DateTimeFormat().resolvedOptions().timeZone} set={(tz) => savePrefs({ tz })} list={zones.map((z) => [z, z.replace(/_/g, ' ')])} /></Row>
    <Row t={L('لما أفتح البرنامج', 'When the app opens')}><Pick v={p.start || 'home'} set={(start) => savePrefs({ start })} list={[['home', L('الرئيسية', 'Home')], ['last', L('آخر صفحة فتحتها', 'The last page I opened')]]} /></Row>
    <Row t={L('اخفي إني فتحت الصفحات', 'Hide my page views')} d={L('اسمك مش هيظهر في إحصائيات الصفحات.', 'Your name does not show in page analytics.')}><Sw on={!!p.hideViews} set={(hideViews) => savePrefs({ hideViews })} /></Row></>
}
function Notif() {
  const p = S.me.prefs, ok = 'Notification' in window ? Notification.permission : 'denied'
  const [, re] = useState(0)
  return <><H sub={L('المنشنات والردود والتذكيرات دايما بتوصل في الوارد.', 'Mentions, replies and reminders always reach your inbox.')}>{L('الإشعارات', 'Notifications')}</H>
    <Row t={L('إشعارات على الجهاز', 'Notifications on this device')} d={ok === 'denied' ? L('المتصفح قافلها. افتحها من إعدادات المتصفح للموقع ده.', 'Your browser blocks them. Allow them in the browser settings for this site.') : L('طول ما البرنامج مفتوح في المتصفح.', 'While the app is open in your browser.')}><Sw on={!!p.desk && ok === 'granted'} off={ok === 'denied'} set={async (v) => { if (v && ok !== 'granted') await Notification.requestPermission(); savePrefs({ desk: v }); re((n) => n + 1) }} /></Row>
    <Row t={L('صوت مع الإشعار', 'Sound')}><Sw on={!!p.sound} set={(sound) => savePrefs({ sound })} /></Row></>
}

function Link() {
  const [l, setL] = useState<any[] | null>(null), [made, setMade] = useState<string | null>(null)
  const load = () => call('token.list', { ws: S.ws.id }).then(setL).catch(oops)
  useEffect(() => { load() }, [])
  return <><H>{L('الربط ومفاتيح الوصول', 'Connections and keys')}</H>
    {S.pub?.tasks && <Row t="DigiTell Tasks" d={S.me.prefs.tasks ? L('متوصل. تقدر تجيب تاسكات جوه الصفحات وتعمل تاسك من أي سطر.', 'Connected. You can show tasks in pages and make a task from any line.') : L('حط مفتاحك من Tasks: صفحتك الشخصية، وصول للبرامج التانية.', 'Add your key from Tasks: your profile, access for other programs.')}>{S.me.prefs.tasks ? <button className="btn sm" onClick={async () => { await tryIt(call('tasks.key', {})); S.me.prefs.tasks = false; bump('me') }}>{L('افصل', 'Disconnect')}</button> : <button className="btn sm main" onClick={async () => { const k = await askText({ title: L('مفتاح DigiTell Tasks', 'DigiTell Tasks key'), place: 'tk_…', yes: L('وصّل', 'Connect') }); if (k && await tryIt(call('tasks.key', { key: k }))) { S.me.prefs.tasks = true; bump('me'); toast(L('اتوصل', 'Connected')) } }}>{L('وصّل', 'Connect')}</button>}</Row>}
    {!isGuest() && <><h3>{L('مفاتيح للبرامج التانية (API و MCP)', 'Keys for other programs (API and MCP)')}</h3>
      <p className="mut">{L('المفتاح بيدي البرنامج نفس صلاحياتك في مساحة العمل دي. لـ Claude أو ChatGPT استخدم عنوان الـMCP ده:', 'A key gives a program the same access as you in this workspace. For Claude or ChatGPT use this MCP address:')}</p>
      <div className="codeline"><code className="ltr">{location.origin}/mcp</code><Ib tip={L('انسخ', 'Copy')} onClick={() => copyText(location.origin + '/mcp').then(() => toast(L('اتنسخ', 'Copied')))}><Copy size={15} /></Ib></div>
      {made && <div className="made"><p>{L('انسخ المفتاح دلوقتي، مش هيظهر تاني:', 'Copy the key now. It will not be shown again:')}</p><div className="codeline"><code className="ltr">{made}</code><Ib tip={L('انسخ', 'Copy')} onClick={() => copyText(made).then(() => toast(L('اتنسخ', 'Copied')))}><Copy size={15} /></Ib></div></div>}
      {!l ? <Loading /> : l.map((t) => <Row key={t.id} t={t.name} d={<>{t.scope === 'read' ? L('قراءة بس', 'Read only') : L('قراءة وتعديل', 'Read and write')} · {t.used ? L('آخر استخدام ', 'last used ') + ago(t.used) : L('لسه ما استخدمش', 'never used')}</>}><button className="btn sm red" onClick={async () => { if (await ask({ title: L(`تلغي مفتاح "${t.name}"؟`, `Revoke "${t.name}"?`), text: L('أي برنامج بيستخدمه هيقف فورا.', 'Any program using it stops working right away.'), yes: L('الغيه', 'Revoke'), danger: true })) { await tryIt(call('token.drop', { id: t.id })); load() } }}>{L('الغيه', 'Revoke')}</button></Row>)}
      <button className="btn sm" onClick={(e) => menu(e.currentTarget, [['write', L('قراءة وتعديل', 'Read and write')], ['read', L('قراءة بس', 'Read only')]].map(([scope, t]): Item => ({ text: t, f: async () => { const name = await askText({ title: L('اسم المفتاح', 'Key name'), place: L('مثلا: n8n', 'For example: n8n'), yes: L('اعمله', 'Create') }); if (!name) return; const r = await tryIt(call('token.new', { ws: S.ws.id, name, scope })); if (r) { setMade(r.token); load() } } })))}><Plus size={15} />{L('مفتاح جديد', 'New key')}</button></>}
  </>
}

function Ws() {
  return <><H>{L('مساحة العمل', 'Workspace')}</H>
    <div className="row" style={{ gap: 14 }}><button className="ib big xl" onClick={(e) => pickIcon(e.currentTarget, (icon) => { wsSet({ icon }) })}>{S.ws.icon ? <PIcon icon={S.ws.icon} s={32} /> : <Building2 size={26} />}</button><label className="fld sp"><span>{L('الاسم', 'Name')}</span><input className="inp" dir="auto" defaultValue={S.ws.name} onBlur={(e) => e.target.value.trim() && e.target.value !== S.ws.name && wsSet({ name: e.target.value })} /></label></div>
    <Row t={L('لغة الأسماء الجاهزة', 'Language for ready-made names')} d={L('زي "نسخة من" وأسماء الأعمدة الجديدة.', 'Such as copies of pages and new columns.')}><Pick v={S.ws.settings.lang || 'ar'} set={(v) => wsSet({ settings: { lang: v } })} list={[['ar', 'العربية'], ['en', 'English']]} /></Row>
    <Row t={L('امسح المهملات لوحدها بعد', 'Empty the trash after')}><Pick v={S.ws.settings.trashDays || 0} set={(v) => wsSet({ settings: { trashDays: +v || null } })} list={[[0, L('ماتمسحش لوحدها', 'Never')], [30, L('30 يوم', '30 days')], [90, L('90 يوم', '90 days')], [365, L('سنة', 'One year')]]} /></Row>
    <Row t={L('تصدير مساحة العمل كلها', 'Export the whole workspace')} d={L('كل الصفحات والجداول والملفات اللي تقدر تشوفها، في ملف ZIP واحد.', 'Every page, database and file you can see, in one ZIP.')}><button className="btn sm" onClick={(e) => menu(e.currentTarget, [['html', 'HTML'], ['md', 'Markdown + CSV']].map(([k, t]): Item => ({ text: t, icon: <Download />, f: () => { location.href = `/api/export?ws=${S.ws.id}&as=${k}` } })))}><Download size={15} />{L('صدّر', 'Export')}</button></Row>
    <Row t={L('اخرج من مساحة العمل', 'Leave workspace')}><button className="btn sm red" onClick={async () => { if (await ask({ title: L(`تخرج من "${S.ws.name}"؟`, `Leave "${S.ws.name}"?`), text: L('مش هتقدر تشوف صفحاتها إلا لو حد دعاك تاني.', 'You lose access to its pages unless someone invites you again.'), yes: L('اخرج', 'Leave'), danger: true }) && await tryIt(call('ws.leave', { ws: S.ws.id }))) location.href = '/' }}>{L('اخرج', 'Leave')}</button></Row></>
}

export function InviteForm({ close, done }: { close: () => void; done?: () => void }) {
  const [v, setV] = useState(''), [role, setRole] = useState('member'), [out, setOut] = useState<any[] | null>(null), [busy, setBusy] = useState(false), [link, setLink] = useState('')
  const mails = v.split(/[\s,;،]+/).filter((x) => /@/.test(x))
  const copy = (t: string) => copyText(t).then(() => toast(L('لينك الدعوة اتنسخ', 'Invitation link copied')))
  return <div className="ask"><h3>{L('ادعي ناس', 'Invite people')}</h3>
    {out ? <>{out.map((o) => <div className="set-row" key={o.email}><span className="ltr ell">{o.email}</span>{o.already ? <small className="dim">{L('موجود بالفعل', 'Already here')}</small> : o.ok ? <small className="dim">{L('اتضاف', 'Added')}</small> : <button className="btn sm" onClick={() => copy(o.link)}><Copy size={14} />{o.sent ? L('اتبعت، انسخ اللينك', 'Sent. Copy link') : L('انسخ لينك الدعوة', 'Copy invitation link')}</button>}</div>)}{out.some((o) => o.link && !o.sent) && <p>{L('الإيميل مش متظبط لسه، فابعت لكل واحد اللينك بتاعه.', 'Email is not set up yet, so send each person their own link.')}</p>}<div className="row end"><button className="btn main" onClick={close}>{L('تمام', 'Done')}</button></div></>
      : <><textarea className="inp" autoFocus rows={3} dir="ltr" placeholder={L('إيميلات، بينهم مسافة أو فاصلة', 'Emails, separated by spaces or commas')} value={v} onChange={(e) => setV(e.target.value)} />
        <div className="set-row"><span>{L('هيدخلوا كـ', 'They join as')}</span><Pick v={role} set={setRole} list={[['member', roleName('member')], ...(isAdmin() ? [['admin', roleName('admin')] as [string, string]] : []), ['guest', roleName('guest')]]} /></div>
        <div className="row"><button className="btn ghost sm" onClick={async () => { const r = link ? { link } : await tryIt(call('member.invite', { ws: S.ws.id, link: true, role })); if (r) { setLink(r.link); copy(r.link) } }}><Link2 size={15} />{L('انسخ لينك لأي حد (7 أيام)', 'Copy a link for anyone (7 days)')}</button><span className="sp" /><button className="btn main" disabled={!mails.length || busy} onClick={async () => { setBusy(true); const r = await tryIt(call('member.invite', { ws: S.ws.id, emails: mails, role })); setBusy(false); if (r) { setOut(r.sent); done?.() } }}>{L('ابعت', 'Invite')}</button></div></>}
  </div>
}
function PeopleTab() {
  const [d, setD] = useState<any>(null), [q, setQ] = useState(''), [t, setT] = useState<'p' | 'g' | 'gr' | 'i'>('p')
  useT('team')
  const load = () => call('member.list', { ws: S.ws.id }).then(setD).catch(oops)
  useEffect(() => { load() }, [S.people.size])
  if (!d) return <Loading />
  const adm = isAdmin()
  const list = d.people.filter((p: any) => (t === 'g') === (p.role === 'guest') && (p.name + p.email).toLowerCase().includes(q.toLowerCase()))
  const role = async (id: string, r: string | null) => { const x = await tryIt(call('member.role', { ws: S.ws.id, id, role: r })); if (x) setD({ ...d, people: x.people }) }
  return <><div className="row"><H>{L('الناس والمجموعات', 'People and groups')}</H><span className="sp" />{(adm || S.ws.settings.membersInvite !== false) && <button className="btn main sm" onClick={() => modal((c) => <InviteForm close={c} done={load} />, { cls: 'small' })}><UserPlus size={15} />{L('ادعي', 'Invite')}</button>}</div>
    <div className="row wrap"><Seg value={t} set={setT} list={[['p', L('الأعضاء', 'Members')], ['g', L('الضيوف', 'Guests')], ['gr', L('المجموعات', 'Groups')], ...(adm ? [['i', L('دعوات مستنية', 'Pending')] as [any, any]] : [])]} /><span className="sp" />{(t === 'p' || t === 'g') && <div className="msearch" style={{ maxWidth: 220, margin: 0, height: 32 }}><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('ابحث', 'Search')} /></div>}</div>
    {(t === 'p' || t === 'g') && <div className="plist">{list.map((p: any) => <div className="who" key={p.id}><Face p={p} s={34} tip={false} /><div className="sp"><b dir="auto">{p.name}{p.id === S.me.id && <small className="dim" style={{ display: 'inline' }}> {L('(أنت)', '(you)')}</small>}</b><small className="ltr">{p.email}</small></div><small className="dim hide-s">{p.seen ? ago(p.seen) : ''}</small>
      <button className="btn sm ghost" disabled={!adm} onClick={(e) => menu(e.currentTarget, [...(['owner', 'admin', 'member', 'guest'] as const).map((r): Item => ({ text: roleName(r), desc: { owner: L('كل الصلاحيات والإعدادات', 'Everything, including security'), admin: L('يدير الناس والإعدادات', 'Manages people and settings'), member: L('يعمل صفحات ويدخل الفرق', 'Makes pages and joins teamspaces'), guest: L('يشوف بس اللي اتشارك معاه', 'Sees only what is shared with them') }[r], on: p.role === r, off: (r === 'owner' || p.role === 'owner') && S.ws.role !== 'owner', f: () => { role(p.id, r) } })), { sep: true }, { text: L('شيله من مساحة العمل', 'Remove from workspace'), danger: true, icon: <Trash2 />, f: async () => { if (await ask({ title: L(`تشيل ${p.name}؟`, `Remove ${p.name}?`), text: L('صفحاته المشتركة هتفضل موجودة.', 'Their shared pages stay.'), yes: L('شيله', 'Remove'), danger: true })) role(p.id, null) } }], { w: 280 })}>{roleName(p.role)}</button></div>)}{!list.length && <p className="mut pad">{L('مفيش حد هنا.', 'No one here.')}</p>}</div>}
    {t === 'gr' && <><p className="mut">{L('المجموعة بتخليك تشارك صفحة أو فريق مع ناس كتير مرة واحدة.', 'A group lets you share a page or teamspace with many people at once.')}</p>{S.groups.map((g) => <div className="who" key={g.id}><button className="ib big" disabled={!adm} onClick={(e) => pickIcon(e.currentTarget, (icon) => { tryIt(call('group.set', { ws: S.ws.id, id: g.id, icon })) })}>{g.icon ? <PIcon icon={g.icon} s={20} /> : <Users size={18} />}</button><div className="sp">{adm ? <Edit value={g.name} set={(name) => { tryIt(call('group.set', { ws: S.ws.id, id: g.id, name })) }} /> : <b>{g.name}</b>}<small className="dim">{count(g.users.length, ['شخص واحد', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])}</small></div>{adm && <><button className="btn sm" onClick={(e) => pop(e.currentTarget, (c) => <PeoplePick value={g.users} close={c} set={(users) => { g.users = users; tryIt(call('group.set', { ws: S.ws.id, id: g.id, users })) }} />, { w: 290 })}>{L('الأعضاء', 'Members')}</button><Ib tip={L('امسح المجموعة', 'Delete group')} onClick={async () => { if (await ask({ title: L(`تمسح مجموعة "${g.name}"؟`, `Delete "${g.name}"?`), yes: L('امسح', 'Delete'), danger: true })) tryIt(call('group.drop', { ws: S.ws.id, id: g.id })) }}><Trash2 size={15} /></Ib></>}</div>)}{adm && <button className="btn sm" onClick={async () => { const n = await askText({ title: L('اسم المجموعة', 'Group name') }); if (n?.trim()) tryIt(call('group.set', { ws: S.ws.id, name: n, users: [S.me.id] })) }}><Plus size={15} />{L('مجموعة جديدة', 'New group')}</button>}</>}
    {t === 'i' && <div className="plist">{d.invites.map((i: any) => <div className="who" key={i.id}><span className="tile round"><Mail size={15} /></span><div className="sp"><b className="ltr">{i.email || L('لينك مفتوح', 'Open link')}</b><small>{roleName(i.role)}{i.page ? ' · ' + (i.page.title || UNTITLED()) : ''} · {L('بينتهي', 'expires')} {when(i.until)}</small></div><button className="btn sm red" onClick={async () => { await tryIt(call('member.uninvite', { ws: S.ws.id, id: i.id })); load() }}>{L('الغيها', 'Cancel')}</button></div>)}{!d.invites.length && <p className="mut pad">{L('مفيش دعوات مستنية.', 'No pending invitations.')}</p>}</div>}
  </>
}
function Sites() {
  const [l, setL] = useState<any[] | null>(null)
  useEffect(() => { call('site.list', { ws: S.ws.id }).then(setL).catch(oops) }, [])
  return <><H sub={L('أي حد معاه اللينك يقدر يفتح الصفحات دي من غير حساب.', 'Anyone with the link can open these pages without an account.')}>{L('المنشور على الويب', 'Published pages')}</H>{!l ? <Loading /> : !l.length ? <p className="mut">{L('مفيش صفحات منشورة. انشر أي صفحة من زرار مشاركة، تاب النشر.', 'No published pages. Publish any page from Share, Publish.')}</p> : l.map((p) => <Row key={p.id} t={<button className="row" onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} s={18} />{p.title || UNTITLED()}</button>} d={<a className="ltr lnk" href={'/s/' + p.pub.slug} target="_blank" rel="noreferrer">/s/{p.pub.slug}</a>}><small className="dim num">{count(p.views, ['زيارة', 'زيارتين', 'زيارات', 'زيارة'], ['view', 'views'])}</small></Row>)}</>
}
function Emoji() {
  const add = async () => { const fs = await pickFiles('image/*', true); for (const f of fs) { const r = await tryIt(upload(f, { ws: S.ws.id })); if (r) await tryIt(call('emoji.set', { ws: S.ws.id, src: r.url, name: f.name.replace(/\.\w+$/, '') })) } }
  return <><div className="row"><H sub={L('لوجوهات وصور صغيرة تستخدمها أيقونة لأي صفحة، أو جوه الكلام بعلامة :', 'Logos and small pictures to use as page icons, or in text by typing :')}>{L('إيموجي الفريق', 'Custom emoji')}</H><span className="sp" /><button className="btn main sm" onClick={add}><Plus size={15} />{L('ضيف', 'Add')}</button></div><div className="emos">{S.emojis.map((e) => <div key={e.id}><img src={e.src} alt="" /><span className="ell">{e.name}</span><Ib className="s" tip={L('امسح', 'Delete')} onClick={() => tryIt(call('emoji.drop', { id: e.id }))}><X size={13} /></Ib></div>)}</div></>
}
function Safe() {
  const s = S.ws.settings
  const set = (settings: any) => { wsSet({ settings }) }
  return <><H>{L('الأمان', 'Security')}</H>
    <Row t={L('اقفل النشر على الويب واللينكات المفتوحة', 'Turn off publishing and public links')} d={L('محدش يقدر يفتح صفحة من غير حساب.', 'No page can be opened without an account.')}><Sw on={!!s.noPublic} set={(noPublic) => set({ noPublic })} /></Row>
    <Row t={L('اقفل إضافة الضيوف', 'Turn off guests')} d={L('المديرين بس يقدروا يشاركوا صفحة مع حد من بره.', 'Only admins can share a page with someone outside.')}><Sw on={!!s.noGuests} set={(noGuests) => set({ noGuests })} /></Row>
    <Row t={L('اقفل التصدير', 'Turn off export')}><Sw on={!!s.noExport} set={(noExport) => set({ noExport })} /></Row>
    <Row t={L('اقفل نسخ الصفحات لمساحة عمل تانية', 'Turn off copying pages to other workspaces')}><Sw on={!!s.noCopyOut} set={(noCopyOut) => set({ noCopyOut })} /></Row>
    <Row t={L('الأعضاء يقدروا يدعوا ناس', 'Members can invite people')}><Sw on={s.membersInvite !== false} set={(membersInvite) => set({ membersInvite })} /></Row>
    {S.ws.role === 'owner' && <Row t={L('دومينات الشركة', 'Company email domains')} d={L('اللي إيميله من الدومينات دي بس يقدر يدخل بلينك مفتوح أو بالدخول الموحد.', 'Only these domains can join with an open link or single sign-on.')}><input className="inp sm" style={{ width: 210 }} dir="ltr" placeholder="digi-tell.co" defaultValue={(s.domains || []).join(', ')} onBlur={(e) => { const d = e.target.value.toLowerCase().split(/[\s,]+/).filter((x) => /\./.test(x)); if (d.join() !== (s.domains || []).join()) set({ domains: d.length ? d : null }) }} /></Row>}</>
}
const useForm = (init: any) => { const [v, setV] = useState<any>(init || {}); return [v, (k: string) => (e: any) => setV((o: any) => ({ ...o, [k]: e?.target ? e.target.value : e }))] as const }
const F = ({ t, ...p }: any) => <label className="fld"><span>{t}</span><input className="inp" dir="ltr" {...p} /></label>
function Sso() {
  const [v, on] = useForm(S.ws.settings.sso)
  if (S.ws.role !== 'owner') return <><H>{L('الدخول الموحد', 'Single sign-on')}</H><p className="mut">{L('مالك مساحة العمل بس يقدر يغيره.', 'Only the workspace owner can change this.')}</p></>
  return <><H sub={L('الفريق يدخل بحسابات الشركة: Google Workspace أو Microsoft Entra أو Okta أو أي نظام OpenID Connect.', 'People sign in with company accounts: Google Workspace, Microsoft Entra, Okta or any OpenID Connect provider.')}>{L('الدخول الموحد', 'Single sign-on')}</H>
    <Row t={L('شغّال', 'On')}><Sw on={!!v.on} set={on('on')} /></Row><F t="Issuer" placeholder="https://accounts.google.com" value={v.issuer || ''} onChange={on('issuer')} /><F t="Client ID" value={v.id || ''} onChange={on('id')} /><F t="Client secret" type="password" value={v.secret || ''} onChange={on('secret')} />
    <div className="fld"><span>{L('عنوان الرجوع اللي تحطه عندهم', 'Redirect address to register there')}</span><div className="codeline"><code className="ltr">{location.origin}/api/sso/back</code></div></div>
    <div className="row end"><button className="btn main" onClick={async () => { if (await wsSet({ settings: { sso: v } })) toast(L('اتحفظ', 'Saved')) }}>{L('حفظ', 'Save')}</button></div></>
}
function MailTab() {
  const [v, on] = useForm(S.ws.settings.smtp || { port: 587 })
  return <><H sub={L('عشان الدعوات والأتمتة تتبعت بالإيميل.', 'So invitations and automations can send email.')}>{L('الإيميل', 'Email')}</H><div className="grid2"><F t={L('السيرفر', 'Server')} placeholder="smtp.example.com" value={v.host || ''} onChange={on('host')} /><F t={L('المنفذ', 'Port')} type="number" value={v.port || ''} onChange={on('port')} /><F t={L('اسم المستخدم', 'User name')} autoComplete="off" value={v.user || ''} onChange={on('user')} /><F t={L('الباسورد', 'Password')} type="password" autoComplete="new-password" value={v.pass || ''} onChange={on('pass')} /></div><F t={L('من عنوان', 'From address')} placeholder="docs@example.com" value={v.from || ''} onChange={on('from')} /><div className="row end">{S.ws.settings.smtp && <button className="btn red" onClick={() => wsSet({ settings: { smtp: null } })}>{L('شيله', 'Remove')}</button>}<button className="btn main" disabled={!v.host || !v.from} onClick={async () => { if (await wsSet({ settings: { smtp: { ...v, port: +v.port || 587 } } })) toast(L('اتحفظ', 'Saved')) }}>{L('حفظ', 'Save')}</button></div></>
}
function AiTab() {
  const a = S.ws.settings.ai || {}
  const [key, setKey] = useState(a.key || '')
  return <><H sub={L('يكتب ويلخص ويترجم ويملا أعمدة الجداول، ويرد من صفحات الفريق اللي السائل يقدر يشوفها بس. بيشتغل بمفتاح Claude API بتاع الشركة، والتكلفة على حسابكم هناك.', 'Writes, summarises, translates and fills database columns, and answers from pages the person asking can see. It uses your company’s own Claude API key and is billed there.')}>{L('المساعد الذكي', 'AI assistant')}</H>
    <Row t={L('شغّال', 'On')}><Sw on={!!a.on} set={(v) => wsSet({ settings: { ai: { ...a, on: v } } })} /></Row><F t="Claude API key" type="password" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e: any) => setKey(e.target.value)} />
    <div className="row end"><button className="btn main" disabled={!key || key === a.key} onClick={async () => { if (await wsSet({ settings: { ai: { ...a, key, on: true } } })) toast(L('اتحفظ', 'Saved')) }}>{L('حفظ', 'Save')}</button></div></>
}
function Stats() {
  const [days, setDays] = useState(28), [d, setD] = useState<any>(null)
  useEffect(() => { call('ws.stats', { ws: S.ws.id, days }).then(setD).catch(oops) }, [days])
  if (!d) return <Loading />
  const max = Math.max(1, ...d.days.map((x: any) => x.views))
  const all = Array.from({ length: days }, (_, i) => { const k = new Date(Date.now() - (days - 1 - i) * 864e5).toISOString().slice(0, 10); return d.days.find((x: any) => x.d === k) || { d: k, views: 0, uniq: 0 } })
  return <><div className="row"><H>{L('الإحصائيات', 'Analytics')}</H><span className="sp" /><Pick v={days} set={(v) => setDays(+v)} list={[[7, L('7 أيام', '7 days')], [28, L('28 يوم', '28 days')], [90, L('90 يوم', '90 days')]]} /></div>
    <div className="tiles">{[[L('الصفحات', 'Pages'), d.pages], [L('الجداول', 'Databases'), d.dbs], [L('صفوف الجداول', 'Database rows'), d.rows], [L('الملفات', 'Files'), size(d.files.size)]].map(([t, n]) => <div key={t}><small>{t}</small><b className="num">{typeof n === 'number' ? n.toLocaleString('en') : n}</b></div>)}</div>
    <h3>{L('فتح الصفحات كل يوم', 'Page views per day')}</h3><div className="bars" dir="ltr">{all.map((x) => <i key={x.d} style={{ height: Math.max(2, (x.views / max) * 100) + '%' }} data-tip={`${x.d}: ${x.views}`} className={x.views ? '' : 'z'} />)}</div>
    <h3>{L('أكتر الصفحات فتحا', 'Most viewed pages')}</h3><div className="mini-t">{d.top.slice(0, 12).map((p: any) => <button key={p.id} onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} kind={p.kind} s={17} /><span className="sp ell" dir="auto">{p.title || UNTITLED()}</span><span className="num dim">{count(p.u, ['شخص', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])}</span><b className="num">{p.n}</b></button>)}</div>
    <h3>{L('نشاط الفريق', 'People')}</h3><table className="mini-tb"><thead><tr><th>{L('الاسم', 'Name')}</th><th>{L('فتح', 'Views')}</th><th>{L('تعديلات', 'Edits')}</th><th>{L('صفحات جديدة', 'New pages')}</th><th>{L('آخر ظهور', 'Last seen')}</th></tr></thead><tbody>{d.people.sort((a: any, b: any) => b.views - a.views).map((p: any) => <tr key={p.u}><td><span className="row"><Face id={p.u} s={22} />{nameOf(p.u)}</span></td><td className="num">{p.views}</td><td className="num">{p.edits}</td><td className="num">{p.made}</td><td className="dim">{p.at ? ago(p.at) : ''}</td></tr>)}</tbody></table></>
}
const KN: Record<string, [string, string]> = {
  login: ['دخل البرنامج', 'signed in'], 'login.bad': ['محاولة دخول غلط', 'failed sign-in'], password: ['غيّر الباسورد', 'changed password'], 'user.new': ['حساب جديد', 'new account'], 'page.new': ['عمل صفحة', 'made a page'], 'page.trash': ['نقل صفحة للمهملات', 'moved a page to trash'], 'page.restore': ['رجّع صفحة', 'restored a page'], 'page.purge': ['مسح صفحة للأبد', 'deleted a page for good'], 'page.move': ['نقل صفحة', 'moved a page'], 'page.dup': ['نسخ صفحة', 'copied a page'], 'page.lock': ['قفل صفحة', 'locked a page'], 'page.unlock': ['فتح قفل صفحة', 'unlocked a page'], 'page.publish': ['نشر صفحة على الويب', 'published a page'], 'page.unpublish': ['وقف نشر صفحة', 'unpublished a page'], 'page.revert': ['رجّع نسخة قديمة', 'restored a version'], 'page.verify': ['وثّق صفحة', 'verified a page'], 'page.unverify': ['شال التوثيق', 'removed verification'], 'page.view': ['ضيف فتح صفحة', 'guest opened a page'], 'page.export': ['صدّر صفحة', 'exported a page'], 'share.set': ['غيّر صلاحيات صفحة', 'changed page access'], 'share.drop': ['شال صلاحية', 'removed access'], 'share.restrict': ['فصل صلاحيات صفحة', 'restricted a page'], 'share.invite': ['شارك صفحة بالإيميل', 'shared a page by email'],
  'member.invite': ['دعا ناس', 'invited people'], 'member.join': ['انضم', 'joined'], 'member.role': ['غيّر دور شخص', 'changed a role'], 'member.remove': ['شال شخص', 'removed a person'], 'member.leave': ['خرج من مساحة العمل', 'left the workspace'], 'invite.link': ['عمل لينك دعوة', 'made an invitation link'], 'group.set': ['عدّل مجموعة', 'changed a group'], 'group.drop': ['مسح مجموعة', 'deleted a group'], 'space.new': ['عمل فريق', 'made a teamspace'], 'space.set': ['عدّل فريق', 'changed a teamspace'], 'ws.set': ['غيّر الإعدادات', 'changed settings'], 'token.new': ['عمل مفتاح وصول', 'made an access key'],
}
export const auditText = (k: string) => (KN[k] ? L(...KN[k]) : k)
function Audit() {
  const [l, setL] = useState<any[] | null>(null), [u, setU] = useState<string[]>([]), [k, setK] = useState('')
  const load = (before?: number) => call('audit.list', { ws: S.ws.id, user: u[0], kind: k, before }).then((r) => setL((o) => (before && o ? [...o, ...r] : r))).catch(oops)
  useEffect(() => { setL(null); load() }, [u, k])
  const csv = async () => { const r = await tryIt(call('audit.list', { ws: S.ws.id, user: u[0], kind: k, n: 2000 })); if (!r) return; const q = (x: any) => '"' + String(x ?? '').replace(/"/g, '""') + '"'; const b = new Blob(['\ufeff' + [['time', 'person', 'action', 'page', 'ip', 'details'], ...r.map((x: any) => [new Date(x.ct).toISOString(), nameOf(x.user), x.kind, x.title, x.ip, JSON.stringify(x.data || {})])].map((x) => x.map(q).join(',')).join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'audit.csv'; a.click(); URL.revokeObjectURL(a.href) }
  return <><div className="row"><H>{L('سجل النشاط', 'Audit log')}</H><span className="sp" /><button className="btn sm" onClick={csv}><Download size={15} />CSV</button></div>
    <div className="row wrap"><button className={cx('chip', u.length && 'on')} onClick={(e) => pop(e.currentTarget, (c) => <PeoplePick one value={u} set={(x) => setU(x[0] === u[0] ? [] : x)} close={c} />, { w: 280 })}>{u.length ? nameOf(u[0]) : L('كل الناس', 'Everyone')}</button><Seg value={k} set={setK} list={[['', L('الكل', 'All')], ['page', L('الصفحات', 'Pages')], ['share', L('المشاركة', 'Sharing')], ['member', L('الناس', 'People')], ['login', L('الدخول', 'Sign-ins')]]} /></div>
    {!l ? <Loading /> : <table className="mini-tb"><tbody>{l.map((x) => <tr key={x.id}><td className="dim num" style={{ whiteSpace: 'nowrap' }}>{when(x.ct)}</td><td><span className="row"><Face id={x.user} s={20} /><span className="ell">{x.user ? nameOf(x.user) : x.data?.mail || ''}</span></span></td><td>{auditText(x.kind)}</td><td className="ell" style={{ maxWidth: 200 }} dir="auto">{x.page ? <button className="lnk" onClick={(e) => openPage(x.page, e)}>{x.title || x.data?.title || UNTITLED()}</button> : x.data?.name || ''}</td><td className="dim ltr num">{x.ip}</td></tr>)}</tbody></table>}
    {!!l && l.length % 100 === 0 && !!l.length && <button className="btn wide" onClick={() => load(l[l.length - 1].id)}>{L('هات الأقدم', 'Show older')}</button>}</>
}
export { Check, copyLink, urlOf, drag, boot, people }
