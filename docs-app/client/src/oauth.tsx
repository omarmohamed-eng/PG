// The page where a person lets another program, such as Claude or ChatGPT, into a workspace of theirs.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Building2, Check, Eye, Laptop, PencilLine, ShieldAlert, Unplug } from 'lucide-react'
import { ApiError, call, getJson, post } from './api.ts'
import { Frame, Login, Setup } from './auth.tsx'
import { L } from './i18n.ts'
import { cx, Face, Loading, meant, PIcon, Spin } from './ui.tsx'

interface Ask { me: any; name: string; site: string | null; logo: string | null; host: string; local: boolean; known: string | null; scope: 'read' | 'write'; wss: { id: string; name: string; icon: any; off: boolean }[] }
function Logo({ a }: { a: Ask }) {
  const [bad, setBad] = useState(false)
  return <span className="pair-i">{a.logo && !bad ? <img src={a.logo} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} /> : <b>{[...a.name.trim()][0]?.toUpperCase() || '?'}</b>}</span>
}
const Pick = ({ on, set, icon, t, d, off }: { on: boolean; set: () => void; icon: ReactNode; t: ReactNode; d?: ReactNode; off?: boolean }) => <button type="button" role="radio" aria-checked={on} disabled={off} className={cx('choice', on && 'on')} onClick={set}>{icon}<span className="sp"><b>{t}</b>{d && <small>{d}</small>}</span>{on && <Check size={17} />}</button>

export function Allow() {
  const [st, setSt] = useState<'wait' | 'login' | 'setup' | 'ask' | 'bad' | 'gone'>('wait'), [pub, setPub] = useState<any>(null)
  const [a, setA] = useState<Ask | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [ws, setWs] = useState(''), [scope, setScope] = useState<'read' | 'write'>('write')
  const q = Object.fromEntries(new URLSearchParams(location.search))
  const leave = (to: string) => { setSt('gone'); location.replace(to) }
  const start = async () => {
    try {
      const p = await getJson('/api/public')
      setPub(p)
      if (p.setup || !p.me) { setSt(p.setup ? 'setup' : 'login'); return }
      const r = await call('oauth.ask', q)
      if (r.to) { leave(r.to); return }
      setA(r); setScope(r.scope); setWs((r.wss.find((w: any) => !w.off) || {}).id || ''); setSt('ask')
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); setSt('bad') }
  }
  useEffect(() => { document.title = 'DigiTell Docs'; start() }, [])
  const answer = async (ok: boolean) => {
    setBusy(true); setErr('')
    try { leave((await call('oauth.allow', { ask: q, ws, scope, ok })).to) } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); setBusy(false) }
  }
  if (st === 'wait') return <Loading />
  if (st === 'setup') return <Setup pub={pub} done={start} />
  if (st === 'login') return <Login pub={pub} done={start} />
  if (st === 'bad') return <Frame one><div className="gate-f"><span className="gate-i"><Unplug size={27} /></span><h1>{L('الربط مانفعش', 'This connection did not work')}</h1><p className="mut">{err}</p><p className="mut">{L('ارجع للبرنامج وابدأ الربط من الأول.', 'Go back to the program and start connecting again.')}</p><a className="btn lg wide" href="/">{L('افتح DigiTell Docs', 'Open DigiTell Docs')}</a></div></Frame>
  if (st === 'gone' || !a) return <Frame one><div className="gate-f mid"><Spin /><h1>{L('بنرجّعك للبرنامج', 'Taking you back')}</h1><p className="mut">{L('لو الصفحة ماتغيرتش، ارجع للبرنامج اللي بدأت منه.', 'If nothing changes, go back to the program you started from.')}</p></div></Frame>
  const none = !a.wss.length, may = a.wss.some((w) => !w.off), one = a.wss.length === 1 ? a.wss[0] : null
  return <Frame one><div className="gate-f al">
    <div className="pair"><Logo a={a} /><ArrowLeftRight size={18} /><span className="pair-i is-own"><img src="/logo.png" alt="DigiTell" /></span></div>
    <h1>{L('توصّل ', 'Connect ')}<bdi>{a.name}</bdi>{L(' بمساحة عملك؟', ' to your workspace?')}</h1>
    <div className="al-me"><Face p={a.me} s={34} tip={false} /><div className="sp"><b><bdi>{a.me.name}</bdi></b><small className="ltr">{a.me.email}</small></div><button className="lnk" onClick={async () => { await post('/api/logout').catch(() => {}); setA(null); setSt('login') }}>{L('حساب تاني', 'Another account')}</button></div>
    {none ? <p className="note-b"><ShieldAlert size={18} />{L('حسابك هنا ضيف، والضيف مايقدرش يوصّل برامج. اطلب من مدير مساحة العمل يخليك عضو.', 'You are a guest here, and guests cannot connect programs. Ask a workspace admin to make you a member.')}</p> : <>
      {!one ? <><h6>{L('مساحة العمل', 'Workspace')}</h6><div className="choices" role="radiogroup">{a.wss.map((w) => <Pick key={w.id} on={ws === w.id} set={() => setWs(w.id)} off={w.off} icon={w.icon ? <PIcon icon={w.icon} s={18} /> : <Building2 size={18} />} t={<bdi>{w.name}</bdi>} d={w.off ? L('المدير قافل ربط البرامج هنا', 'An admin turned connections off here') : undefined} />)}</div></> : one.off && <p className="note-b"><ShieldAlert size={18} />{L('مدير مساحة العمل قافل ربط البرامج.', 'An admin of this workspace turned connections off.')}</p>}
      {may && <><h6>{L('يقدر يعمل إيه', 'What it can do')}</h6><div className="choices" role="radiogroup">
        {a.scope === 'write' && <Pick on={scope === 'write'} set={() => setScope('write')} icon={<PencilLine size={18} />} t={L('يقرا ويعدّل', 'Read and write')} d={L('يدوّر ويقرا، ويضيف ويعدّل صفحات وصفوف باسمك.', 'Searches and reads, and adds and changes pages and rows in your name.')} />}
        <Pick on={scope === 'read'} set={() => setScope('read')} icon={<Eye size={18} />} t={L('يقرا بس', 'Read only')} d={L('يدوّر ويقرا من غير ما يغيّر أي حاجة.', 'Searches and reads. It cannot change anything.')} /></div>
        <ul className="al-l"><li><Check size={16} />{L('بيشوف اللي انت بتشوفه بس.', 'It only sees what you can see.')}</li><li><Check size={16} />{L('مايقدرش يغيّر الصلاحيات أو الإعدادات، ولا يمسح حاجة للأبد.', 'It cannot change access or settings, or delete anything for good.')}</li><li><Check size={16} />{L('تقدر تفصله في أي وقت من الإعدادات، تاب الربط.', 'You can disconnect it at any time in Settings, Connections.')}</li></ul></>}
    </>}
    {a.local ? <p className="note-b"><Laptop size={18} /><span>{L('البرنامج ده شغال على الجهاز اللي قدامك. وافق بس لو انت اللي بدأت الربط دلوقتي.', 'This program runs on the computer in front of you. Only allow it if you started connecting it just now.')}</span></p>
      : <p className="mut al-h">{a.known ? L('بعد الموافقة هترجع لـ ', 'After you allow it you go back to ') : L('الاسم كتبه البرنامج بنفسه، فاتأكد إن العنوان ده بتاعه: ', 'The program wrote its own name, so check that this address belongs to it: ')}<b className="ltr">{a.host}</b></p>}
    {err && <p className="err" role="alert">{err}</p>}
    <div className="al-b"><button className="btn lg" disabled={busy} onClick={() => answer(false)}>{L('لا', 'Cancel')}</button>{may && <button className="btn main lg" disabled={busy || !ws} onClick={() => { if (meant()) answer(true) }}>{busy ? <Spin /> : L('وافق ووصّل', 'Allow')}</button>}</div>
  </div></Frame>
}
