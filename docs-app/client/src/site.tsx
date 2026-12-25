// A published page as a visitor sees it: the same page as in the app, to read.
import { useEffect, useState } from 'react'
import { KeyRound, SearchX } from 'lucide-react'
import { ApiError, post } from './api.ts'
import { L } from './i18n.ts'
import { useRoute } from './route.ts'
import { SITE } from './sitecfg.ts'
import { S } from './store.ts'
import { PopLayer, Safe, Spin, TipLayer, ToastLayer, WinLayer } from './ui.tsx'
import { PageScreen } from './page.tsx'

S.me = { id: '', name: '', email: '', prefs: {} }
/** The owner's own Google Analytics, when they asked for it. */
function count(id: string) {
  const w = window as any, s = document.createElement('script')
  w.dataLayer = w.dataLayer || []
  w.gtag = function () { w.dataLayer.push(arguments) } // eslint-disable-line prefer-rest-params
  w.gtag('js', new Date()); w.gtag('config', id)
  s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + id
  document.head.append(s)
}
function Locked() {
  const [v, setV] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  return <div className="si-mid"><form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await post(`/api/w/${encodeURIComponent(SITE!.slug)}/unlock`, { pass: v }); location.reload() } catch (x) { setErr(x instanceof ApiError ? x.message : String(x)); setBusy(false) } }}>
    <span className="gate-i"><KeyRound size={25} /></span><h1>{L('الصفحة دي عليها باسورد', 'This page has a password')}</h1><p>{L('اكتب الباسورد اللي صاحب الصفحة ادهولك.', 'Enter the password its owner gave you.')}</p>
    <input className="inp" type="password" autoFocus required dir="ltr" aria-label={L('الباسورد', 'Password')} value={v} onChange={(e) => setV(e.target.value)} />{err && <p className="err" role="alert">{err}</p>}
    <button className="btn main lg wide" disabled={busy || !v}>{busy ? <Spin /> : L('افتح', 'Open')}</button></form></div>
}
const Gone = () => <div className="si-mid"><div><span className="gate-i"><SearchX size={25} /></span><h1>{L('مش لاقيين الصفحة دي', 'We could not find this page')}</h1><p>{L('ممكن يكون النشر وقف أو اللينك اتغير.', 'It may no longer be published, or its address has changed.')}</p>{!SITE!.none && <a className="btn main" href={SITE!.base || '/'}>{L('الصفحة الرئيسية', 'Home page')}</a>}</div></div>
function Pages() {
  const r = useRoute() as any
  useEffect(() => { if (SITE!.ga) count(SITE!.ga) }, [])
  return <div className="app noside site"><div className="main"><div className="sheet"><Safe key={r.id}><PageScreen key={r.id} id={r.id} /></Safe></div></div></div>
}
export const Site = () => <Safe>{SITE!.gone ? <Gone /> : SITE!.locked ? <Locked /> : <Pages />}<PopLayer /><WinLayer /><ToastLayer /><TipLayer /></Safe>
