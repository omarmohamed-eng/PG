// The way in: signing in, the first setup, and invitations.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Eye, EyeOff, KeyRound } from 'lucide-react'
import { ApiError, getJson, post } from './api.ts'
import { L, lang, rtl, setLang } from './i18n.ts'
import { Loading, Spin } from './ui.tsx'

export function Frame({ children, one }: { children: ReactNode; /** By itself in the middle, without the picture. */ one?: boolean }) {
  return <div className={one ? 'gate one' : 'gate'}>{!one && <div className="gate-pic" style={{ backgroundImage: 'url(/covers/office.jpg)' }}><div><h2>{L('كل شغل الفريق في مكان واحد', 'All of the team’s work in one place')}</h2><p>{L('صفحات وجداول وخطط، بتتكتب مع بعض في نفس اللحظة.', 'Pages, databases and plans, written together at the same moment.')}</p></div></div>}
    <main><div className="gate-top"><span className="logo"><img src="/logo.png" alt="DigiTell" /></span><b>Docs</b><span className="sp" /><button className="btn sm ghost" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button></div>{children}</main></div>
}
const Pass = ({ v, set, place, fresh }: { v: string; set: (v: string) => void; place: string; fresh?: boolean }) => { const [s, setS] = useState(false); return <div className="passf"><input className="inp" type={s ? 'text' : 'password'} required dir="ltr" autoComplete={fresh ? 'new-password' : 'current-password'} placeholder={place} value={v} onChange={(e) => set(e.target.value)} /><button type="button" className="ib" aria-label={s ? L('اخفي', 'Hide') : L('اظهر', 'Show')} onClick={() => setS(!s)}>{s ? <EyeOff size={17} /> : <Eye size={17} />}</button></div> }
/** A form that says plainly when something is wrong. */
function useSend(f: () => Promise<any>, then: (r: any) => void) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const send = async (e: FormEvent) => { e.preventDefault(); setErr(''); setBusy(true); try { then(await f()) } catch (x) { setErr(x instanceof ApiError ? x.message : L('حصلت مشكلة. جرب تاني.', 'Something went wrong. Try again.')); setBusy(false) } }
  return { busy, err, send }
}
export function Login({ pub, done }: { pub: any; done: () => void }) {
  const [e, setE] = useState(''), [p, setP] = useState('')
  const s = useSend(() => post('/api/login', { email: e, password: p }), done)
  return <Frame><form className="gate-f" onSubmit={s.send}><h1>{L('أهلا بيك', 'Welcome back')}</h1><p className="mut">{pub.pm ? L('ادخل بنفس إيميل وباسورد Project Management.', 'Use the same email and password as Project Management.') : L('ادخل بإيميلك وباسوردك.', 'Sign in with your email and password.')}</p>
    <input className="inp" type="email" required autoFocus dir="ltr" autoComplete="username" placeholder={L('الإيميل', 'Email')} value={e} onChange={(x) => setE(x.target.value)} /><Pass v={p} set={setP} place={L('الباسورد', 'Password')} />
    {s.err && <p className="err" role="alert">{s.err}</p>}
    <button className="btn main lg wide" disabled={s.busy}>{s.busy ? <Spin /> : L('ادخل', 'Sign in')}</button>
    {pub.sso && <a className="btn line lg wide" href={'/api/sso?back=' + encodeURIComponent(location.pathname + (location.pathname === '/oauth/authorize' ? location.search : ''))}><KeyRound size={17} />{L('ادخل بحساب الشركة', 'Continue with company sign-in')}</a>}
  </form></Frame>
}
export function Setup({ pub, done }: { pub: any; done: () => void }) {
  const [v, setV] = useState({ code: '', name: '', email: '', password: '', ws: 'DigiTell' })
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target ? e.target.value : e })
  const s = useSend(() => post('/api/setup', { ...v, lang }), done)
  return <Frame><form className="gate-f" onSubmit={s.send}><h1>{L('نجهز المكان', 'Set things up')}</h1><p className="mut">{L('أول حساب بيبقى مالك مساحة العمل.', 'The first account owns the workspace.')}</p>
    {pub.code && <input className="inp" required dir="ltr" placeholder={L('كود التجهيز (موجود في لوج السيرفر)', 'Setup code (in the server log)')} value={v.code} onChange={set('code')} />}
    <input className="inp" required dir="auto" placeholder={L('اسم مساحة العمل', 'Workspace name')} value={v.ws} onChange={set('ws')} /><input className="inp" required autoFocus dir="auto" autoComplete="name" placeholder={L('اسمك', 'Your name')} value={v.name} onChange={set('name')} /><input className="inp" type="email" required dir="ltr" autoComplete="username" placeholder={L('الإيميل', 'Email')} value={v.email} onChange={set('email')} /><Pass fresh v={v.password} set={set('password')} place={L('باسورد من 8 حروف على الأقل', 'Password, at least 8 characters')} />
    {s.err && <p className="err" role="alert">{s.err}</p>}<button className="btn main lg wide" disabled={s.busy}>{s.busy ? <Spin /> : <>{L('ابدأ', 'Start')}<ArrowRight size={17} style={rtl() ? { transform: 'scaleX(-1)' } : undefined} /></>}</button></form></Frame>
}
export function Join({ token }: { token: string }) {
  const [i, setI] = useState<any>(null), [bad, setBad] = useState('')
  const [v, setV] = useState({ name: '', email: '', password: '' })
  useEffect(() => { getJson('/api/invite/' + token).then(setI).catch((e) => setBad(e.message)) }, [token])
  const s = useSend(() => post('/api/join', { token, ...v }), (r) => { localStorage.removeItem('dt:tabs'); location.href = r.page ? '/p/' + r.page : '/' })
  if (bad) return <Frame><div className="gate-f"><h1>{L('الدعوة مش شغالة', 'This invitation does not work')}</h1><p className="mut">{bad}</p><a className="btn lg wide" href="/">{L('روح للرئيسية', 'Go to the home page')}</a></div></Frame>
  if (!i) return <Loading />
  return <Frame><form className="gate-f" onSubmit={s.send}><h1>{i.page ? L(`صفحة "${i.page}"`, `"${i.page}"`) : L(`انضم لـ ${i.ws}`, `Join ${i.ws}`)}</h1><p className="mut">{L(`${i.by || 'حد من الفريق'} دعاك`, `${i.by || 'Someone'} invited you`)}{i.role === 'guest' ? L(' كضيف', ' as a guest') : ''}.</p>
    {!i.me && <>{i.email ? <input className="inp" disabled dir="ltr" value={i.email} /> : <input className="inp" type="email" required dir="ltr" autoComplete="username" placeholder={L('الإيميل', 'Email')} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}{!i.has && <input className="inp" required dir="auto" autoComplete="name" placeholder={L('اسمك', 'Your name')} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}<Pass fresh={!i.has} v={v.password} set={(p) => setV({ ...v, password: p })} place={i.has ? L('الباسورد', 'Password') : L('باسورد من 8 حروف على الأقل', 'Password, at least 8 characters')} /></>}
    {s.err && <p className="err" role="alert">{s.err}</p>}<button className="btn main lg wide" disabled={s.busy}>{s.busy ? <Spin /> : L('ادخل', 'Join')}</button></form></Frame>
}
