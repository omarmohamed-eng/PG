// Letting other programs work with the team's pages: assistants, access keys, and the guide to the API.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookmarkPlus, BookOpen, ChevronDown, Copy, ExternalLink, KeyRound, Plug, Plus, X } from 'lucide-react'
import { call, copyText, getJson } from './api.ts'
import { ago, errText, L } from './i18n.ts'
import { bump, isAdmin, isGuest, on, oops, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, askText, cx, Ib, isMac, Loading, menu, modal, Seg, touch, type Item } from './ui.tsx'
import { clipCode } from './clipcode.ts'
import { everyText, feedName, FeedTile, syncWin } from './feedkinds.tsx'

const copy = (t: string) => copyText(t).then((ok) => ok && toast(L('اتنسخ', 'Copied')))
export const Line = ({ text, label }: { text: string; label?: string }) => <div className="codeline"><code className="ltr">{text}</code><Ib tip={label || L('انسخ', 'Copy')} onClick={() => copy(text)}><Copy size={15} /></Ib></div>
const Key = ({ children }: { children: ReactNode }) => <span className="im-k">{children}</span>
const Out = ({ to, children }: { to: string; children: ReactNode }) => <a className="lnk ext" href={to} target="_blank" rel="noreferrer"><bdi className="ltr">{children}</bdi><ExternalLink size={13} /></a>
const Row = ({ i, t, d, children }: { i?: ReactNode; t: ReactNode; d?: ReactNode; children?: ReactNode }) => <div className="st-row">{i}<div className="sp"><div><bdi>{t}</bdi></div>{d && <small>{d}</small>}</div>{children}</div>
const rights = (s: string) => (s === 'read' ? L('بيقرا بس', 'Read only') : L('بيقرا ويعدّل', 'Read and write'))
const lately = (n: number | null) => (n ? L('آخر استخدام ', 'last used ') + ago(n) : L('لسه ما اتستخدمش', 'never used'))

/** The button people drag to their bookmarks bar, and how to do the same on a phone. */
function FromWeb() {
  const a = useRef<HTMLAnchorElement>(null), code = clipCode(location.origin), open = () => { import('./clipper.tsx').then((m) => m.clipWin()).catch(oops) }
  // React refuses an address that runs code, and running code is all this one is for.
  useEffect(() => { a.current?.setAttribute('href', code) }, [])
  return <><h3>{L('الحفظ من المواقع', 'Saving from websites')}</h3>
    {!touch && <><p className="mut">{L('اسحب الزرار ده لشريط المفضلة في المتصفح. بعدها، على أي مقال أو صفحة، دوس عليه فتتحفظ هنا بكلامها وصورها.', 'Drag this button to your browser’s bookmarks bar. Then press it on any article or page to save it here, words and pictures.')}</p>
      <div className="row"><a ref={a} className="btn main fw-b" draggable onClick={(e) => { e.preventDefault(); toast(L('اسحبه بالماوس لشريط المفضلة، مش هنا.', 'Drag it to the bookmarks bar with the mouse. It works from there.')) }}><BookmarkPlus size={17} />{L('احفظ في Docs', 'Save to Docs')}</a><button className="btn ghost sm" onClick={() => copy(code)}><Copy size={15} />{L('انسخ الكود', 'Copy the code')}</button></div>
      <p className="im-tip">{L('الشريط مش ظاهر؟ دوس ', 'No bar? Press ')}<Key>{isMac ? '⌘ ⇧ B' : 'Ctrl Shift B'}</Key>{L('. ولو السحب مش نافع، اعمل علامة جديدة وحط الكود مكان العنوان. ولو الزرار مافتحش حاجة على موقع معين، ', '. If dragging does not work, make a new bookmark and put the code in place of its address. If the button does nothing on some site, ')}<button className="lnk" onClick={open}>{L('احفظ الصفحة باللينك بتاعها', 'save the page by its link')}</button>.</p></>}
    <p className="im-tip">{L('على موبايل Android: ثبّت DigiTell Docs من قايمة المتصفح، وبعدها هتلاقيه في قايمة المشاركة بتاعة أي صفحة. على iPhone: انسخ لينك الصفحة، وبعدين ', 'On an Android phone, install DigiTell Docs from the browser menu. It then shows in the share menu of any page. On iPhone, copy the link of the page, then ')}<button className="lnk" onClick={open}>{L('الصقه هنا', 'paste it here')}</button>.</p></>
}
type Who = 'claude' | 'chatgpt' | 'code' | 'other'
function How({ who }: { who: Who }) {
  const url = location.origin + '/mcp'
  const allow = L('ادخل بحسابك هنا، واختار يقرا بس ولا يقرا ويعدّل، ووافق.', 'Sign in here, choose read only or read and write, and allow it.')
  const steps: ReactNode[] = who === 'claude' ? [
    <>{L('افتح ', 'Open ')}<Out to="https://claude.ai/customize/connectors">Customize › Connectors</Out>{L(' في Claude ودوس ', ' in Claude and press ')}<Key>Add custom connector</Key></>,
    <>{L('الصق العنوان اللي فوق في خانة ', 'Paste the address above into ')}<Key>Remote MCP server URL</Key>{L(' ودوس ', ' and press ')}<Key>Add</Key></>,
    <>{L('دوس ', 'Press ')}<Key>Connect</Key>{L('. ', '. ')}{allow}</>,
  ] : who === 'chatgpt' ? [
    <>{L('افتح ', 'Open ')}<Out to="https://chatgpt.com/plugins">chatgpt.com/plugins</Out>{L(' من الكمبيوتر، ودوس علامة + واختار ', ' on a computer, press + and choose ')}<Key>Add custom MCP server</Key></>,
    <>{L('اكتب الاسم ', 'Type the name ')}<Key>DigiTell Docs</Key>{L('، والصق العنوان في ', ', paste the address into ')}<Key>Server URL</Key>{L('، وخلي ', ', and leave ')}<Key>Authentication</Key>{L(' على ', ' on ')}<Key>OAuth</Key></>,
    <>{L('علّم على ', 'Tick ')}<Key>I understand and want to continue</Key>{L(' ودوس ', ' and press ')}<Key>Create as a plugin</Key></>,
    <>{L('ثبّته من نفس الصفحة. ', 'Install it from the same page. ')}{allow}</>,
  ] : who === 'code' ? [
    <>{L('شغّل السطر ده في التيرمنال:', 'Run this in a terminal:')}<Line text={`claude mcp add --transport http digitell-docs ${url}`} /></>,
    <>{L('جوه Claude Code اكتب ', 'Inside Claude Code type ')}<Key>/mcp</Key>{L('، اختار digitell-docs ودوس ', ', choose digitell-docs and press ')}<Key>Authenticate</Key></>,
    <>{allow}</>,
  ] : [
    <>{L('أي برنامج بيدعم MCP: حط العنوان اللي فوق، وهيفتحلك شاشة الموافقة هنا.', 'Any program that supports MCP: give it the address above, and it opens the page where you allow it.')}</>,
    <>{L('لو البرنامج مابيفتحش شاشة موافقة، اعمل مفتاح من تحت وابعته في ', 'If it cannot open that page, make a key below and send it in ')}<Key>Authorization: Bearer …</Key></>,
  ]
  const tip = who === 'claude' ? L('لو حسابكم Team أو Enterprise، المالك يضيفه الأول من Organization settings ثم Connectors، وبعدها كل واحد يدوس Connect من عنده.', 'On Team and Enterprise plans an owner first adds it in Organization settings, Connectors. Then each person presses Connect.')
    : who === 'chatgpt' ? L('لو بتشتغلوا بمساحة عمل في ChatGPT، المدير يضيفه من Admin console ثم Plugins. وChatGPT بيسألك قبل أي تعديل.', 'In a ChatGPT workspace an admin adds it in the Admin console, Plugins. ChatGPT asks you before it changes anything.') : ''
  return <><ol className="im-steps">{steps.map((x, i) => <li key={i}><i>{i + 1}</i><div>{x}</div></li>)}</ol>{tip && <p className="im-tip">{tip}</p>}</>
}
/** Every table here that follows an outside source, for those who can open it. */
function Feeds() {
  useT('feeds')
  const [l, setL] = useState<any[] | null>(null), [all, setAll] = useState(false)
  const load = () => call('feed.list', { ws: S.ws.id }).then(setL).catch(oops)
  useEffect(() => { load() }, [])
  useEffect(() => on('feeds', load), [])
  return <><h3>{L('الجداول المتزامنة', 'Synced tables')}</h3>
    {!l ? <Loading /> : !l.length ? <p className="mut">{L('جداول بتتملي لوحدها من Google Sheets أو تقويم أو GitHub أو Jira أو Notion.', 'Tables that fill themselves from Google Sheets, a calendar, GitHub, Jira or Notion.')}</p>
      : <div>{l.slice(0, all ? undefined : 6).map((x) => <Row key={x.db} i={<FeedTile k={x.kind} s bad={!!x.err} />} t={x.title || UNTITLED()} d={x.err ? errText(x.err) : <>{feedName(x.kind)} · {x.at ? L(`اتحدّث ${ago(x.at)}`, `updated ${ago(x.at)}`) : L('لسه ماتقراش', 'not read yet')} · {everyText(x.every)}</>}>{x.may && <button className="btn sm" onClick={() => syncWin(x.db)}>{L('الإعدادات', 'Manage')}</button>}</Row>)}{l.length > 6 && <button className="lnk" onClick={() => setAll(!all)}>{all ? L('اعرض أقل', 'Show fewer') : L(`اعرض الكل (${l.length})`, `Show all (${l.length})`)}</button>}</div>}
    <div className="row"><button className="btn sm" onClick={() => import('./feed.tsx').then((m) => m.newFeed())}><Plus size={15} />{L('جدول متزامن جديد', 'New synced table')}</button></div></>
}
export function Links() {
  useT('me')
  const [keys, setKeys] = useState<any[] | null>(null), [apps, setApps] = useState<any[] | null>(null), [made, setMade] = useState<string | null>(null), [who, setWho] = useState<Who>('claude')
  const load = () => { call('token.list', { ws: S.ws.id }).then(setKeys).catch(oops); call('app.list', { ws: S.ws.id }).then(setApps).catch(oops) }
  useEffect(() => { if (!isGuest()) load() }, [])
  // Someone who comes back from allowing a program sees it in the list.
  useEffect(() => { const f = () => { if (!document.hidden && !isGuest()) load() }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])
  const off = !!S.ws.settings.noApi
  const make = (e: any) => menu(e.currentTarget, [['write', L('يقرا ويعدّل', 'Read and write'), L('يضيف ويعدّل باسمك', 'Adds and changes in your name')], ['read', L('يقرا بس', 'Read only'), L('مايقدرش يغيّر حاجة', 'It cannot change anything')]].map(([scope, text, desc]): Item => ({ text, desc, f: async () => { const name = await askText({ title: L('اسم المفتاح', 'Key name'), place: L('مثلا: n8n', 'For example: n8n'), yes: L('اعمله', 'Create') }); if (!name) return; const r = await tryIt(call('token.new', { ws: S.ws.id, name, scope })); if (r) { setMade(r.token); load() } } })))
  const drop = async (x: any, app: boolean) => {
    if (!await ask({ title: app ? L(`تفصل "${x.name}"؟`, `Disconnect "${x.name}"?`) : L(`تلغي مفتاح "${x.name}"؟`, `Revoke "${x.name}"?`), text: L('هيقف فورا، وتقدر توصّله تاني في أي وقت.', 'It stops working right away. You can connect it again at any time.'), yes: app ? L('افصله', 'Disconnect') : L('الغيه', 'Revoke'), danger: true })) return
    if (await tryIt(call(app ? 'app.drop' : 'token.drop', { id: x.id }))) load()
  }
  return <><div className="st-h"><h2>{L('الربط مع البرامج', 'Connections')}</h2><p>{L('خلي Claude أو ChatGPT أو n8n يشتغلوا على صفحات الفريق. أي برنامج بيشوف اللي انت بتشوفه بس.', 'Let Claude, ChatGPT or n8n work with the team’s pages. A program only sees what you can see.')}</p></div>
    {S.pub?.tasks && <Row t="DigiTell Tasks" d={S.me.prefs.tasks ? L('متوصل. تقدر تعمل مهمة من أي سطر في صفحة، أو تربطه بمهمة موجودة.', 'Connected. You can make a task from any line of a page, or point it to one that is there.') : L('حط مفتاحك من Tasks: صفحتك الشخصية، وصول للبرامج التانية.', 'Add your key from Tasks: your profile, access for other programs.')}>{S.me.prefs.tasks ? <button className="btn sm" onClick={async () => { await tryIt(call('tasks.key', {})); S.me.prefs.tasks = false; bump('me') }}>{L('افصل', 'Disconnect')}</button> : <button className="btn sm main" onClick={async () => { const k = await askText({ title: L('مفتاح DigiTell Tasks', 'DigiTell Tasks key'), place: 'tk_…', yes: L('وصّل', 'Connect') }); if (k && await tryIt(call('tasks.key', { key: k }))) { S.me.prefs.tasks = true; bump('me'); toast(L('اتوصل', 'Connected')) } }}>{L('وصّل', 'Connect')}</button>}</Row>}
    <FromWeb />
    {!isGuest() && <Feeds />}
    {isGuest() ? null : off ? <p className="note-b"><Plug size={18} /><span>{isAdmin() ? L('ربط البرامج مقفول لكل مساحة العمل. افتحه من تاب الأمان.', 'Connections are turned off for the whole workspace. Turn them on in Security.') : L('مدير مساحة العمل قافل ربط البرامج.', 'An admin of this workspace turned connections off.')}</span></p> : <>
      <h3>{L('وصّل مساعد ذكي', 'Connect an assistant')}</h3>
      <Line text={location.origin + '/mcp'} label={L('انسخ العنوان', 'Copy the address')} />
      <Seg<Who> value={who} set={setWho} list={[['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['code', 'Claude Code'], ['other', L('غيرهم', 'Others')]]} />
      <How who={who} />
      <h3>{L('البرامج المتوصلة بحسابك', 'Programs connected to your account')}</h3>
      {!apps ? <Loading /> : !apps.length ? <p className="mut">{L('لسه مفيش برامج متوصلة.', 'No programs are connected yet.')}</p> : <div>{apps.map((x) => <Row key={x.id} i={<span className="app-i">{[...String(x.name).trim()][0]?.toUpperCase()}</span>} t={x.name} d={<>{x.site && <><bdi className="ltr">{x.site}</bdi> · </>}{rights(x.scope)} · {lately(x.used)}</>}><button className="btn sm red" onClick={() => drop(x, true)}>{L('افصل', 'Disconnect')}</button></Row>)}</div>}
      <h3>{L('مفاتيح الوصول', 'Access keys')}</h3>
      <p className="mut">{L('للسكريبتات وn8n وأي نظام تاني يكلم الـAPI.', 'For scripts, n8n and any other system that calls the API.')}</p>
      {made && <div className="made"><p>{L('انسخ المفتاح دلوقتي، مش هيظهر تاني:', 'Copy the key now. It will not be shown again:')}</p><Line text={made} /></div>}
      {!keys ? <Loading /> : !!keys.length && <div>{keys.map((x) => <Row key={x.id} i={<span className="app-i"><KeyRound size={17} /></span>} t={x.name} d={<>{rights(x.scope)} · {lately(x.used)}</>}><button className="btn sm red" onClick={() => drop(x, false)}>{L('الغيه', 'Revoke')}</button></Row>)}</div>}
      <div className="row"><button className="btn sm" onClick={make}><Plus size={15} />{L('مفتاح جديد', 'New key')}</button><button className="btn sm ghost" onClick={apiGuide}><BookOpen size={15} />{L('دليل الـAPI', 'API guide')}</button></div></>}
  </>
}

/* ---------- the guide to the API ---------- */
interface Op { m: string; path: string; ar: string; en: string; desc?: string; vars: { k: string; t: string; need: boolean; d?: string; at: string }[]; body?: any; file?: boolean }
const GROUPS: [string, string, RegExp][] = [['الصفحات', 'Pages', /^\/v1\/(search|pages)/], ['الجداول والصفوف', 'Databases and rows', /^\/v1\/(databases|rows)/], ['الناس والملفات', 'People and files', /^\/v1\/(me|people|files)/]]
const kind = (s: any): string => (s?.type === 'array' ? `[${s.items?.type || 'object'}]` : s?.enum ? s.enum.join(' | ') : [s?.type || (s?.anyOf ? 'any' : 'any')].flat().join(' | '))
function read(j: any): Op[] {
  return Object.entries<any>(j.paths).flatMap(([path, ms]) => Object.entries<any>(ms).map(([m, o]): Op => {
    const b = o.requestBody?.content?.['application/json'], need: string[] = b?.schema.required || []
    return { m: m.toUpperCase(), path, ar: o['x-summary-ar'] || o.summary, en: o.summary, desc: o.description, body: b?.example, file: !!o.requestBody?.content?.['application/octet-stream'],
      vars: [...o.parameters.map((p: any) => ({ k: p.name, t: kind(p.schema), need: p.required, d: p.description, at: p.in })), ...Object.entries<any>(b?.schema.properties || {}).map(([k, s]) => ({ k, t: kind(s), need: need.includes(k), d: s.description, at: 'body' }))] }
  }))
}
const sample = (o: Op) => location.origin + o.path.replace(/\{\w+\}/g, 'ID') + (o.path === '/v1/search' ? '?query=' + encodeURIComponent('ميزانية') : o.file ? '?name=report.pdf' : '')
type Tongue = 'curl' | 'js' | 'py'
function code(o: Op, t: Tongue): string {
  const u = sample(o), b = o.body && JSON.stringify(o.body, null, 2)
  if (t === 'curl') return [`curl ${o.m === 'GET' ? '' : `-X ${o.m} `}"${u}"`, `  -H "Authorization: Bearer $KEY"`, ...(b ? [`  -H "Content-Type: application/json"`, `  -d '${b.replace(/'/g, "'\\''")}'`] : o.file ? ['  --data-binary @report.pdf'] : [])].join(' \\\n')
  if (t === 'js') return `const r = await fetch("${u}", {\n${o.m === 'GET' ? '' : `  method: "${o.m}",\n`}  headers: { Authorization: \`Bearer \${KEY}\`${b ? ', "Content-Type": "application/json"' : ''} },\n${b ? `  body: JSON.stringify(${b.replace(/\n/g, '\n  ')}),\n` : o.file ? '  body: file,\n' : ''}})\nconst data = await r.json()`
  const py = (v: any, d = 0): string => { const pad = '    '.repeat(d + 1); return v === true ? 'True' : v === false ? 'False' : v === null ? 'None' : Array.isArray(v) ? `[${v.map((x) => py(x, d)).join(', ')}]` : typeof v === 'object' ? `{\n${Object.entries(v).map(([k, x]) => `${pad}"${k}": ${py(x, d + 1)}`).join(',\n')}\n${'    '.repeat(d)}}` : JSON.stringify(v) }
  return `import requests\n\nr = requests.${o.m.toLowerCase()}(\n    "${u}",\n    headers={"Authorization": f"Bearer {KEY}"},\n${o.body ? `    json=${py(o.body, 1)},\n` : o.file ? '    data=open("report.pdf", "rb"),\n' : ''})\ndata = r.json()`
}
function Guide({ close }: { close: () => void }) {
  const [ops, setOps] = useState<Op[] | null>(null), [open, setOpen] = useState(''), [t, setT] = useState<Tongue>('curl')
  useEffect(() => { getJson('/v1/openapi.json').then((j) => setOps(read(j))).catch(oops) }, [])
  const parts = useMemo(() => GROUPS.map(([ar, en, re]) => ({ t: L(ar, en), l: (ops || []).filter((o) => re.test(o.path)) })), [ops])
  return <><header className="wh"><b className="sp">{L('دليل الـAPI', 'API guide')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb ag"><p className="mut">{L('ابعت المفتاح مع كل طلب في الهيدر ده. البرنامج بيشوف اللي صاحب المفتاح بيشوفه بس، ولحد 300 طلب في الدقيقة لكل مفتاح.', 'Send the key with each request in this header. A program sees what the owner of the key can see, up to 300 requests a minute for each key.')}</p>
      <Line text="Authorization: Bearer dtd_…" />
      <p className="mut">{L('في n8n: افتح نود HTTP Request، دوس Import cURL، والصق أي مثال من تحت بعد ما تحط مفتاحك.', 'In n8n: open an HTTP Request node, press Import cURL, and paste any example below with your key in it.')} <a className="lnk ext" href="/v1/openapi.json" target="_blank" rel="noreferrer">{L('الوصف الكامل بصيغة OpenAPI', 'The full OpenAPI description')}<ExternalLink size={13} /></a></p>
      {!ops ? <Loading /> : parts.map((g) => <section key={g.t}><h6>{g.t}</h6><div className="ag-l">{g.l.map((o) => { const k = o.m + o.path, on = open === k; return <div key={k} className={cx('ag-o', on && 'on')}>
        <button aria-expanded={on} onClick={(e) => { const row = e.currentTarget.parentElement!; setOpen(on ? '' : k); setTimeout(() => row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30) }}><i className={'ag-m m-' + o.m.toLowerCase()}>{o.m}</i><code className="ltr">{o.path}</code><span className="sp ell">{L(o.ar, o.en)}</span><ChevronDown size={16} className="dim" /></button>
        {on && <div className="ag-d">{o.desc && <p className="ltr" dir="ltr">{o.desc}</p>}
          {!!o.vars.length && <div className="ag-v" dir="ltr">{o.vars.map((v) => <div key={v.at + v.k}><span><code>{v.k}</code>{v.need && <em>{L('مطلوب', 'required')}</em>}</span><span><i>{v.t}</i>{v.d && <> {v.d}</>}</span></div>)}</div>}
          <div className="ag-c"><header><Seg<Tongue> value={t} set={setT} list={[['curl', 'cURL'], ['js', 'JavaScript'], ['py', 'Python']]} /><span className="sp" /><Ib tip={L('انسخ', 'Copy')} onClick={() => copy(code(o, t))}><Copy size={15} /></Ib></header><pre dir="ltr">{code(o, t)}</pre></div></div>}
      </div> })}</div></section>)}
    </div></>
}
export function apiGuide() { modal((close) => <Guide close={close} />, { cls: 'mid tall' }) }
