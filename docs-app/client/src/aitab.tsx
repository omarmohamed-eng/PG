// Workspace settings for the assistant: the company's key, which Claude answers, what it may cost, and who uses it.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, CircleAlert, CircleCheck, ExternalLink, Globe, KeyRound } from 'lucide-react'
import { call } from './api.ts'
import { oops, S, useT } from './store.ts'
import { errText, L, lang } from './i18n.ts'
import { ask, cx, Face, Grow, Seg, Spin, Sw } from './ui.tsx'
import { H, Row, wsSet } from './settings.tsx'
import { Money } from './agentwords.tsx'
import { isBot } from '../../shared/agents.ts'

const KEYS = 'https://platform.claude.com/keys/api-keys'
/** The three that can be chosen. Prices are for a million tokens. */
const MODELS: [string, string, string, string, string][] = [
  ['claude-opus-5-6', 'Opus 5.6', '$4 / $20', 'الأدق والأعمق. للأسئلة الصعبة والتعديل في الجداول', 'The most careful. For hard questions and changes to databases'],
  ['claude-sonnet-5-6', 'Sonnet 5.6', '$2 / $10', 'أسرع وبنص التكلفة، وكفاية لأغلب الشغل', 'Faster at half the cost, and enough for most work'],
  ['claude-haiku-5-5', 'Haiku 5.5', '$0.1 / $0.5', 'الأسرع والأرخص. للملخصات وملء الأعمدة', 'The fastest and cheapest. For summaries and filling columns'],
]
const KINDS: Record<string, [string, string]> = { chat: ['المحادثات', 'Conversations'], write: ['الكتابة في الصفحات', 'Writing in pages'], fill: ['ملء الأعمدة', 'Filling columns'], formula: ['المعادلات', 'Formulas'], title: ['أسماء المحادثات', 'Conversation names'], meeting: ['ملخصات الاجتماعات', 'Meeting notes'], agent: ['المساعدين', 'Agents'] }
const set = (ai: any) => wsSet({ settings: { ai } })

/** What stands in the way. When it is something we have no words for, the service's own are shown. */
interface Bad { code: string; detail?: string }
const Trouble = ({ r }: { r: Bad }) => <div className="err row aik-e"><CircleAlert size={15} /><div>{r.detail ? L('Claude رفض الطلب، وقال:', 'Claude refused the request and said:') : errText(r.code)}{r.detail && <small dir="auto">{r.detail}</small>}</div></div>
/** Tries a key with the service before it is kept. */
function KeyBox({ first, done }: { first?: boolean; done?: () => void }) {
  const [k, setK] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState<Bad | null>(null)
  const go = async () => {
    if (!k.trim() || busy) return
    setBusy(true); setErr(null)
    try {
      const r = await call('ai.test', { ws: S.ws.id, key: k.trim(), model: S.ws.settings.ai?.model })
      if (!r.ok) setErr(r)
      else if (await set({ key: k.trim(), ...(first ? { on: true } : {}) })) done?.()
    } catch (e) { oops(e) }
    setBusy(false)
  }
  return <form className="aik" onSubmit={(e) => { e.preventDefault(); go() }}>
    <div className="row"><input className="inp sp" type="password" dir="ltr" autoComplete="off" autoFocus={!first} placeholder="sk-ant-…" aria-label="Claude API key" value={k} onChange={(e) => { setK(e.target.value); setErr(null) }} /><button className="btn main" disabled={!k.trim() || busy}>{busy && <Spin size={16} />}{first ? L('جرّبه وشغّل المساعد', 'Test and switch on') : L('جرّبه واحفظه', 'Test and save')}</button></div>
    {err && <Trouble r={err} />}</form>
}
/** The key that is kept: tried, changed or taken away. What stands in its way is said below it. */
function KeyRow({ a }: { a: any }) {
  const [r, setR] = useState<(Partial<Bad> & { ok: boolean }) | null>(null), [busy, setBusy] = useState(false), [edit, setEdit] = useState(false)
  const go = async () => { setBusy(true); setR(null); try { setR(await call('ai.test', { ws: S.ws.id, model: S.ws.settings.ai?.model })) } catch (e) { oops(e) } setBusy(false) }
  const drop = async () => { if (await ask({ title: L('نشيل المفتاح؟', 'Remove the key?'), text: L('المساعد هيقف عند كل الناس لحد ما يتحط مفتاح تاني.', 'The assistant stops for everyone until another key is added.'), yes: L('شيله', 'Remove'), danger: true })) set({ key: '' }) }
  return <>
    <Row t={L('مفتاح Claude API', 'Claude API key')} d={a.key ? L('محفوظ على السيرفر عندكم.', 'Kept on your own server.') : L('متحط في إعدادات السيرفر نفسه.', 'Set on the server itself.')}>
      {r?.ok && <span className="row aik-ok"><CircleCheck size={16} />{L('شغّال', 'Working')}</span>}
      <button className="btn sm" disabled={busy} onClick={go}>{busy && <Spin size={14} />}{L('جرّبه', 'Test')}</button>
      <button className="btn sm" onClick={() => setEdit(!edit)}>{L('غيّره', 'Change')}</button>
      {a.key && <button className="btn sm ghost red" onClick={drop}>{L('شيله', 'Remove')}</button>}</Row>
    {r && !r.ok && <Trouble r={r as Bad} />}
    {edit && <KeyBox done={() => { setEdit(false); setR(null) }} />}</>
}
/** Amounts beside thin bars, longest first. */
function Bars({ list }: { list: { k: string; t: ReactNode; n: number; d?: string }[] }) {
  const top = Math.max(...list.map((x) => x.n), 1e-9)
  return <div className="aib">{list.map((x) => <div key={x.k}><span className="aib-t">{x.t}</span><i data-tip={x.d}><i style={{ width: `${Math.max(1.5, (100 * x.n) / top)}%` }} /></i><Money n={x.n} /></div>)}</div>
}
function Use({ cap }: { cap: number }) {
  const [u, setU] = useState<any>(null), [all, setAll] = useState(false)
  useEffect(() => { call('ai.use', { ws: S.ws.id }).then(setU).catch(oops) }, [])
  if (!u) return null
  const n = u.people.reduce((s: number, p: any) => s + p.n, 0), months = [...u.months].reverse(), kinds = Object.entries<any>(u.kinds).sort((a, b) => b[1].usd - a[1].usd)
  const name = (m: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T00:00:00Z'))
  return <><h3>{L('الاستخدام الشهر ده', 'This month')}</h3>
    <div className="tiles"><div><small>{L('التكلفة', 'Cost')}</small><b className="num"><Money n={u.usd} /></b></div><div><small>{L('عدد الطلبات', 'Requests')}</small><b className="num">{n.toLocaleString('en')}</b></div><div><small>{L('استخدموه', 'People using it')}</small><b className="num">{u.people.filter((p: any) => !isBot(p.u)).length}</b></div></div>
    {cap > 0 && <div className={cx('aic', u.usd >= cap && 'full')}><i><i style={{ width: `${Math.min(100, (100 * u.usd) / cap)}%` }} /></i><small>{u.usd >= cap ? L(`وصل للحد. المساعد هيرجع يشتغل أول الشهر الجاي، أو لما الحد يتزود.`, 'The limit is reached. The assistant is back next month, or when the limit is raised.') : <>{L('اتصرف ', 'Spent ')}<Money n={u.usd} />{L(' من ', ' of ')}<Money n={cap} /></>}</small></div>}
    {u.people.length > 0 && <Bars list={(all ? u.people : u.people.slice(0, 6)).map((p: any) => ({ k: p.u, t: <><Face id={p.u} s={24} tip={false} /><span className="ell"><bdi>{p.name}</bdi></span></>, n: p.usd, d: L(`${p.n} طلب`, `${p.n} request${p.n === 1 ? '' : 's'}`) }))} />}
    {!all && u.people.length > 6 && <button className="lnk" onClick={() => setAll(true)}>{L(`باقي الناس (${u.people.length - 6})`, `Everyone else (${u.people.length - 6})`)}</button>}
    {kinds.length > 1 && <><h3>{L('في إيه', 'On what')}</h3><Bars list={kinds.map(([k, v]) => ({ k, t: <span className="ell">{L(...(KINDS[k] || [k, k]))}</span>, n: v.usd, d: L(`${v.n} طلب`, `${v.n} request${v.n === 1 ? '' : 's'}`) }))} /></>}
    {months.length > 1 && <><h3>{L('الشهور اللي فاتت', 'By month')}</h3><Bars list={months.map((m: any) => ({ k: m.m, t: <span className="ell">{name(m.m)}</span>, n: m.usd }))} /></>}</>
}
export default function AiTab() {
  useT('team')
  const a = S.ws.settings.ai || {}, has = !!a.key || !!a.env, on = !!S.ws.settings.aiOn
  const [notes, setNotes] = useState<string>(a.notes || ''), [cap, setCap] = useState<string>(a.cap ? String(a.cap) : '')
  const model = a.model || MODELS[0][0]
  const head = <H sub={L('بيرد من صفحات الفريق اللي السائل يقدر يفتحها بس، وبيكتب ويلخص ويترجم ويملا أعمدة الجداول. شغّال بـClaude من شركة Anthropic، والتكلفة بتتحسب على حساب شركتكم عندهم.', 'Answers from the pages the person asking can open, and writes, summarises, translates and fills database columns. It runs on Claude by Anthropic and is billed to your company’s own account there.')}>{L('المساعد الذكي', 'AI assistant')}</H>
  if (!has) return <>{head}<ol className="im-steps">
    <li><i>1</i><div>{L('افتح صفحة المفاتيح في حساب شركتكم على Claude Platform. لو مافيش حساب، اعمل واحد واشحن فيه رصيد.', 'Open the keys page in your company’s account on the Claude Platform. If there is no account yet, make one and add credit.')}<div style={{ marginTop: 9 }}><a className="btn sm" href={KEYS} target="_blank" rel="noreferrer"><KeyRound size={15} />{L('افتح صفحة المفاتيح', 'Open the keys page')}<ExternalLink size={13} /></a></div></div></li>
    <li><i>2</i><div>{L('اعمل مفتاح جديد باسم DigiTell Docs وانسخه.', 'Create a key named DigiTell Docs and copy it.')}</div></li>
    <li><i>3</i><div>{L('الصقه هنا. بيتحفظ على السيرفر عندكم، ومحدش يقدر يشوفه بعد كده من البرنامج.', 'Paste it here. It is kept on your own server, and nobody can read it back from the app.')}<KeyBox first /></div></li></ol></>
  return <>{head}
    <Row t={L('المساعد شغّال', 'Assistant is on')} d={on ? L('ظاهر في القايمة الجانبية وفي كل الصفحات.', 'Shown in the side menu and in every page.') : L('مقفول، ومش ظاهر لحد.', 'Off and hidden from everyone.')}><Sw on={on} set={(v) => set({ on: v })} /></Row>
    <KeyRow a={a} />
    <h3>{L('أنهي Claude يرد؟', 'Which Claude answers')}</h3>
    <div className="aimod" role="radiogroup">{MODELS.map(([k, n, price, ar, en], i) => <button key={k} role="radio" aria-checked={model === k} className={cx(model === k && 'on')} onClick={() => model !== k && set({ model: k })}><span className="row"><b className="ltr">{n}</b>{i === 0 && <small className="aimod-r">{L('المقترح', 'Suggested')}</small>}<span className="sp" />{model === k && <Check size={16} />}</span><span>{L(ar, en)}</span><small className="num"><span className="ltr">{price}</span></small></button>)}</div>
    <p className="dim vnote">{L('السعر لكل مليون توكن (التوكن جزء من كلمة): اللي بيقراه / اللي بيكتبه. ومع Opus 5.6 شركة Anthropic بتحتفظ بالطلبات 30 يوم.', 'Price per million tokens (a token is part of a word): read / written. With Opus 5.6, Anthropic keeps requests for 30 days.')}</p>
    <Row t={L('مين يستخدمه', 'Who can use it')} d={L('الضيوف مابيستخدموهوش في الحالتين.', 'Guests cannot use it either way.')}><Seg value={a.who === 'admins' ? 'admins' : 'members'} set={(who) => set({ who })} list={[['members', L('كل الفريق', 'Whole team')], ['admins', L('الأدمن بس', 'Admins')]]} /></Row>
    <Row t={L('مين يعمل مساعدين بيشتغلوا لوحدهم', 'Who can make agents')} d={L('كل واحد بيشتغل بصلاحيات صاحبه وبحد شهري. واللي معمولين قبل كده بيفضلوا شغّالين.', 'Each works with its owner’s access and has a monthly limit. The ones made before stay on.')}><Seg value={a.agents || ''} set={(agents) => set({ agents })} list={[['', L('كل الفريق', 'Whole team')], ['admins', L('الأدمن بس', 'Admins')], ['off', L('محدش', 'Nobody')]]} /></Row>
    <Row t={<span className="row"><Globe size={16} className="dim" />{L('يدور على الويب', 'Search the web')}</span>} d={L('لما السؤال يحتاج معلومة من بره. كل بحث بسنت واحد تقريبا.', 'When a question needs something from outside. Each search costs about one cent.')}><Sw on={!!a.web} set={(web) => set({ web })} /></Row>
    <Row t={L('حد التكلفة في الشهر', 'Monthly limit')} d={L('لما يوصله، المساعد بيقف لأول الشهر. سيبه فاضي لو مش عايز حد.', 'When it is reached, the assistant stops until next month. Leave empty for no limit.')}><label className="aimod-c ltr"><span>$</span><input className="inp sm" type="number" min={0} step={5} dir="ltr" value={cap} placeholder="50" onChange={(e) => setCap(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} onBlur={() => { const n = Math.max(0, +cap || 0); if (n !== (a.cap || 0)) set({ cap: n }) }} /></label></Row>
    <h3>{L('حاجات يعرفها دايما', 'What it should always know')}</h3>
    <Grow className="inp" style={{ minHeight: 92, lineHeight: 1.7 }} maxLength={6000} value={notes} placeholder={L('مثلا: إحنا وكالة تسويق رقمي في السعودية ومصر. عملاؤنا كذا وكذا. الرسائل بتتكتب بالسعودي، والتقارير بالمصري.', 'For example: we are a digital marketing agency in Saudi Arabia and Egypt. Our customers are… Messages are written in Saudi dialect, reports in Egyptian.')} onChange={(e: any) => setNotes(e.target.value)} onBlur={() => { if (notes.trim() !== (a.notes || '').trim()) set({ notes }) }} />
    <Use cap={a.cap || 0} /></>
}
