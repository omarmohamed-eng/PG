// The settings window: a person's own account, and the workspace for its admins.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Bell, Bot, Building2, ChartNoAxesColumn, Copy, DatabaseBackup, Download, Globe, KeyRound, Link2, Mail, Paintbrush, Plug, Plus, Search, Shield, Smile, Trash2, Upload, User, UserPlus, Users, X, Monitor } from 'lucide-react'
import { ApiError, call, copyText, pickFiles, upload } from './api.ts'
import { ago, count, errText, L, lang, setLang, size, when } from './i18n.ts'
import { bump, isAdmin, isGuest, nameOf, oops, refOf, S, savePrefs, setLocal, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, askText, cx, Edit, Face, Ib, Loading, menu, modal, people, PIcon, pop, Seg, Spin, Sw, type Item } from './ui.tsx'
import { accentOf, pageStart, startPath, type Brand as BrandSet, type PageStart, type TextSize } from '../../shared/custom.ts'
import { firstLook, look, ownAcc, setLook, type Look, type Mode } from './look.ts'
import { openPage } from './route.ts'
import { PagePick, PeoplePick, pickIcon, Swatches } from './pickers.tsx'
import { exportWin } from './export.tsx'
import { Daily, DAYS } from './daily.tsx'
import { Links } from './links.tsx'
import { feedName } from './feedkinds.tsx'
import { HOUSE } from './auth.tsx'

let shut: (() => void) | null = null
export function openSettings(tab?: string) { if (shut) shut(); shut = modal((close) => <SettingsWin close={close} first={tab} />, { cls: 'settings tall', onClose: () => { shut = null } }) }
export const Row = ({ t, d, children }: { t: ReactNode; d?: ReactNode; children?: ReactNode }) => <div className="st-row"><div className="sp"><div>{t}</div>{d && <small>{d}</small>}</div>{children}</div>
export const H = ({ children, sub }: { children: ReactNode; sub?: ReactNode }) => <div className="st-h"><h2>{children}</h2>{sub && <p>{sub}</p>}</div>
const Pick = ({ v, list, set, off }: { v: any; list: [any, string][]; set: (v: any) => void; off?: boolean }) => <select className="sel" disabled={off} value={v} onChange={(e) => set(e.target.value)}>{list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
export const wsSet = async (p: any) => { const w = await tryIt(call('ws.set', { id: S.ws.id, ...p })); if (w) { S.ws = { ...S.ws, ...w, role: S.ws.role }; bump('me', 'team') } return w }
export const roleName = (r?: string) => ({ owner: L('مالك', 'Owner'), admin: L('مدير', 'Admin'), member: L('عضو', 'Member'), guest: L('ضيف', 'Guest') } as any)[r || ''] || ''

const AiTab = lazy(() => import('./aitab.tsx'))
const CalList = lazy(() => import('./callink.tsx').then((m) => ({ default: m.CalList })))
type Tab = [id: string, icon: any, ar: string, en: string, who?: 'admin' | 'boss']
const MINE: Tab[] = [['me', User, 'حسابي', 'My account'], ['prefs', Paintbrush, 'الشكل والتفضيلات', 'Appearance'], ['notif', Bell, 'الإشعارات', 'Notifications'], ['link', Plug, 'الربط مع البرامج', 'Connections']]
const WS: Tab[] = [['ws', Building2, 'عام', 'General', 'admin'], ['people', Users, 'الناس والمجموعات', 'People and groups'], ['sites', Globe, 'المنشور على الويب', 'Published pages'], ['emoji', Smile, 'إيموجي الفريق', 'Custom emoji'], ['safe', Shield, 'الأمان', 'Security', 'admin'], ['sso', KeyRound, 'الدخول الموحد', 'Single sign-on', 'boss'], ['mail', Mail, 'الإيميل', 'Email', 'admin'], ['ai', Bot, 'المساعد الذكي', 'AI assistant', 'admin'], ['stats', ChartNoAxesColumn, 'الإحصائيات', 'Analytics', 'admin'], ['audit', Activity, 'سجل النشاط', 'Audit log', 'admin'], ['copies', DatabaseBackup, 'النسخ الاحتياطية', 'Backups', 'boss']]
function SettingsWin({ close, first }: { close: () => void; first?: string }) {
  const [t, setT] = useState(first || 'me')
  useT('me'); useT('team')
  const ws = isGuest() ? [] : WS.filter((x) => !x[4] || (x[4] === 'boss' ? S.ws.main && S.ws.role === 'owner' : isAdmin()))
  const cur = [...MINE, ...ws].some((x) => x[0] === t) ? t : 'me'
  const tabs = useRef<HTMLElement>(null)
  useEffect(() => { tabs.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [cur])
  const item = ([k, I, ar, en]: Tab) => <button key={k} className={cx('s-nav', cur === k && 'on')} onClick={() => setT(k)}><I /><span>{L(ar, en)}</span></button>
  const V = { me: Me, prefs: Prefs, notif: Notif, link: Links, ws: Ws, people: PeopleTab, sites: Sites, emoji: Emoji, safe: Safe, sso: Sso, mail: MailTab, ai: AiTab, stats: Stats, audit: Audit, copies: Copies }[cur] as () => ReactNode
  return <div className="st"><aside ref={tabs}><h6>{L('حسابي', 'Account')}</h6>{MINE.map(item)}{!!ws.length && <h6><bdi>{S.ws.name}</bdi></h6>}{ws.map(item)}</aside><main key={cur}><Ib className="st-x" tip={L('إغلاق', 'Close')} onClick={close}><X size={19} /></Ib><Suspense fallback={<Loading />}><V /></Suspense></main></div>
}

function Me() {
  const [ses, setSes] = useState<any[] | null>(null), [every, setEvery] = useState(false)
  useEffect(() => { call('me.sessions').then(setSes).catch(() => {}) }, [])
  const save = async (p: any) => { const r = await tryIt(call('me.set', p)); if (r) { S.me = r.me; const o = S.people.get(S.me.id); if (o) S.people.set(S.me.id, { ...o, name: r.me.name, avatar: r.me.avatar, color: r.me.color }); bump('me', 'team', 'tree') } }
  const pic = async () => { const f = (await pickFiles('image/*'))[0]; if (!f) return; const b = await cropSquare(f); const r = await tryIt(upload(b, { ws: S.ws.id, name: 'photo.jpg' })); if (r) save({ avatar: r.url }) }
  return <><H>{L('حسابي', 'My account')}</H>
    <div className="row" style={{ gap: 18 }}><button className="st-pic" onClick={pic} aria-label={L('غيّر الصورة', 'Change photo')}><Face id={S.me.id} s={76} tip={false} /><span><Upload size={17} /></span></button><div className="sp"><label className="fld"><span>{L('الاسم', 'Name')}</span><input className="inp" dir="auto" defaultValue={S.me.name} onBlur={(e) => e.target.value.trim() && e.target.value !== S.me.name && save({ name: e.target.value })} /></label>{S.me.avatar && <button className="lnk" style={{ marginTop: 7, fontSize: 13 }} onClick={() => save({ avatar: null })}>{L('شيل الصورة', 'Remove photo')}</button>}</div></div>
    <Row t={L('الإيميل', 'Email')} d={<span className="ltr">{S.me.email}</span>} />
    <Row t={L('الباسورد', 'Password')} d={S.me.hasPass ? L('عندك باسورد خاص بالبرنامج.', 'You have a password for this app.') : S.pub?.company ? L(`بتدخل بباسورد ${HOUSE[S.pub.company]}. تقدر تحط باسورد خاص هنا كمان.`, `You sign in with your ${HOUSE[S.pub.company]} password. You can also set one just for this app.`) : L('لسه ماحطتش باسورد هنا.', 'You have not set a password here yet.')}><button className="btn sm" onClick={() => modal((c) => <PassForm close={c} />, { cls: 'small' })}>{S.me.hasPass ? L('غيّره', 'Change') : L('حط باسورد', 'Set password')}</button></Row>
    <h3>{L('الأجهزة اللي داخلة بحسابك', 'Devices signed in')}</h3>
    {!ses ? <Loading /> : (every ? ses : ses.slice(0, 4)).map((s) => <Row key={s.id} t={<span className="row"><Monitor size={16} className="dim" />{device(s.ua)}</span>} d={<><span className="ltr">{s.ip}</span> · {s.me ? L('الجهاز ده', 'This device') : ago(s.seen)}</>}>{!s.me && <button className="btn sm" onClick={async () => { await tryIt(call('me.signout', { id: s.id })); setSes(ses.filter((x) => x !== s)) }}>{L('اخرج منه', 'Sign out')}</button>}</Row>)}
    {!!ses && ses.length > 1 && <div className="row wrap" style={{ marginTop: 12 }}>{!every && ses.length > 4 && <button className="btn sm" onClick={() => setEvery(true)}>{L(`اعرض الكل (${ses.length})`, `Show all (${ses.length})`)}</button>}<button className="btn sm red" onClick={async () => { await tryIt(call('me.signout', {})); setSes(ses.filter((s) => s.me)) }}>{L('اخرج من كل الأجهزة التانية', 'Sign out everywhere else')}</button></div>}
  </>
}
const device = (ua = '') => [/(Edg|OPR|Chrome|Firefox|Safari)/.exec(ua)?.[1]?.replace('Edg', 'Edge').replace('OPR', 'Opera') || L('متصفح', 'Browser'), /Windows|Android|iPhone|iPad|Mac OS|Linux/.exec(ua)?.[0]?.replace('Mac OS', 'Mac')].filter(Boolean).join(' · ')
async function cropSquare(f: File): Promise<Blob> { try { const b = await createImageBitmap(f); const s = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 320; c.getContext('2d')!.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 320, 320); return await new Promise((ok) => c.toBlob((x) => ok(x || f), 'image/jpeg', 0.88)) } catch { return f } }
function PassForm({ close }: { close: () => void }) {
  const [o, setO] = useState(''), [p, setP] = useState(''), [err, setErr] = useState('')
  return <form className="ask" onSubmit={async (e) => { e.preventDefault(); try { await call('me.password', { old: o, password: p }); S.me.hasPass = true; bump('me'); toast(L('الباسورد اتغير', 'Password changed')); close() } catch (x) { setErr(x instanceof ApiError ? x.message : String(x)) } }}><h3>{L('الباسورد', 'Password')}</h3>{S.me.hasPass && <input className="inp" type="password" required autoFocus dir="ltr" autoComplete="current-password" placeholder={L('الباسورد الحالي', 'Current password')} value={o} onChange={(e) => setO(e.target.value)} />}<input className="inp" type="password" required minLength={8} dir="ltr" autoComplete="new-password" placeholder={L('الجديد، 8 حروف على الأقل', 'New password, at least 8 characters')} value={p} onChange={(e) => setP(e.target.value)} />{err && <p className="err">{err}</p>}<div className="row end"><button type="button" className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main">{L('حفظ', 'Save')}</button></div></form>
}

function Prefs() {
  useT('look'); useT('me')
  const p = S.me.prefs, fresh: PageStart = pageStart(p.page)
  const zones: string[] = (Intl as any).supportedValuesOf?.('timeZone') || ['Asia/Riyadh', 'Africa/Cairo', 'UTC']
  return <><H>{L('الشكل والتفضيلات', 'Appearance')}</H>
    <div className="looks">{([['dt', 'DigiTell'], ['classic', L('كلاسيك', 'Classic')]] as [Look, string][]).map(([k, t]) => <button key={k} className={cx('lk', look.look === k && 'on')} onClick={() => setLook({ look: k })}><span className={'lk-p ' + (k === 'classic' ? k : '')}><i /><u><b /><b /><b /></u></span>{t}</button>)}</div>
    <Row t={L('اللون', 'Colour')} d={L('الزراير واللينكات والحاجات المختارة، عندك إنت بس.', 'Buttons, links and chosen things, only for you.')}><Swatches value={ownAcc()} set={(acc) => setLook({ acc })} none={S.ws.settings.brand?.acc ? L('لون الشركة', 'Company’s') : L('الأصلي', 'Usual')} /></Row>
    <Row t={L('الإضاءة', 'Theme')}><Seg<Mode> value={look.mode} set={(mode) => setLook({ mode })} list={[['light', L('فاتح', 'Light')], ['dark', L('غامق', 'Dark')], ['auto', L('زي الجهاز', 'Match system')]]} /></Row>
    <Row t={L('حجم الكلام في الصفحات', 'Text size in pages')}><Seg<TextSize> value={look.text} set={(text) => setLook({ text })} list={[['s', L('صغير', 'Small')], ['m', L('عادي', 'Normal')], ['l', L('كبير', 'Large')], ['xl', L('أكبر', 'Larger')]]} /></Row>
    <Row t={L('تباين أعلى', 'High contrast')} d={L('نصوص وخطوط أوضح.', 'Stronger text and lines.')}><Sw on={look.high} set={(high) => setLook({ high })} /></Row>
    <h3>{L('القايمة والرئيسية', 'Sidebar and home')}</h3>
    <Row t={L('القايمة الجانبية', 'Sidebar')} d={L('رتّب الأقسام، واخفي اللي مش بتستخدمه.', 'Reorder its sections and hide what you do not use.')}><button className="btn sm" onClick={(e) => { const el = e.currentTarget; import('./arrange.tsx').then((m) => m.sidePop(el)).catch(oops) }}>{L('رتّبها', 'Customize')}</button></Row>
    <StartRow />
    <h3>{L('الصفحات الجديدة بتبدأ بـ', 'New pages start with')}</h3>
    <Row t={L('الخط', 'Font')}><Seg value={fresh.font || 'sans'} set={(font) => savePrefs({ page: pageStart({ ...fresh, font }) })} list={[['sans', L('عادي', 'Default')], ['serif', L('كتاب', 'Serif')], ['mono', L('كود', 'Mono')]]} /></Row>
    <Row t={L('خط أصغر', 'Small text')}><Sw on={!!fresh.small} set={(small) => savePrefs({ page: pageStart({ ...fresh, small }) })} /></Row>
    <Row t={L('عرض الشاشة كله', 'Full width')}><Sw on={!!fresh.full} set={(full) => savePrefs({ page: pageStart({ ...fresh, full }) })} /></Row>
    <h3>{L('اللغة والوقت', 'Language and time')}</h3>
    <Row t={L('اللغة', 'Language')}><Seg value={lang} set={(l) => { call('me.set', { prefs: { lang: l } }).finally(() => setLang(l)) }} list={[['ar', 'العربية'], ['en', 'English']]} /></Row>
    <Row t={L('أول يوم في الأسبوع', 'Start of the week')}><Pick v={p.weekStart ?? 0} set={(v) => savePrefs({ weekStart: +v })} list={[[6, L('السبت', 'Saturday')], [0, L('الأحد', 'Sunday')], [1, L('الاثنين', 'Monday')]]} /></Row>
    <Row t={L('المنطقة الزمنية', 'Time zone')} d={L('بتتحسب بيها التذكيرات و"النهارده".', 'Used for reminders and for "today".')}><Pick v={p.tz || Intl.DateTimeFormat().resolvedOptions().timeZone} set={(tz) => savePrefs({ tz })} list={zones.map((z) => [z, z.replace(/_/g, ' ')])} /></Row>
    <h3>{L('الخصوصية', 'Privacy')}</h3>
    <Row t={L('اخفي إني فتحت الصفحات', 'Hide my page views')} d={L('اسمك مش هيظهر في إحصائيات الصفحات.', 'Your name does not show in page analytics.')}><Sw on={!!p.hideViews} set={(hideViews) => savePrefs({ hideViews })} /></Row></>
}
/** Where a new window opens. */
function StartRow() {
  useT('me'); useT('refs')
  const v = S.me.prefs.start, id = startPath(v).slice(3), q = id ? refOf(id) : null, box = useRef<HTMLDivElement>(null)
  const set = (start: string) => { savePrefs({ start }); setLocal('start', start) }
  const find = () => pop(box.current, (c) => <PagePick close={c} pick={(x) => set('p:' + x.id)} />, { w: 320, side: 'bottom-end' })
  return <Row t={L('لما أفتح البرنامج', 'When the app opens')}><div className="st-start" ref={box}>{q && <button className="btn sm line" onClick={find}><PIcon icon={q.icon} kind={q.kind} s={16} /><span className="ell" dir="auto">{q.none ? L('مش متاحة', 'Not available') : q.title || UNTITLED()}</span></button>}
    <Pick v={id ? 'page' : v === 'home' ? 'home' : 'last'} set={(x) => (x === 'page' ? find() : set(x))} list={[['last', L('مكان ما وقفت', 'Where I left off')], ['home', L('الرئيسية', 'Home')], ['page', L('صفحة أختارها', 'A page I choose')]]} /></div></Row>
}
function Notif() {
  const p = S.me.prefs, ok = 'Notification' in window ? Notification.permission : 'denied'
  const [, re] = useState(0)
  return <><H sub={L('المنشنات والردود والتذكيرات دايما بتوصل في الوارد.', 'Mentions, replies and reminders always reach your inbox.')}>{L('الإشعارات', 'Notifications')}</H>
    <Row t={L('إشعارات على الجهاز', 'Notifications on this device')} d={ok === 'denied' ? L('المتصفح قافلها. افتحها من إعدادات المتصفح للموقع ده.', 'Your browser blocks them. Allow them in the browser settings for this site.') : L('طول ما البرنامج مفتوح في المتصفح.', 'While the app is open in your browser.')}><Sw on={!!p.desk && ok === 'granted'} off={ok === 'denied'} set={async (v) => { if (v && ok !== 'granted') await Notification.requestPermission(); savePrefs({ desk: v }); re((n) => n + 1) }} /></Row>
    <Row t={L('صوت مع الإشعار', 'Sound')}><Sw on={!!p.sound} set={(sound) => { savePrefs({ sound }); if (sound) import('./nudge.ts').then((x) => x.ding()) }} /></Row></>
}

/** The company's logo, and how the app first looks for people who have not chosen for themselves. */
function Brand() {
  const b: BrandSet = S.ws.settings.brand || {}, set = async (p: Partial<BrandSet>) => { if (await wsSet({ settings: { brand: { ...b, ...p } } })) firstLook(S.ws.settings.brand) }, [busy, setBusy] = useState(false)
  const pick = async () => { const f = (await pickFiles('image/*'))[0]; if (!f) return; setBusy(true); const r = await tryIt(upload(f, { ws: S.ws.id })); if (r) await set({ logo: r.url }); setBusy(false) }
  return <><h3>{L('شكل الشركة', 'Company look')}</h3>
    <Row t={L('اللوجو', 'Logo')} d={S.ws.main ? L('فوق القايمة الجانبية وفي صفحة الدخول. الأحسن صورة بخلفية شفافة.', 'On top of the sidebar and on the sign-in page. A picture with a clear background looks best.') : L('فوق القايمة الجانبية. الأحسن صورة بخلفية شفافة.', 'On top of the sidebar. A picture with a clear background looks best.')}><div className="st-logo">{b.logo && <><span className="logo"><img src={b.logo} alt="" /></span><button className="btn sm red" onClick={() => set({ logo: undefined })}>{L('شيله', 'Remove')}</button></>}<button className="btn sm" disabled={busy} onClick={pick}>{busy ? <Spin /> : <Upload size={15} />}{b.logo ? L('غيّره', 'Change') : L('ارفع لوجو', 'Upload logo')}</button></div></Row>
    <p className="mut st-n">{L('الشكل ده لأي حد لسه ماغيّرش شكله بنفسه، وللي بيدخل أول مرة:', 'This is how it looks for people who have not chosen their own look, and for newcomers:')}</p>
    <Row t={L('الستايل', 'Style')}><Seg<Look> value={b.look || 'dt'} set={(look) => set({ look })} list={[['dt', L('هادي', 'Calm')], ['classic', L('كلاسيك', 'Classic')]]} /></Row>
    <Row t={L('الإضاءة', 'Theme')}><Seg<Mode> value={b.mode || 'light'} set={(mode) => set({ mode })} list={[['light', L('فاتح', 'Light')], ['dark', L('غامق', 'Dark')], ['auto', L('زي الجهاز', 'Match system')]]} /></Row>
    <Row t={L('اللون', 'Colour')}><Swatches value={accentOf(b.acc)} set={(acc) => set({ acc })} none={L('الأصلي', 'Usual')} /></Row></>
}
function Ws() {
  return <><H>{L('مساحة العمل', 'Workspace')}</H>
    <div className="row" style={{ gap: 14 }}><button className="ib big xl" onClick={(e) => pickIcon(e.currentTarget, (icon) => { wsSet({ icon }) })}>{S.ws.icon ? <PIcon icon={S.ws.icon} s={32} /> : <Building2 size={26} />}</button><label className="fld sp"><span>{L('الاسم', 'Name')}</span><input className="inp" dir="auto" defaultValue={S.ws.name} onBlur={(e) => e.target.value.trim() && e.target.value !== S.ws.name && wsSet({ name: e.target.value })} /></label></div>
    <Brand />
    <h3>{L('الشغل اليومي', 'Everyday work')}</h3>
    <Row t={L('لغة الأسماء الجاهزة', 'Language for ready-made names')} d={L('زي "نسخة من" وأسماء الأعمدة الجديدة.', 'Such as copies of pages and new columns.')}><Pick v={S.ws.settings.lang || 'ar'} set={(v) => wsSet({ settings: { lang: v } })} list={[['ar', 'العربية'], ['en', 'English']]} /></Row>
    <Row t={L('امسح المهملات لوحدها بعد', 'Empty the trash after')}><Pick v={S.ws.settings.trashDays || 0} set={(v) => wsSet({ settings: { trashDays: +v || null } })} list={[[0, L('ماتمسحش لوحدها', 'Never')], [30, L('30 يوم', '30 days')], [90, L('90 يوم', '90 days')], [365, L('سنة', 'One year')]]} /></Row>
    <Row t={L('تصدير مساحة العمل كلها', 'Export the whole workspace')} d={L('كل الصفحات والجداول والملفات اللي تقدر تشوفها، في ملف ZIP واحد.', 'Every page, database and file you can see, in one ZIP.')}><button className="btn sm" onClick={() => exportWin()}><Download size={15} />{L('نزّل', 'Export')}</button></Row>
    <Row t={L('اخرج من مساحة العمل', 'Leave workspace')}><button className="btn sm red" onClick={async () => { if (await ask({ title: L(`تخرج من "${S.ws.name}"؟`, `Leave "${S.ws.name}"?`), text: L('مش هتقدر تشوف صفحاتها إلا لو حد دعاك تاني.', 'You lose access to its pages unless someone invites you again.'), yes: L('اخرج', 'Leave'), danger: true }) && await tryIt(call('ws.leave', { ws: S.ws.id }))) location.href = '/' }}>{L('اخرج', 'Leave')}</button></Row></>
}

export function InviteForm({ close, done }: { close: () => void; done?: () => void }) {
  const [v, setV] = useState(''), [role, setRole] = useState('member'), [out, setOut] = useState<any[] | null>(null), [busy, setBusy] = useState(false), [link, setLink] = useState('')
  const mails = v.split(/[\s,;،]+/).filter((x) => /@/.test(x))
  const copy = (t: string) => copyText(t).then((ok) => ok && toast(L('لينك الدعوة اتنسخ', 'Invitation link copied')))
  return <div className="ask"><h3>{L('ادعي ناس', 'Invite people')}</h3>
    {out ? <>{out.map((o) => <div className="set-row" key={o.email}><span className="ltr ell">{o.email}</span>{o.already ? <small className="dim">{L('موجود بالفعل', 'Already here')}</small> : o.ok ? <small className="dim">{L('اتضاف', 'Added')}</small> : <button className="btn sm" onClick={() => copy(o.link)}><Copy size={14} />{o.sent ? L('اتبعت، انسخ اللينك', 'Sent. Copy link') : L('انسخ لينك الدعوة', 'Copy invitation link')}</button>}</div>)}{out.some((o) => o.link && !o.sent) && <p>{L('الإيميل مش متظبط لسه، فابعت لكل واحد اللينك بتاعه.', 'Email is not set up yet, so send each person their own link.')}</p>}<div className="row end"><button className="btn main" onClick={close}>{L('تمام', 'Done')}</button></div></>
      : <><textarea className="inp" autoFocus rows={3} dir="ltr" placeholder={L('إيميلات، بينهم مسافة أو فاصلة', 'Emails, separated by spaces or commas')} value={v} onChange={(e) => setV(e.target.value)} />
        <div className="set-row"><span>{L('هيدخلوا كـ', 'They join as')}</span><Pick v={role} set={setRole} list={[['member', roleName('member')], ...(isAdmin() ? [['admin', roleName('admin')] as [string, string]] : []), ['guest', roleName('guest')]]} /></div>
        <div className="row"><button className="btn ghost sm" onClick={async () => { const r = link ? { link } : await tryIt(call('member.invite', { ws: S.ws.id, link: true, role })); if (r) { setLink(r.link); copy(r.link) } }}><Link2 size={15} />{L('انسخ لينك لأي حد (7 أيام)', 'Copy a link for anyone (7 days)')}</button><span className="sp" /><button className="btn main" disabled={!mails.length || busy} onClick={async () => { setBusy(true); const r = await tryIt(call('member.invite', { ws: S.ws.id, emails: mails, role })); setBusy(false); if (r) { setOut(r.sent); done?.() } }}>{L('ابعت', 'Invite')}</button></div></>}
  </div>
}
/** For someone who forgot their password: the owner makes a link and hands it over. */
async function passLink(p: any) {
  if (!(await ask({ title: L(`تعمل لينك باسورد لـ ${p.name}؟`, `Make a password link for ${p.name}?`), text: L('اللينك بيخليه يختار باسورد جديد ويدخل على حسابه. بيشتغل مرة واحدة ولمدة ساعة، وهيتسجل في سجل النشاط.', 'With it they choose a new password and come in to their account. It works once, for one hour, and it is written in the audit log.'), yes: L('اعمل اللينك', 'Make the link') }))) return
  const r = await tryIt(call('member.link', { ws: S.ws.id, id: p.id }))
  if (r) modal((close) => <div className="ask"><h3>{L('لينك باسورد جديد', 'Link for a new password')}</h3><p className="mut">{L(`ابعته لـ ${p.name} بس. أي حد يفتحه يقدر يدخل على حسابه.`, `Send it to ${p.name} only. Anyone who opens it can get in to their account.`)}</p>
    <div className="codeline"><code className="ltr">{r.link}</code></div><div className="row end"><button className="btn" onClick={close}>{L('خلاص', 'Done')}</button><button className="btn main" onClick={() => copyText(r.link).then((ok) => ok && toast(L('اللينك اتنسخ', 'Link copied')))}><Copy size={15} />{L('انسخ', 'Copy')}</button></div></div>, { cls: 'small' })
}
function PeopleTab() {
  const [d, setD] = useState<any>(null), [q, setQ] = useState(''), [t, setT] = useState<'p' | 'g' | 'gr' | 'i'>('p')
  useT('team')
  const load = () => call('member.list', { ws: S.ws.id }).then(setD).catch(oops)
  useEffect(() => { load() }, [people().length])
  if (!d) return <Loading />
  const adm = isAdmin()
  const list = d.people.filter((p: any) => (t === 'g') === (p.role === 'guest') && (p.name + p.email).toLowerCase().includes(q.toLowerCase()))
  const role = async (id: string, r: string | null) => { const x = await tryIt(call('member.role', { ws: S.ws.id, id, role: r })); if (x) setD({ ...d, people: x.people }) }
  return <><div className="row"><H>{L('الناس والمجموعات', 'People and groups')}</H><span className="sp" />{(adm || S.ws.settings.membersInvite !== false) && <button className="btn main sm" onClick={() => modal((c) => <InviteForm close={c} done={load} />, { cls: 'small' })}><UserPlus size={15} />{L('ادعي', 'Invite')}</button>}</div>
    <div className="row wrap"><Seg value={t} set={setT} list={[['p', L('الأعضاء', 'Members')], ['g', L('الضيوف', 'Guests')], ['gr', L('المجموعات', 'Groups')], ...(adm ? [['i', L('دعوات مستنية', 'Pending')] as [any, any]] : [])]} /><span className="sp" />{(t === 'p' || t === 'g') && <div className="msearch" style={{ maxWidth: 220, margin: 0, height: 32 }}><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('ابحث', 'Search')} /></div>}</div>
    {(t === 'p' || t === 'g') && <div className="plist">{list.map((p: any) => <div className="who" key={p.id}><Face p={p} s={34} tip={false} /><div className="sp"><b dir="auto">{p.name}{p.id === S.me.id && <small className="dim" style={{ display: 'inline' }}> {L('(أنت)', '(you)')}</small>}</b><small><span className="ltr">{p.email}</span></small></div><small className="dim hide-s">{p.seen ? ago(p.seen) : ''}</small>
      <button className="btn sm ghost" disabled={!adm} onClick={(e) => menu(e.currentTarget, [...(['owner', 'admin', 'member', 'guest'] as const).map((r): Item => ({ text: roleName(r), desc: { owner: L('كل الصلاحيات والإعدادات', 'Everything, including security'), admin: L('يدير الناس والإعدادات', 'Manages people and settings'), member: L('يعمل صفحات ويدخل الفرق', 'Makes pages and joins teamspaces'), guest: L('يشوف بس اللي اتشارك معاه', 'Sees only what is shared with them') }[r], on: p.role === r, off: (r === 'owner' || p.role === 'owner') && S.ws.role !== 'owner', f: () => { role(p.id, r) } })), { sep: true }, ...(S.ws.role === 'owner' && p.id !== S.me.id ? [{ text: L('لينك باسورد جديد', 'Link for a new password'), icon: <KeyRound />, f: () => { passLink(p) } } as Item] : []), { text: L('شيله من مساحة العمل', 'Remove from workspace'), danger: true, icon: <Trash2 />, f: async () => { if (await ask({ title: L(`تشيل ${p.name}؟`, `Remove ${p.name}?`), text: L('صفحاته المشتركة هتفضل موجودة.', 'Their shared pages stay.'), yes: L('شيله', 'Remove'), danger: true })) role(p.id, null) } }], { w: 280 })}>{roleName(p.role)}</button></div>)}{!list.length && <p className="mut pad">{L('مفيش حد هنا.', 'No one here.')}</p>}</div>}
    {t === 'gr' && <><p className="mut">{L('المجموعة بتخليك تشارك صفحة أو فريق مع ناس كتير مرة واحدة.', 'A group lets you share a page or teamspace with many people at once.')}</p>{S.groups.map((g) => <div className="who" key={g.id}><button className="ib big" disabled={!adm} onClick={(e) => pickIcon(e.currentTarget, (icon) => { tryIt(call('group.set', { ws: S.ws.id, id: g.id, icon })) })}>{g.icon ? <PIcon icon={g.icon} s={20} /> : <Users size={18} />}</button><div className="sp">{adm ? <Edit value={g.name} set={(name) => { tryIt(call('group.set', { ws: S.ws.id, id: g.id, name })) }} /> : <b>{g.name}</b>}<small className="dim">{count(g.users.length, ['شخص واحد', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])}</small></div>{adm && <><button className="btn sm" onClick={(e) => pop(e.currentTarget, (c) => <PeoplePick value={g.users} close={c} set={(users) => { g.users = users; tryIt(call('group.set', { ws: S.ws.id, id: g.id, users })) }} />, { w: 290 })}>{L('الأعضاء', 'Members')}</button><Ib tip={L('امسح المجموعة', 'Delete group')} onClick={async () => { if (await ask({ title: L(`تمسح مجموعة "${g.name}"؟`, `Delete "${g.name}"?`), yes: L('امسح', 'Delete'), danger: true })) tryIt(call('group.drop', { ws: S.ws.id, id: g.id })) }}><Trash2 size={15} /></Ib></>}</div>)}{adm && <button className="btn sm" onClick={async () => { const n = await askText({ title: L('اسم المجموعة', 'Group name') }); if (n?.trim()) tryIt(call('group.set', { ws: S.ws.id, name: n, users: [S.me.id] })) }}><Plus size={15} />{L('مجموعة جديدة', 'New group')}</button>}</>}
    {t === 'i' && <div className="plist">{d.invites.map((i: any) => <div className="who" key={i.id}><span className="tile round"><Mail size={15} /></span><div className="sp"><b>{i.email ? <span className="ltr">{i.email}</span> : L('لينك مفتوح', 'Open link')}</b><small>{roleName(i.role)}{i.page ? ' · ' + (i.page.title || UNTITLED()) : ''} · {L('بينتهي', 'expires')} {when(i.until)}</small></div><button className="btn sm red" onClick={async () => { await tryIt(call('member.uninvite', { ws: S.ws.id, id: i.id })); load() }}>{L('الغيها', 'Cancel')}</button></div>)}{!d.invites.length && <p className="mut pad">{L('مفيش دعوات مستنية.', 'No pending invitations.')}</p>}</div>}
  </>
}
function Sites() {
  const [l, setL] = useState<any[] | null>(null)
  useEffect(() => { call('site.list', { ws: S.ws.id }).then(setL).catch(oops) }, [])
  return <><H sub={L('أي حد معاه اللينك يقدر يفتح الصفحات دي من غير حساب.', 'Anyone with the link can open these pages without an account.')}>{L('المنشور على الويب', 'Published pages')}</H>{!l ? <Loading /> : !l.length ? <p className="mut">{L('مفيش صفحات منشورة. انشر أي صفحة من زرار مشاركة، تاب النشر.', 'No published pages. Publish any page from Share, Publish.')}</p> : l.map((p) => <Row key={p.id} t={<button className="row" onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} s={18} />{p.title || UNTITLED()}</button>} d={<a className="ltr lnk" href={'/s/' + p.pub.slug} target="_blank" rel="noreferrer">/s/{p.pub.slug}</a>}><small className="dim num">{count(p.views, ['زيارة', 'زيارتين', 'زيارات', 'زيارة'], ['view', 'views'])}</small></Row>)}<Suspense fallback={null}><CalList /></Suspense></>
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
    <Row t={L('اقفل ربط البرامج ومفاتيح الوصول', 'Turn off connections and access keys')} d={L('Claude وChatGPT وn8n وأي سكريبت بيقفوا لكل الناس لحد ما تفتحه تاني.', 'Claude, ChatGPT, n8n and scripts stop for everyone until you turn it on again.')}><Sw on={!!s.noApi} set={(noApi) => set({ noApi })} /></Row>
    <Row t={L('الأعضاء يقدروا يدعوا ناس', 'Members can invite people')}><Sw on={s.membersInvite !== false} set={(membersInvite) => set({ membersInvite })} /></Row>
    {S.ws.role === 'owner' && S.ws.main && S.pub?.company && <Row t={L(`أي حد عنده حساب ${HOUSE[S.pub.company]} يدخل لوحده`, `Anyone with a ${HOUSE[S.pub.company]} account can come in`)} d={L('لو قفلته، لازم دعوة الأول. اللي دخلوا قبل كده هيفضلوا.', 'When off, they need an invitation first. People already here stay.')}><Sw on={s.autoJoin !== false} set={(autoJoin) => set({ autoJoin })} /></Row>}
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
function Stats() {
  const [days, setDays] = useState(28), [d, setD] = useState<any>(null)
  useEffect(() => { call('ws.stats', { ws: S.ws.id, days }).then(setD).catch(oops) }, [days])
  if (!d) return <Loading />
  return <><div className="row"><H>{L('الإحصائيات', 'Analytics')}</H><span className="sp" /><Seg value={String(days)} set={(v) => setDays(+v)} list={DAYS()} /></div>
    <div className="tiles">{[[L('الصفحات', 'Pages'), d.pages], [L('الجداول', 'Databases'), d.dbs], [L('صفوف الجداول', 'Database rows'), d.rows], [L('الملفات', 'Files'), size(d.files.size)]].map(([t, n]) => <div key={t}><small>{t}</small><b className="num"><bdi dir="ltr">{typeof n === 'number' ? n.toLocaleString('en') : n}</bdi></b></div>)}</div>
    <h3>{L('فتح الصفحات كل يوم', 'Page views per day')}</h3><Daily days={days} rows={d.days} />
    <h3>{L('أكتر الصفحات فتحا', 'Most viewed pages')}</h3><div className="mini-t">{d.top.slice(0, 12).map((p: any) => <button key={p.id} onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} kind={p.kind} s={17} /><span className="sp ell" dir="auto">{p.title || UNTITLED()}</span><span className="num dim">{count(p.u, ['شخص', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])}</span><b className="num">{p.n}</b></button>)}</div>
    <h3>{L('نشاط الفريق', 'People')}</h3><table className="mini-tb"><thead><tr><th>{L('الاسم', 'Name')}</th><th>{L('فتح', 'Views')}</th><th>{L('تعديلات', 'Edits')}</th><th>{L('صفحات جديدة', 'New pages')}</th><th>{L('آخر ظهور', 'Last seen')}</th></tr></thead><tbody>{d.people.sort((a: any, b: any) => b.views - a.views).map((p: any) => <tr key={p.u}><td><span className="row"><Face id={p.u} s={22} />{nameOf(p.u)}</span></td><td className="num">{p.views}</td><td className="num">{p.edits}</td><td className="num">{p.made}</td><td className="dim">{p.at ? ago(p.at) : ''}</td></tr>)}</tbody></table></>
}
/** Copies of the database: made every night by themselves, and by hand before something big. */
function Copies() {
  const [d, setD] = useState<any>(null), [busy, setBusy] = useState(false)
  useEffect(() => { call('backup.list').then(setD).catch(oops) }, [])
  if (!d) return <Loading />
  const now = async () => { setBusy(true); const r = await tryIt(call('backup.now')); setBusy(false); if (r) { setD({ ...d, list: r.list, err: null }); toast(L('النسخة اتعملت', 'The copy is ready')) } }
  const get = async (n: string) => { if (await ask({ title: L('تنزّل النسخة دي؟', 'Download this copy?'), text: L('الملف فيه كل حاجة على السيرفر، حتى صفحات الناس الخاصة. خليه في مكان أمان.', 'The file holds everything on the server, including people’s private pages. Keep it somewhere safe.'), yes: L('نزّل', 'Download') })) location.href = '/api/backup/' + n }
  const kind = (k: string) => ({ day: L('نسخة الليل', 'Nightly'), hand: L('معمولة بإيدك', 'Made by hand'), before: L('قبل تحديث البرنامج', 'Before an update') } as any)[k]
  return <><div className="row"><H sub={L(`كل ليلة الساعة ${d.hour} بتتعمل نسخة من كل الصفحات والجداول، وبتفضل أسبوعين. وقبل أي تحديث للبرنامج بتتعمل نسخة لوحدها.`, `Every night at ${d.hour} AM all pages and databases are copied and kept for two weeks. A copy is also made before every update of the app.`)}>{L('النسخ الاحتياطية', 'Backups')}</H><span className="sp" /><button className="btn main sm" disabled={busy} onClick={now}>{busy ? <Spin /> : <Plus size={15} />}{L('اعمل نسخة دلوقتي', 'Copy now')}</button></div>
    {d.err && <p className="note-b bad-t" role="alert"><DatabaseBackup size={17} /><span>{L('آخر محاولة ماكملتش', 'The last try failed')} ({ago(d.err.at)}). {errText('backup_failed')}</span></p>}
    {d.list.length ? <div className="plist">{d.list.map((c: any) => <div className="who" key={c.name}><span className="tile round"><DatabaseBackup size={16} /></span><div className="sp"><b>{when(c.at)}</b><small>{kind(c.kind)} · <bdi>{size(c.size)}</bdi></small></div><Ib tip={L('نزّلها', 'Download')} onClick={() => get(c.name)}><Download size={17} /></Ib></div>)}</div> : <p className="mut">{L('لسه مفيش نسخ. أول واحدة هتتعمل الليلة.', 'No copies yet. The first one is made tonight.')}</p>}
    <p className="mut">{L('النسخ دي على نفس السيرفر، فنزّل واحدة كل فترة عندك. الملفات والصور المرفوعة مش جواها.', 'These copies are on the same server, so download one now and then. Uploaded files and pictures are not in them.')}</p></>
}
const KN: Record<string, [string, string]> = {
  login: ['دخل البرنامج', 'signed in'], 'login.bad': ['محاولة دخول غلط', 'failed sign-in'], password: ['غيّر الباسورد', 'changed password'], 'user.new': ['حساب جديد', 'new account'], 'page.new': ['عمل صفحة', 'made a page'], 'page.trash': ['نقل صفحة للمهملات', 'moved a page to trash'], 'page.restore': ['رجّع صفحة', 'restored a page'], 'page.purge': ['مسح صفحة للأبد', 'deleted a page for good'], 'page.move': ['نقل صفحة', 'moved a page'], 'page.dup': ['نسخ صفحة', 'copied a page'], 'page.lock': ['قفل صفحة', 'locked a page'], 'page.unlock': ['فتح قفل صفحة', 'unlocked a page'], 'page.publish': ['نشر صفحة على الويب', 'published a page'], 'page.unpublish': ['وقف نشر صفحة', 'unpublished a page'], 'page.revert': ['رجّع نسخة قديمة', 'restored a version'], 'page.verify': ['وثّق صفحة', 'verified a page'], 'page.unverify': ['شال التوثيق', 'removed verification'], 'page.view': ['ضيف فتح صفحة', 'guest opened a page'], 'share.set': ['غيّر صلاحيات صفحة', 'changed page access'], 'share.drop': ['شال صلاحية', 'removed access'], 'share.restrict': ['فصل صلاحيات صفحة', 'restricted a page'], 'share.invite': ['شارك صفحة بالإيميل', 'shared a page by email'],
  'feed.new': ['ربط جدول بمصدر بره', 'connected a table to a source'], 'feed.set': ['غيّر إعدادات المزامنة', 'changed a table’s sync settings'], 'feed.stop': ['وقّف مزامنة جدول', 'stopped a table’s sync'],
  'cal.make': ['عمل لينك تقويم', 'made a calendar link'], 'cal.stop': ['وقّف لينك تقويم', 'stopped a calendar link'],
  'member.link': ['عمل لينك باسورد لشخص', 'made a password link for a person'], 'backup.new': ['عمل نسخة احتياطية', 'made a backup'], 'backup.get': ['نزّل نسخة احتياطية', 'downloaded a backup'],
  'member.invite': ['دعا ناس', 'invited people'], 'member.join': ['انضم', 'joined'], 'member.role': ['غيّر دور شخص', 'changed a role'], 'member.remove': ['شال شخص', 'removed a person'], 'member.leave': ['خرج من مساحة العمل', 'left the workspace'], 'invite.link': ['عمل لينك دعوة', 'made an invitation link'], 'group.set': ['عدّل مجموعة', 'changed a group'], 'group.drop': ['مسح مجموعة', 'deleted a group'], 'space.new': ['عمل فريق', 'made a teamspace'], 'space.set': ['عدّل فريق', 'changed a teamspace'], 'ws.set': ['غيّر الإعدادات', 'changed settings'], 'token.new': ['عمل مفتاح وصول', 'made an access key'], 'token.drop': ['ألغى مفتاح وصول', 'revoked an access key'], 'app.new': ['وصّل برنامج', 'connected a program'], 'app.drop': ['فصل برنامج', 'disconnected a program'], 'app.cut': ['ربط برنامج اتقفل للأمان', 'a connection was closed for safety'], 'ai.fill': ['ملا عمود بالمساعد', 'filled a column with the assistant'], 'ai.clear': ['مسح محادثاته مع المساعد', 'deleted their conversations with the assistant'],
  'agent.new': ['عمل مساعد بيشتغل لوحده', 'made an agent'], 'agent.set': ['غيّر إعدادات مساعد', 'changed an agent'], 'agent.drop': ['مسح مساعد', 'deleted an agent'], 'agent.keep': ['رجّع مساعد اتمسح', 'brought back a deleted agent'], 'agent.give': ['سلّم مساعد لحد تاني', 'handed an agent over'],
  'row.new': ['ضاف صف في جدول', 'added a row to a database'], 'row.set': ['عدّل بيانات صف', 'changed a row’s properties'], 'prop.new': ['ضاف عمود', 'added a property'], 'prop.set': ['عدّل عمود', 'changed a property'], 'prop.drop': ['مسح عمود', 'deleted a property'], 'prop.back': ['رجّع عمود اتمسح', 'brought back a deleted property'], 'db.set': ['غيّر إعدادات جدول', 'changed a database’s settings'], 'db.feature': ['غيّر مزايا جدول', 'changed a database’s features'], 'auto.set': ['عدّل أتمتة', 'changed an automation'], 'auto.drop': ['مسح أتمتة', 'deleted an automation'], 'form.share': ['غيّر مشاركة فورم', 'changed how a form is shared'], 'form.answer': ['رد على فورم', 'answered a form'],
  'tpl.use': ['استخدم قالب', 'used a template'], 'tpl.keep': ['حفظ صفحة كقالب للفريق', 'kept a page as a team template'], 'tpl.drop': ['شال قالب من الفريق', 'removed a team template'], import: ['استورد ملفات أو صفحات', 'imported pages'], export: ['صدّر صفحات', 'exported pages'],
}
export const auditText = (k: string) => (KN[k] ? L(...KN[k]) : k)
/** What a change was made through: a connected program, a personal key, or our own assistant. */
export const viaName = (v: string) => (v === 'ai' ? L('المساعد', 'the assistant') : feedName(v))
function Audit() {
  const [l, setL] = useState<any[] | null>(null), [u, setU] = useState<string[]>([]), [k, setK] = useState('')
  const load = (before?: number) => call('audit.list', { ws: S.ws.id, user: u[0], kind: k, before }).then((r) => setL((o) => (before && o ? [...o, ...r] : r))).catch(oops)
  useEffect(() => { setL(null); load() }, [u, k])
  const csv = async () => { const r = await tryIt(call('audit.list', { ws: S.ws.id, user: u[0], kind: k, n: 2000 })); if (!r) return; const q = (x: any) => '"' + String(x ?? '').replace(/"/g, '""') + '"'; const b = new Blob(['\ufeff' + [['time', 'person', 'action', 'program', 'page', 'ip', 'details'], ...r.map((x: any) => [new Date(x.ct).toISOString(), nameOf(x.user), x.kind, x.via, x.title, x.ip, JSON.stringify(x.data || {})])].map((x) => x.map(q).join(',')).join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'audit.csv'; a.click(); URL.revokeObjectURL(a.href) }
  return <><div className="row"><H>{L('سجل النشاط', 'Audit log')}</H><span className="sp" /><button className="btn sm" onClick={csv}><Download size={15} />CSV</button></div>
    <div className="row wrap"><button className={cx('chip', u.length && 'on')} onClick={(e) => pop(e.currentTarget, (c) => <PeoplePick one value={u} set={(x) => setU(x[0] === u[0] ? [] : x)} close={c} />, { w: 280 })}>{u.length ? nameOf(u[0]) : L('كل الناس', 'Everyone')}</button><Seg value={k} set={setK} list={[['', L('الكل', 'All')], ['page', L('الصفحات', 'Pages')], ['share', L('المشاركة', 'Sharing')], ['member', L('الناس', 'People')], ['login', L('الدخول', 'Sign-ins')], ['app', L('البرامج', 'Programs')]]} /></div>
    {!l ? <Loading /> : <table className="mini-tb"><tbody>{l.map((x) => <tr key={x.id}><td className="dim num" style={{ whiteSpace: 'nowrap' }}>{when(x.ct)}</td><td><span className="row"><Face id={x.user} s={20} /><span className="ell">{x.user ? nameOf(x.user) : x.data?.mail || ''}</span></span></td><td>{auditText(x.kind)}{x.via && <small className="dim" style={{ display: 'block' }}>{L('عن طريق ', 'through ')}<bdi>{viaName(x.via)}</bdi></small>}</td><td className="ell" style={{ maxWidth: 200 }} dir="auto">{x.page ? <button className="lnk" onClick={(e) => openPage(x.page, e)}>{x.title || x.data?.title || UNTITLED()}</button> : x.data?.name || ''}</td><td className="dim ltr num">{x.ip}</td></tr>)}</tbody></table>}
    {!!l && l.length % 100 === 0 && !!l.length && <button className="btn wide" onClick={() => load(l[l.length - 1].id)}>{L('هات الأقدم', 'Show older')}</button>}</>
}
