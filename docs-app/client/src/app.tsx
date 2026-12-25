// The app itself: the frame around the open page, signing in, and the keys that work everywhere.
import { lazy, Suspense, useEffect, useState } from 'react'
import { boot, oops, putPage, redo, S, undo, useT } from './store.ts'
import { call, getJson } from './api.ts'
import { keyOf, L, lang, setLang } from './i18n.ts'
import { Fresh, Join, Login, Setup } from './auth.tsx'
import { go, parse, queryOf, R, setQuery, startHere, useRoute } from './route.ts'
import { firstLook, isDark, lookFromPrefs, setLook } from './look.ts'
import { connect } from './live.ts'
import { cx, Loading, Mark, PopLayer, popOpen, Safe, TipLayer, ToastLayer, WinLayer, winOpen } from './ui.tsx'
import { keysWin } from './keys.tsx'
import { PhoneBar, Side, side, TabRow } from './shell.tsx'
import { HomePage, TrashPage } from './home.tsx'
import { InboxPage } from './inbox.tsx'
import { SpacesPage } from './spaces.tsx'
import { openSearch } from './search.tsx'
import { openSettings } from './settings.tsx'
import { PageScreen, signIn } from './page.tsx'
import { quickNew } from './actions.tsx'
import { EMBED } from './sitecfg.ts'
import { aiOn, writer } from './aistore.ts'
import { bringMeet, meet } from './meetstore.ts'

const Templates = lazy(() => import('./templates.tsx').then((m) => ({ default: m.TemplatesPage })))
const Import = lazy(() => import('./import.tsx').then((m) => ({ default: m.ImportPage })))
const Allow = lazy(() => import('./oauth.tsx').then((m) => ({ default: m.Allow })))
const Writer = lazy(() => import('./aiwrite.tsx').then((m) => ({ default: m.AiWriter })))
const Meet = lazy(() => import('./meet.tsx').then((m) => ({ default: m.MeetDock })))
const Clip = lazy(() => import('./clipper.tsx').then((m) => ({ default: m.ClipPage })))
const Ai = lazy(() => import('./ai.tsx').then((m) => ({ default: m.AiPage })))
const Agents = lazy(() => import('./agents.tsx').then((m) => ({ default: m.AgentsPage })))

/** The box that writes in a page, fetched the first time somebody asks for it. */
function WriterLayer() { useT('aiwriter'); return writer.v ? <Suspense fallback={null}><Writer /></Suspense> : null }
/** A meeting goes on while its person moves between pages, so it lives beside them and not in one. */
function MeetLayer() { useT('meet'); useEffect(bringMeet, []); return meet.v ? <Suspense fallback={null}><Meet /></Suspense> : null }
function Screen() {
  const r = useRoute()
  const top = <div className="topbar thin" />
  switch (r.name) {
    case 'page': return <PageScreen key={r.id} id={r.id} />
    case 'inbox': return <>{top}<div className="scroller"><InboxPage /></div></>
    case 'trash': return <>{top}<div className="scroller"><TrashPage /></div></>
    case 'spaces': return <>{top}<div className="scroller"><SpacesPage /></div></>
    case 'templates': return <>{top}<div className="scroller"><Templates /></div></>
    case 'import': return <>{top}<div className="scroller"><Import /></div></>
    case 'ai': return <Ai />
    case 'agents': return <Agents id={r.id} />
    default: return <>{top}<div className="scroller"><HomePage /></div></>
  }
}
function App() {
  const [st, setSt] = useState<'wait' | 'login' | 'setup' | 'in' | 'open' | 'none'>('wait')
  useT('me'); useT('side')
  const r = useRoute()
  const enter = async () => {
    try {
      S.pub = await getJson('/api/public')
      if (!S.pub.me) firstLook(S.pub.brand)
      if (S.pub.setup) { setSt('setup'); return }
      if (!S.pub.me) { setSt(r.name === 'page' ? 'open' : 'login'); return }
      const b = await boot()
      if (b.me?.prefs?.lang && b.me.prefs.lang !== lang && !localStorage.getItem('lang')) { setLang(b.me.prefs.lang); return }
      lookFromPrefs()
      if (!b.ws) { setSt('none'); return }
      startHere(S.me.prefs.start)
      connect(); setSt('in')
      if (!S.me.prefs.hello && S.ws.role !== 'guest') call('hello.page', { ws: S.ws.id, lang }).then((x) => { S.me.prefs.hello = 1; if (x.page) putPage(x.page) }).catch(() => {})
    } catch (e: any) { if (e?.code === 'sign_in') setSt('login'); else { oops(e); setTimeout(enter, 3000) } }
  }
  useEffect(() => { if (r.name !== 'join' && r.name !== 'link' && r.name !== 'oauth') enter() }, [])
  // A link inside a page can lead to a tab of the settings too.
  const w = st === 'in' && queryOf('settings')
  useEffect(() => { if (w) { setQuery({ settings: null }, true); openSettings(w) } }, [w])
  if (r.name === 'join') return <Join token={r.token} />
  if (r.name === 'link') return <Fresh token={r.token} />
  if (r.name === 'oauth') return <Suspense fallback={<Loading />}><Allow /></Suspense>
  if (st === 'wait') return <Loading />
  if (st === 'setup') return <Setup pub={S.pub} done={enter} />
  if (st === 'login') return <Login pub={S.pub} done={enter} />
  if (st === 'none') return <div className="empty" style={{ paddingTop: '20vh' }}><h3>{L('حسابك مش في أي مساحة عمل', 'Your account is not in any workspace')}</h3><p>{L('اطلب من مدير مساحة العمل يبعتلك دعوة.', 'Ask a workspace admin to invite you.')}</p></div>
  // Someone with only a link: the page by itself, and a way to sign in.
  if (st === 'open') return <Guest login={() => setSt('login')} />
  if (r.name === 'clip') return <Suspense fallback={<Loading />}><Clip /></Suspense>
  return <div className={cx('app', !side.open && 'noside')}><Side /><div className="main"><TabRow /><div className="sheet"><Safe key={R.at + ':' + r.name + ((r as any).id || '')}><Suspense fallback={<Loading />}><Screen /></Suspense></Safe></div></div><PhoneBar /><WriterLayer /><MeetLayer /></div>
}
function Guest({ login }: { login: () => void }) {
  signIn.f = login
  useEffect(() => { S.me = { id: '', name: '', email: '', prefs: {} }; connect() }, [])
  return <div className="app noside guest"><div className="main"><div className="tabrow"><Mark {...S.pub?.brand} /><span className="sp" /><button className="btn main sm" onClick={login}>{L('ادخل', 'Sign in')}</button></div><div className="sheet"><Safe><Screen /></Safe></div></div></div>
}
addEventListener('keydown', (e) => {
  if (!S.ws) return
  const mod = e.ctrlKey || e.metaKey
  const typing = (e.target as Element)?.closest?.('input,textarea,select,.ProseMirror')
  const k = keyOf(e)
  if (mod && (k === 'k' || k === 'p') && !e.shiftKey && !e.altKey) { if (k === 'k' && (e.target as Element)?.closest?.('.ProseMirror') && !getSelection()?.isCollapsed) return; e.preventDefault(); openSearch() } else if (mod && k === 'j' && !e.shiftKey && !e.altKey && aiOn()) { if (e.defaultPrevented) return; e.preventDefault(); if (parse().name === 'page') dispatchEvent(new CustomEvent('ai-open')); else go('/ai') } else if (mod && e.key === '\\') { e.preventDefault(); side.set(!side.open) } else if (mod && e.shiftKey && k === 'l') { e.preventDefault(); setLook({ mode: isDark() ? 'light' : 'dark' }) } else if (e.altKey && !mod && e.code === 'KeyN') { e.preventDefault(); quickNew() } else if (!mod && !e.altKey && !typing && !winOpen() && !popOpen() && (e.key === '?' || e.key === '؟')) { e.preventDefault(); keysWin() } else if (mod && !typing && !winOpen() && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() } else if (mod && !typing && k === 'y') { e.preventDefault(); redo() }
})
/** One page by itself, to look through inside a window of the app. */
function Small() {
  const [ok, setOk] = useState(false), r = useRoute() as any
  useEffect(() => { boot().then(() => { connect(); setOk(true) }).catch(oops) }, [])
  return ok && r.name === 'page' ? <div className="app noside site"><div className="main"><div className="sheet"><Safe><PageScreen key={r.id} id={r.id} /></Safe></div></div></div> : <Loading />
}
export const Root = () => <Safe>{EMBED ? <Small /> : <App />}<PopLayer /><WinLayer /><ToastLayer /><TipLayer /></Safe>
