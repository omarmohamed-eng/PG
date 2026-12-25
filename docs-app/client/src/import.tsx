// Bringing work in: where it comes from, a look at what was found, then the writing, with a way back.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Download, Eye, EyeOff, FileArchive, FileCode2, FileSpreadsheet, FileText, FolderOpen, Globe, KeyRound, LayoutTemplate, NotebookText, Plus, RotateCcw, Search, Upload, Users, X } from 'lucide-react'
import type { Icon, Prop, PropType } from '../../shared/types.ts'
import type { FeedKind } from '../../shared/feeds.ts'
import { fold } from '../../shared/engine.ts'
import { ApiError, call, pickFiles, send } from './api.ts'
import { ago, count, errText, fname, iso, L, lang, rtl } from './i18n.ts'
import { bump, isAdmin, isGuest, oops, person, refOf, S, toast, tryIt, UNTITLED, useT } from './store.ts'
import { ask, cx, Face, Ib, Loading, menu, modal, people, PIcon, pop, Spin, Sw, type Item } from './ui.tsx'
import { PeoplePick } from './pickers.tsx'
import { mySpot, pageSpot, placeOf, wherePop, type Spot } from './actions.tsx'
import { keepWin } from './kept.tsx'
import { feedName, FeedTile } from './feedkinds.tsx'
import { go, openPage, R, setQuery, useRoute } from './route.ts'
import { EDITABLE, PropIcon, TypeIcon, typeName } from './db/types.tsx'

interface Col { name: string; type: PropType | 'skip'; fmt?: string; order?: 'dmy' | 'mdy'; sample: string[] }
interface Tab { key: string; title: string; rows: number; cols: Col[]; top: string[][] }
interface Who { key: string; name: string; email?: string; n: number; uid: string | null }
interface TreeI { id: string; title: string; icon: Icon; kind: 'page' | 'db'; up: string | null; et: number }
export interface Job {
  id: string; ws: string; state: 'up' | 'read' | 'ready' | 'write' | 'done' | 'fail' | 'stop' | 'back'; kind: 'files' | 'notion'; name: string; n: number; of: number; err?: string; ct: number
  made?: string[]; into?: string; added?: number; tree?: { items: TreeI[]; more: boolean }; count?: { pages: number; dbs: number; rows: number }; notes?: { k: string; n: number; of: string[] }[]; people?: Who[]; roots?: { title: string; kind: string; icon: Icon }[]; tables?: Tab[]
}

/* ---------- words ---------- */
const nPages = (n: number) => count(n, ['صفحة واحدة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages'])
const nDbs = (n: number) => count(n, ['جدول واحد', 'جدولين', 'جداول', 'جدول'], ['database', 'databases'])
const nRows = (n: number) => count(n, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])
const nPeople = (n: number) => count(n, ['شخص واحد', 'شخصين', 'أشخاص', 'شخص'], ['person', 'people'])
const nFiles = (n: number) => count(n, ['ملف واحد', 'ملفين', 'ملفات', 'ملف'], ['file', 'files'])
const and = (l: string[]) => (l.length < 2 ? l.join('') : lang === 'ar' ? l.join(' و') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1])
/** What a file did to a table that was already there. */
const rowsIn = (j: { n: number; added?: number }) => and([j.added ? L(`اتضاف ${nRows(j.added)}`, `${nRows(j.added)} added`) : '', j.n > (j.added || 0) ? L(`اتحدّث ${nRows(j.n - (j.added || 0))}`, `${nRows(j.n - (j.added || 0))} updated`) : ''].filter(Boolean)) || L('مفيش صفوف اتغيرت', 'No rows changed')
const sum = (c?: Job['count']) => (c ? and([c.pages ? nPages(c.pages) : '', c.dbs ? nDbs(c.dbs) : '', c.rows ? nRows(c.rows) : ''].filter(Boolean)) : '')
/** What did not come as it was, and what to do about it. */
const NOTES: Record<string, [string, string, string, string]> = {
  formula_flat: ['أعمدة المعادلات جت بقيمها بس', 'Formula columns came in as plain values', 'ملف التصدير مافيهوش المعادلة نفسها. لو محتاجها، استورد بالمفتاح.', 'The export file does not hold the formula itself. Import with a key to get it.'],
  rollup_flat: ['أعمدة التجميع جت بقيمها بس', 'Rollup columns came in as plain values', 'لو عايزها تتحسب لوحدها، استورد بالمفتاح.', 'Import with a key if they should keep calculating.'],
  relation_out: ['علاقات بجداول مش في الاستيراد، فبقت نص', 'Relations to databases outside this import became text', 'استورد الجدول التاني معاه عشان يفضلوا مربوطين.', 'Import the other database together with it to keep the link.'],
  formula: ['معادلات محتاجة مراجعة', 'Formulas that need a look', 'فيها جزء ماقدرناش نفهمه. افتح العمود وعدّلها.', 'Some part could not be read. Open the column and adjust it.'],
  rollup: ['أعمدة تجميع بقت نص', 'Rollups that became text', 'العمود اللي كانت بتجيب منه مش متاح.', 'The column they read from was not available.'],
  date: ['تواريخ ماقدرناش نقراها', 'Dates we could not read', 'الخانات دي سبناها فاضية.', 'Those cells were left empty.'],
  button: ['زراير محتاجة خطواتها من جديد', 'Buttons that need their steps again', 'Notion مابيديش خطوات الزرار لأي برنامج تاني.', 'Notion does not share what a button does.'],
  file: ['ملفات ماقدرناش نجيبها', 'Files we could not bring', '', ''],
  unread: ['حاجات ماقدرناش نفتحها', 'Items we could not open', '', ''],
  row_alone: ['صفوف جت كصفحات عادية', 'Rows that came in as normal pages', 'الجدول بتاعها مش متاح للمفتاح.', 'Their database is not open to this key.'],
  views: ['عروض ماقدرناش نجيبها', 'Views we could not bring', '', ''], view: ['عروض اتغير شكلها', 'Views that changed layout', 'راجعها من تابات الجدول.', 'Check them in the database tabs.'],
  linked: ['جداول مربوطة أصلها مش متاح', 'Linked databases whose source is not available', '', ''],
  block: ['بلوكات Notion مابيشاركهاش', 'Blocks Notion does not share', '', ''],
  column: ['أعمدة من نوع مش معروف جت كنص', 'Columns of an unknown kind came in as text', '', ''],
  filter: ['فلاتر ماقدرناش نحولها', 'Filters we could not convert', '', ''],
  form: ['فورمات جت بأسئلتها', 'Forms came in with their questions', 'راجع شكلها وترتيبها قبل ما تبعتها.', 'Check their look and order before sharing.'],
  sync: ['بلوكات متزامنة أصلها بره', 'Synced blocks whose original is elsewhere', '', ''],
  link_out: ['لينكات لصفحات مش في الاستيراد', 'Links to pages outside this import', '', ''],
}

/* ---------- sending files ---------- */
type Some = { name: string; f: File }
const sending: { now: { name: string; p: number; stop: () => void } | null } = { now: null }
const JUNK = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX|\.git|\.obsidian|\.trash|node_modules)(\/|$)/i
const TAKES = '.zip,.xlsx,.xlsm,.csv,.tsv,.docx,.md,.markdown,.html,.htm,.txt'
const some = (l: File[]): Some[] => l.map((f) => ({ name: f.webkitRelativePath || f.name, f }))
/** Everything in what was dropped, folders included. */
async function dropped(d: DataTransfer): Promise<Some[]> {
  const ents = [...d.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e)
  if (!ents.length) return some([...d.files])
  const out: Some[] = []
  const walk = async (e: FileSystemEntry, at: string): Promise<void> => {
    if (JUNK.test(e.name) || out.length > 2900) return
    if (e.isFile) { out.push({ name: at + e.name, f: await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)) }); return }
    const r = (e as FileSystemDirectoryEntry).createReader()
    for (;;) { const l = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!l.length) break; for (const x of l) await walk(x, at + e.name + '/') }
  }
  for (const e of ents) await walk(e, '')
  return out
}
/** Sends the files one import needs. The first opens the import, the last one starts the reading. */
async function sendFiles(l: Some[]): Promise<Job | null> {
  const list = l.filter((x) => !JUNK.test(x.name))
  if (!list.length || sending.now) return null
  if (list.length > 2800) { toast(L('الفولدر فيه ملفات كتير. اضغطه zip وارفعه مرة واحدة.', 'This folder has too many files. Zip it and upload it as one.'), { bad: true }); return null }
  const total = list.reduce((s, x) => s + x.f.size, 0) || 1, sent = list.map(() => 0), live = new Set<XMLHttpRequest>()
  const title = list.length === 1 ? list[0].name.split('/').pop()! : list[0].name.includes('/') ? list[0].name.split('/')[0] : nFiles(list.length)
  let job = '', off = false
  const s = (sending.now = { name: title, p: 0, stop: () => { off = true; for (const x of live) x.abort() } })
  const one = async (i: number, last: boolean): Promise<Job> => {
    if (off) throw new ApiError('stopped', 0)
    let x: XMLHttpRequest
    const say = (n: number) => { sent[i] = n; s.p = Math.min(1, sent.reduce((a, b) => a + b, 0) / total); bump('sending') }
    try { return await send(`/api/import?ws=${S.ws.id}&name=${encodeURIComponent(list[i].name)}&title=${encodeURIComponent(title)}${job ? '&job=' + job : ''}${last ? '' : '&more'}`, list[i].f, { on: say, hold: (r) => { x = r; live.add(r) } }) } finally { live.delete(x!); say(list[i].f.size) }
  }
  bump('sending')
  try {
    let j = await one(0, list.length === 1)
    job = j.id
    const mid = list.slice(1, -1).map((_, i) => i + 1)
    await Promise.all(Array.from({ length: 4 }, async () => { while (mid.length) await one(mid.shift()!, false) }))
    if (list.length > 1) j = await one(list.length - 1, true)
    if (!S.jobs.has(j.id)) S.jobs.set(j.id, j)
    return j
  } catch (e) { live.forEach((x) => x.abort()); if (job) call('import.stop', { id: job }).catch(() => {}); if ((e as ApiError).code !== 'stopped') oops(e); return null } finally { sending.now = null; bump('sending') }
}

/* ---------- the import being looked at ---------- */
const BUSY = ['up', 'read', 'write']
function useJob(id: string | null | undefined): { j: Job | null; err: string } {
  useT('job:' + id)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!id) return
    const look = () => call('import.get', { id }).then((x) => { S.jobs.set(id, x); setErr(''); bump('job:' + id) }).catch((e) => setErr(e.code || 'server'))
    look()
    // News comes by itself; this covers a connection that dropped in the middle.
    const t = setInterval(() => { if (BUSY.includes(S.jobs.get(id)?.state)) look() }, 4000)
    return () => clearInterval(t)
  }, [id])
  return { j: (id && S.jobs.get(id)) || null, err }
}
const at = () => new URL(R.path, location.origin).searchParams.get('job')
/** Said to someone who went on to other pages while it worked. */
export function jobNews(j: Job) {
  if (at() === j.id || j.into || (j.state !== 'done' && j.state !== 'fail')) return
  toast(j.state === 'done' ? L(`خلص استيراد "${iso(fname(j.name))}"`, `"${iso(fname(j.name))}" is imported`) : L(`استيراد "${iso(fname(j.name))}" ماكملش`, `"${iso(fname(j.name))}" was not imported`), { bad: j.state === 'fail', ms: 9000, act: { label: L('شوفه', 'View'), f: () => go('/import?job=' + j.id) } })
}
const run = async (j: Job, o: any) => { const r = await tryIt(call('import.run', { id: j.id, ...o })); if (r && BUSY.includes(r.state) && BUSY.concat('ready').includes(S.jobs.get(j.id)?.state)) { S.jobs.set(j.id, r); bump('job:' + j.id) } return !!r }

/* ---------- the page ---------- */
const Back = ({ f, text }: { f: () => void; text?: string }) => <button className="im-back" onClick={f}>{rtl() ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}{text || L('استيراد', 'Import')}</button>
export function ImportPage() {
  useRoute(); useT('sending')
  const q = new URL(R.path, location.origin).searchParams
  const job = q.get('job'), from = q.get('from'), to = q.get('to')
  const [over, setOver] = useState(false)
  const take = async (l: Some[]) => { if (!l.length) return; const j = await sendFiles(l); if (j) setQuery({ job: j.id, from: null }) }
  const free = !job && !sending.now && !isGuest()
  const now = useRef(take); now.current = take
  useEffect(() => {
    if (!free) return
    // The whole window takes files, so a drop that lands beside the box is not lost.
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const ov = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(true) } }, lv = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const dr = (e: DragEvent) => { setOver(false); if (has(e)) { e.preventDefault(); dropped(e.dataTransfer!).then((l) => now.current(l)).catch(oops) } }
    addEventListener('dragover', ov); addEventListener('dragleave', lv); addEventListener('drop', dr)
    return () => { removeEventListener('dragover', ov); removeEventListener('dragleave', lv); removeEventListener('drop', dr) }
  }, [free])
  if (isGuest()) return <div className="empty"><Download size={34} strokeWidth={1.5} /><h3>{L('الاستيراد لأعضاء مساحة العمل', 'Importing is for workspace members')}</h3></div>
  if (sending.now) return <Working title={L('الملف بيترفع', 'Uploading your file')} name={sending.now.name} p={sending.now.p} stop={sending.now.stop} note={L('سيب الصفحة دي مفتوحة لحد ما الرفع يخلص.', 'Keep this page open until the upload ends.')} />
  if (job) return <JobView key={job} id={job} to={to} />
  if (from === 'key') return <ByKey />
  if (from === 'file' || from === 'template') return <Guide kind={from} take={take} over={over} />
  return <Start take={take} over={over} to={to} />
}
function Drop({ take, over, big, notion }: { take: (l: Some[]) => void; over: boolean; big?: boolean; notion?: boolean }) {
  const pick = async (folder = false) => take(some(await pickFiles(folder ? '' : notion ? '.zip' : TAKES, true, folder)))
  return <div className={cx('im-drop', over && 'on', big && 'big')} onClick={() => pick()}>
    <span className="im-up"><Upload size={22} /></span><b>{over ? L('سيبه هنا', 'Drop it here') : L('اسحب الملف هنا', 'Drag your file here')}</b>
    <p>{notion ? L('الملف المضغوط اللي نزل من Notion، أو أكتر من ملف لو نزل مقسوم', 'The zip that came from Notion, or all of its parts if it came in several') : L('ملف Notion المضغوط، أو Excel وCSV وWord وMarkdown وHTML', 'A Notion export, or Excel, CSV, Word, Markdown and HTML')}</p>
    <div className="row" onClick={(e) => e.stopPropagation()}><button className="btn main" onClick={() => pick()}>{L('اختار ملف', 'Choose a file')}</button>{!notion && <button className="btn line" onClick={() => pick(true)}><FolderOpen size={16} />{L('فولدر', 'Folder')}</button>}</div>
  </div>
}
function Start({ take, over, to }: { take: (l: Some[]) => void; over: boolean; to: string | null }) {
  const [feeds, setFeeds] = useState<FeedKind[]>([]), [web, setWeb] = useState('')
  useEffect(() => { call('feed.kinds', {}).then((r) => setFeeds(r.list)).catch(oops) }, [])
  const card = (from: string, I: any, c: string, t: string, d: string, badge?: string) => <button className="im-card" onClick={() => setQuery({ from })}><span className={cx('im-t', c)}><I size={20} /></span><span className="sp"><b>{t}{badge && <em>{badge}</em>}</b><small>{d}</small></span></button>
  const kind = (I: any, c: string, t: string, accept: string) => <button className="im-kind" onClick={async () => take(some(await pickFiles(accept, true)))}><span className={cx('im-t s', c)}><I size={17} /></span>{t}</button>
  return <div className="plainpage im"><header><h1>{L('استيراد', 'Import')}</h1><p className="mut">{L('هات صفحاتك وجداولك، وراجع كل حاجة قبل ما تتضاف.', 'Bring your pages and databases in, and check everything before it is added.')}</p></header>
    <Drop take={take} over={over} big />
    <h2>{L('من Notion', 'From Notion')}</h2>
    <div className="im-cards">
      {card('key', KeyRound, 'c-orange', L('بمفتاح', 'With a key'), L('بيجيب المعادلات وطرق العرض والفلاتر والقوالب زي ما هي.', 'Brings formulas, views, filters and templates as they are.'), L('الأدق', 'Most complete'))}
      {card('file', FileArchive, 'c-blue', L('بملف التصدير', 'With an export file'), L('تنزّل ملف من Notion وترفعه هنا.', 'Download a file from Notion and upload it here.'))}
      {card('template', LayoutTemplate, 'c-purple', L('قالب من Notion', 'A Notion template'), L('عندك لينك قالب وعايزه هنا.', 'You have a template link and want it here.'))}
    </div>
    <h2>{L('من برامج تانية', 'From other apps')}</h2>
    <div className="im-kinds">{kind(FileSpreadsheet, 'c-green', L('Excel وCSV', 'Excel and CSV'), '.xlsx,.xlsm,.csv,.tsv')}{kind(FileText, 'c-blue', 'Word', '.docx')}{kind(NotebookText, 'c-purple', L('Markdown وObsidian', 'Markdown and Obsidian'), '.md,.markdown,.zip')}{kind(FileCode2, 'c-red', L('HTML ونصوص', 'HTML and text'), '.html,.htm,.txt,.zip')}</div>
    <h2>{L('صفحة من الويب', 'A page from the web')}</h2>
    <form className="im-key" onSubmit={(e) => { e.preventDefault(); if (web.trim()) import('./clipper.tsx').then((m) => { m.clipWin({ url: web.trim(), to }); setWeb('') }).catch(oops) }}><Globe size={18} /><input dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} value={web} placeholder="https://" aria-label={L('لينك الصفحة', 'Link of the page')} onChange={(e) => setWeb(e.target.value)} /><button className="btn main" disabled={!web.trim()}>{L('هاتها', 'Get it')}</button></form>
    <p className="im-tip">{L('بتيجي بكلامها وصورها من غير قوايم وإعلانات. ', 'It comes with its words and pictures, without menus and ads. ')}<a className="lnk" href="/import?settings=link" onClick={(e) => { e.preventDefault(); setQuery({ settings: 'link' }) }}>{L('زرار للمتصفح يحفظ أي صفحة بضغطة', 'A browser button that saves any page in one press')}</a></p>
    {!!feeds.length && <><h2>{L('جداول بتتحدّث لوحدها', 'Tables that update themselves')}</h2>
      <div className="im-kinds">{feeds.map((k) => <button key={k} className="im-kind" onClick={() => import('./feed.tsx').then((m) => m.newFeed({ kind: k, to }))}><FeedTile k={k} s />{feedName(k)}</button>)}</div></>}
    <Past />
  </div>
}

/* ---------- how to get it out of Notion ---------- */
export const K = ({ children }: { children: ReactNode }) => <span className="im-k">{children}</span>
export const Steps = ({ list }: { list: ReactNode[] }) => <ol className="im-steps">{list.map((x, i) => <li key={i}><i>{i + 1}</i><div>{x}</div></li>)}</ol>
function Guide({ kind, take, over }: { kind: 'file' | 'template'; take: (l: Some[]) => void; over: boolean }) {
  const exp: ReactNode[] = lang === 'ar'
    ? [<>افتح الصفحة في Notion، ومن <K>•••</K> فوق اختار <K>Export</K>.</>, <>خلي النوع <K>HTML</K>، وشغّل <K>Include subpages</K>، ودوس <K>Export</K>.</>, <>ارفع الملف المضغوط هنا زي ما نزل، من غير ما تفكّه.</>]
    : [<>Open the page in Notion. From <K>•••</K> at the top choose <K>Export</K>.</>, <>Set the format to <K>HTML</K>, turn on <K>Include subpages</K>, and press <K>Export</K>.</>, <>Upload the zip here as it came. No need to unpack it.</>]
  const tpl: ReactNode[] = lang === 'ar'
    ? [<>افتح لينك القالب ودوس <K>Duplicate</K>، فينزل نسخة منه في مساحتك على Notion.</>, <>هات النسخة دي بالمفتاح، فيجي بمعادلاته وطرق عرضه وقوالبه كاملة.</>]
    : [<>Open the template link and press <K>Duplicate</K>. A copy lands in your own Notion workspace.</>, <>Bring that copy in with a key, so it keeps its formulas, views and inner templates.</>]
  return <div className="plainpage narrow im"><Back f={() => setQuery({ from: null })} />
    <header><h1>{kind === 'file' ? L('من Notion بملف التصدير', 'From Notion with an export file') : L('قالب من Notion', 'A Notion template')}</h1>{kind === 'file' && <p className="mut">{L('المعادلات بتيجي بقيمها بس، والجداول بعرض واحد. لو محتاجهم كاملين استخدم ', 'Formulas arrive as plain values, and databases with one view. To keep them in full, use ')}<button className="lnk" onClick={() => setQuery({ from: 'key' })}>{L('المفتاح', 'a key')}</button>.</p>}</header>
    <Steps list={kind === 'file' ? exp : tpl} />
    {kind === 'file' ? <><Drop take={take} over={over} notion /><p className="im-tip">{L('عايز مساحة العمل كلها؟ من إعدادات Notion، تبويب General، اختار Export all workspace content، وهيوصلك لينك بالإيميل.', 'Want the whole workspace? In Notion settings, under General, choose Export all workspace content. A link arrives by email.')}</p></>
      : <><div className="row"><button className="btn main" onClick={() => setQuery({ from: 'key' })}><KeyRound size={16} />{L('كمّل بالمفتاح', 'Continue with a key')}</button><button className="btn line" onClick={() => setQuery({ from: 'file' })}>{L('بملف التصدير', 'Use an export file')}</button></div><p className="im-tip">{L('القالب بيفضل ملك اللي عمله. راجع شروطه قبل ما تشاركه بره فريقك.', 'A template still belongs to whoever made it. Check its terms before sharing it outside your team.')}</p></>}
  </div>
}
function ByKey() {
  const [t, setT] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const start = async () => { setBusy(true); setErr(''); try { const j = await call('import.notion', { ws: S.ws.id, token: t }); S.jobs.set(j.id, j); setQuery({ job: j.id, from: null }) } catch (e: any) { setErr(e.message); setBusy(false) } }
  const link = <a className="lnk" href="https://www.notion.so/developers/tokens" target="_blank" rel="noopener noreferrer">{L('صفحة المفاتيح في Notion', 'the tokens page in Notion')}</a>
  return <div className="plainpage narrow im"><Back f={() => setQuery({ from: null })} />
    <header><h1>{L('من Notion بمفتاح', 'From Notion with a key')}</h1><p className="mut">{L('المفتاح بيخلينا نقرا صفحاتك زي ما إنت شايفها، من غير ما نغير فيها أي حاجة.', 'A key lets us read your pages the way you see them, without changing anything there.')}</p></header>
    <Steps list={lang === 'ar'
      ? [<>افتح {link} ودوس <K>New token</K>.</>, <>اكتب أي اسم، وسيب صلاحية القراءة شغالة، واختار أقصر مدة.</>, <>دوس <K>Create token</K>، وانسخ المفتاح والصقه هنا:</>]
      : [<>Open {link} and press <K>New token</K>.</>, <>Type any name, leave reading turned on, and pick the shortest expiry.</>, <>Press <K>Create token</K>, copy the key and paste it here:</>]} />
    <form className="im-key" onSubmit={(e) => { e.preventDefault(); if (t.trim() && !busy) start() }}><KeyRound size={17} /><input autoFocus className="ltr" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={t} placeholder="ntn_…" onChange={(e) => { setT(e.target.value); setErr('') }} /><Ib tip={show ? L('اخفيه', 'Hide') : L('وريه', 'Show')} onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</Ib><button className="btn main" disabled={!t.trim() || busy}>{busy ? <Spin size={16} /> : null}{L('اعرض صفحاتي', 'Show my pages')}</button></form>
    {err && <p className="im-err"><CircleAlert size={16} />{err}</p>}
    <p className="im-tip">{L('المفتاح مابيتحفظش. بيتنسي أول ما الاستيراد يخلص، وتقدر تمسحه من Notion بعدها.', 'The key is never saved. It is forgotten when the import ends, and you can delete it in Notion afterwards.')}</p>
  </div>
}

/* ---------- while it works ---------- */
const outOf = (j: Job) => (j.of ? L(`${j.n.toLocaleString('en')} من ${j.of.toLocaleString('en')}`, `${j.n.toLocaleString('en')} of ${j.of.toLocaleString('en')}`) : undefined)
export const Bar = ({ p }: { p: number | null }) => <div className={cx('im-bar', p == null && 'any')} role="progressbar" aria-valuenow={p == null ? undefined : Math.round(p * 100)}><i style={p == null ? undefined : { width: `${Math.max(2, p * 100)}%` }} /></div>
function Working({ title, name, p, sub, note, stop }: { title: string; name: string; p: number | null; sub?: string; note?: string; stop?: () => void }) {
  return <div className="im-mid"><span className="im-up"><Spin size={24} /></span><h1>{title}</h1><p className="mut ell" dir="auto">{fname(name)}</p><Bar p={p} /><p className="dim num">{sub || (p != null ? `${Math.round(p * 100)}%` : ' ')}</p>{note && <p className="mut">{note}</p>}{stop && <button className="btn" onClick={stop}>{L('وقّف', 'Stop')}</button>}</div>
}
function JobView({ id, to }: { id: string; to: string | null }) {
  const { j, err } = useJob(id)
  const again = () => setQuery({ job: null, from: null })
  if (err && !j) return <Failed code={err} again={again} />
  if (!j) return <Loading />
  if (BUSY.includes(j.state)) {
    const notion = j.kind === 'notion', look = notion && !j.count?.pages && !j.count?.dbs && j.state === 'read' && !j.of
    return <Working name={j.name} title={j.state === 'write' ? L('بنضيف الصفحات', 'Adding the pages') : look ? L('بنشوف إيه المتاح في Notion', 'Looking at what is in Notion') : notion ? L('بنقرا من Notion', 'Reading from Notion') : L('بنقرا الملف', 'Reading your file')}
      p={j.of && !(notion && j.state === 'read') ? j.n / j.of : null} sub={notion && j.state === 'read' && j.n ? L(`قرينا ${j.n.toLocaleString('en')} لحد دلوقتي`, `${j.n.toLocaleString('en')} read so far`) : outOf(j)}
      note={L('تقدر تسيب الصفحة وترجع، الشغل هيكمل لوحده.', 'You can leave this page and come back. It keeps going.')} stop={() => tryIt(call('import.stop', { id }))} />
  }
  if (j.state === 'ready') return j.tree ? <Choose j={j} to={to} again={again} /> : <Look j={j} to={to} again={again} />
  if (j.state === 'done' || j.state === 'back') return <Done j={j} again={again} />
  return <Failed code={j.err || 'stopped'} again={again} />
}
const Failed = ({ code, again }: { code: string; again: () => void }) => <div className="im-mid"><span className={cx('im-up', code !== 'stopped' && 'bad')}>{code === 'stopped' ? <X size={24} /> : <CircleAlert size={24} />}</span><h1>{code === 'stopped' ? L('الاستيراد وقف', 'Import stopped') : L('الاستيراد ماكملش', 'The import did not finish')}</h1><p className="mut">{errText(code)}</p><button className="btn main" onClick={again}>{L('ابدأ من جديد', 'Start again')}</button></div>

/* ---------- checking before anything is made ---------- */
export function useSpot(to: string | null): [Spot, (s: Spot) => void] {
  const [s, set] = useState<Spot>(() => { const p = to ? S.pages.get(to) || refOf(to) : null; return p ? pageSpot(p as any) : mySpot() })
  return [s, set]
}
function Foot({ spot, setSpot, yes, off, on, again, children }: { spot: Spot; setSpot: (s: Spot) => void; yes: string; off?: boolean; on: () => Promise<any>; again: () => void; children?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  return <footer className="im-foot"><span className="mut">{L('هيتحط في', 'Goes into')}</span><button className="btn line" onClick={(e) => wherePop(e.currentTarget, setSpot, { place: L('يتحط فين؟', 'Where should it go?'), skip: (p) => p.kind === 'db' })}>{spot.icon}<span className="ell" dir="auto">{spot.text}</span><ChevronDown size={14} /></button>{children}<span className="sp" />
    <button className="btn ghost" onClick={again}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={off || busy} onClick={async () => { setBusy(true); await on(); setBusy(false) }}>{busy ? <Spin size={16} /> : null}{yes}</button></footer>
}
function Look({ j, to, again }: { j: Job; to: string | null; again: () => void }) {
  const [spot, setSpot] = useSpot(to)
  const [who, setWho] = useState<Record<string, string | null>>(() => Object.fromEntries((j.people || []).map((p) => [p.key, p.uid])))
  const [cols, setCols] = useState<Record<string, Col[]>>(() => Object.fromEntries((j.tables || []).map((t) => [t.key, t.cols])))
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries((j.tables || []).map((t) => [t.key, t.title])))
  const [more, setMore] = useState(false)
  const roots = j.roots || [], tabs = j.tables || []
  // A workbook's page holds its sheets, so the sheets do not count as top pages.
  const tops = roots.length + tabs.filter((t) => !t.key.includes('#') || !roots.length).length
  const [wrap, setWrap] = useState(tops > 3)
  const total = { pages: j.count?.pages || 0, dbs: (j.count?.dbs || 0) + tabs.length, rows: (j.count?.rows || 0) + tabs.reduce((s, t) => s + t.rows, 0) }
  const name = j.name.replace(/\.\w{2,5}$/, '')
  const cancel = () => { call('import.stop', { id: j.id }).catch(() => {}); again() }
  return <div className="plainpage im"><Back f={cancel} />
    <header><h1>{L('راجع قبل ما نضيف', 'Check before it is added')}</h1><p className="mut"><span dir="auto">{fname(j.name)}</span> · {L('لقينا ', '')}{sum(total)}{L('', ' found')}</p></header>
    {!!roots.length && <section className="im-box"><h3>{L('الصفحات', 'Pages')}</h3><div className="im-roots">{roots.slice(0, more ? 100 : 9).map((r, i) => <span key={i}><PIcon icon={r.icon} kind={r.kind} s={18} /><span className="ell" dir="auto">{r.title || UNTITLED()}</span></span>)}</div>{roots.length > 9 && <button className="lnk" onClick={() => setMore(!more)}>{more ? L('اعرض أقل', 'Show fewer') : L(`اعرض الباقي (${roots.length - 9})`, `Show ${roots.length - 9} more`)}</button>}</section>}
    {tabs.map((t, i) => <Sheet key={t.key} t={t} open={i < 2} cols={cols[t.key]} set={(c) => setCols((x) => ({ ...x, [t.key]: c }))} name={names[t.key]} setName={(n) => setNames((x) => ({ ...x, [t.key]: n }))} />)}
    {!!j.people?.length && <Match list={j.people} who={who} set={(k, u) => setWho((x) => ({ ...x, [k]: u }))} />}
    <Notes l={(j.notes || []).filter((n) => ['formula_flat', 'rollup_flat', 'relation_out', 'unread'].includes(n.k))} />
    <Foot spot={spot} setSpot={setSpot} again={cancel} yes={L('ضيفهم', 'Import')} off={!roots.length && tabs.every((t) => cols[t.key].every((c) => c.type === 'skip'))} on={() => run(j, { to: placeOf(spot), people: who, cols, names, wrap: wrap ? name : false })}>
      {tops > 1 && <label className="row im-wrap"><Sw on={wrap} set={setWrap} /><span className="ell">{L('جوه صفحة واحدة باسم ', 'Inside one page named ')}<b dir="auto">{name}</b></span></label>}
    </Foot>
  </div>
}

/* ---------- a table's columns ---------- */
const KINDS: PropType[] = ['text', 'number', 'select', 'multi', 'status', 'date', 'person', 'checkbox', 'url', 'email', 'phone', 'files']
export function Sheet({ t, open, cols, set, name, setName, icon, tag, can }: { t: Tab; open: boolean; cols: Col[]; set: (c: Col[]) => void; name: string; setName: (n: string) => void; icon?: ReactNode; /** Said beside the name in place of the number of rows. */ tag?: string; /** The types one column may take, when it is not free to be anything. */ can?: (i: number) => PropType[] }) {
  const [on, setOn] = useState(open)
  const put = (i: number, x: Partial<Col>) => set(cols.map((c, k) => (k === i ? { ...c, ...x } : x.type === 'title' && c.type === 'title' ? { ...c, type: 'text' } : c)))
  const kinds = (i: number, c: Col): Item[] => [
    { text: L('اسم الصف', 'Row name'), icon: <TypeIcon t="title" />, on: c.type === 'title', f: () => put(i, { type: 'title' }) }, { sep: true },
    ...(can ? can(i) : KINDS).map((k): Item => ({ text: typeName(k), icon: <TypeIcon t={k} />, on: c.type === k, f: () => put(i, { type: k }) })),
    ...(c.type === 'date' && (!can || c.order) ? [{ sep: true }, { text: L('اليوم قبل الشهر (31/12)', 'Day first (31/12)'), on: c.order !== 'mdy', f: () => put(i, { order: 'dmy' }) }, { text: L('الشهر قبل اليوم (12/31)', 'Month first (12/31)'), on: c.order === 'mdy', f: () => put(i, { order: 'mdy' }) }] as Item[] : []),
    { sep: true }, { text: L('متجيبش العمود ده', 'Leave this column out'), icon: <X />, on: c.type === 'skip', off: c.type === 'title', f: () => put(i, { type: 'skip' }) },
  ]
  return <section className="im-box im-sheet"><header className="row">{!icon && <Ib onClick={() => setOn(!on)} aria-expanded={on} aria-label={L('الأعمدة', 'Columns')}><ChevronDown size={16} className={cx(!on && 'flip')} /></Ib>}{icon || <FileSpreadsheet size={18} className="dim" />}<input className="inp" dir="auto" value={name} onChange={(e) => setName(e.target.value)} aria-label={L('اسم الجدول', 'Database name')} /><small className="dim">{tag || nRows(t.rows)}</small></header>
    {on && <div className="im-tab"><table><thead><tr>{cols.map((c, i) => <th key={i} className={cx(c.type === 'skip' && 'off')}><input dir="auto" value={c.name} disabled={c.type === 'skip'} onChange={(e) => put(i, { name: e.target.value })} aria-label={L('اسم العمود', 'Column name')} /><button onClick={(e) => menu(e.currentTarget, kinds(i, c), { w: 220 })}>{c.type === 'skip' ? <><X size={14} />{L('مش هييجي', 'Left out')}</> : <><TypeIcon t={c.type} s={14} />{c.type === 'title' ? L('اسم الصف', 'Row name') : typeName(c.type)}</>}<ChevronDown size={13} /></button></th>)}</tr></thead>
      <tbody>{t.top.map((r, n) => <tr key={n}>{cols.map((c, i) => <td key={i} className={cx(c.type === 'skip' && 'off', c.type === 'title' && 'b')}><span dir="auto">{r[i]}</span></td>)}</tr>)}</tbody></table></div>}
  </section>
}

/* ---------- people ---------- */
function Match({ list, who, set, title, text }: { list: Who[]; who: Record<string, string | null>; set: (k: string, u: string | null) => void; title?: string; text?: string }) {
  const lost = list.filter((p) => !who[p.key])
  const [all, setAll] = useState(false)
  const first = useMemo(() => new Set(list.filter((p) => !p.uid).map((p) => p.key)), [])
  const shown = all ? list : list.filter((p) => first.has(p.key)).slice(0, 8)
  return <section className="im-box"><h3>{title || L('الأشخاص', 'People')}</h3><p className="mut">{text || (lost.length ? L(`اتعرفنا على ${list.length - lost.length} من ${list.length}. الباقي اختارلهم حساب هنا، أو سيبهم وتقدر توصلهم بعدين.`, `${list.length - lost.length} of ${list.length} recognised. Pick an account for the rest, or leave them and match them later.`) : L(`اتعرفنا على ${nPeople(list.length)}.`, `${nPeople(list.length)} recognised.`))}</p>
    <div className="im-who">{shown.map((p) => { const u = who[p.key] ? person(who[p.key]!) : null; return <div key={p.key}><div className="sp"><b className="ell" dir="auto">{p.name}</b>{p.email && p.email !== p.name && <small className="dim ell"><span className="ltr">{p.email}</span></small>}</div><button className={cx('btn sm', u ? 'line' : '')} onClick={(e) => pop(e.currentTarget, (cl) => <PeoplePick one value={u ? [u.id] : []} close={cl} set={(v) => set(p.key, v[0] || null)} />, { w: 280 })}>{u ? <><Face p={u} s={20} tip={false} /><span dir="auto">{u.name}</span></> : <><Plus size={14} />{L('اختار الشخص', 'Pick a person')}</>}</button></div> })}</div>
    {shown.length < list.length ? <button className="lnk" onClick={() => setAll(true)}>{L(`اعرض الكل (${list.length})`, `Show all ${list.length}`)}</button> : null}
  </section>
}

/* ---------- what is in the Notion workspace ---------- */
function Choose({ j, to, again }: { j: Job; to: string | null; again: () => void }) {
  const items = j.tree!.items
  const [spot, setSpot] = useSpot(to)
  const [on, setOn] = useState<Set<string>>(new Set()), [open, setOpen] = useState<Set<string>>(new Set()), [q, setQ] = useState(''), [n, setN] = useState(200)
  const by = useMemo(() => { const at = new Map(items.map((i) => [i.id, i])), kids = new Map<string, TreeI[]>(); for (const i of items) { const k = i.up || ''; const l = kids.get(k); if (l) l.push(i); else kids.set(k, [i]) } return { at, kids } }, [items])
  const above = (i: TreeI): boolean => { for (let p = i.up, k = 0; p && k < 60; p = by.at.get(p)?.up || null, k++) if (on.has(p)) return true; return false }
  const roots = by.kids.get('') || []
  const picked = [...on].filter((id) => { const i = by.at.get(id); return i && !above(i) })
  const flip = (id: string) => setOn((s) => { const x = new Set(s); if (!x.delete(id)) x.add(id); return x })
  const [wrap, setWrap] = useState(false)
  const row = (i: TreeI, d: number): ReactNode => {
    const up = above(i), k = by.kids.get(i.id) || [], is = open.has(i.id)
    return <div key={i.id}><label className={cx('im-n', up && 'up')} style={{ paddingInlineStart: 10 + d * 22 }}>
      <button className={cx('ib s', !k.length && 'hide')} onClick={(e) => { e.preventDefault(); setOpen((s) => { const x = new Set(s); if (!x.delete(i.id)) x.add(i.id); return x }) }} aria-label={L('اللي جواها', 'Pages inside')} aria-expanded={is}><ChevronDown size={14} className={cx(!is && 'flip')} /></button>
      <input type="checkbox" checked={up || on.has(i.id)} disabled={up} onChange={() => flip(i.id)} /><PIcon icon={i.icon} kind={i.kind} s={18} /><span className="sp ell" dir="auto">{i.title || UNTITLED()}</span>{!!i.et && <small className="dim">{ago(i.et)}</small>}</label>
      {is && k.map((x) => row(x, d + 1))}</div>
  }
  const f = fold(q.trim()), hits = f ? items.filter((i) => fold(i.title).includes(f)) : null
  const crumbs = (i: TreeI) => { const l: string[] = []; for (let p = i.up, k = 0; p && k < 20; p = by.at.get(p)?.up || null, k++) l.unshift(by.at.get(p)?.title || UNTITLED()); return l.join(' / ') }
  const list = hits || roots, allOn = !!roots.length && roots.every((r) => on.has(r.id))
  const cancel = () => { call('import.stop', { id: j.id }).catch(() => {}); again() }
  return <div className="plainpage im"><Back f={cancel} />
    <header><h1>{L('تجيب إيه من Notion؟', 'What should come over?')}</h1><p className="mut"><span dir="auto">{j.name}</span> · {L('أي صفحة تختارها بتيجي بكل اللي جواها.', 'Each page you pick comes with everything inside it.')}</p></header>
    <section className="im-box im-tree"><div className="row"><div className="msearch"><Search size={15} /><input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setN(200) }} placeholder={L('ابحث في صفحاتك', 'Search your pages')} /></div>{!hits && <button className="btn sm ghost" onClick={() => setOn(allOn ? new Set() : new Set(roots.map((r) => r.id)))}>{allOn ? L('شيل الكل', 'Clear all') : L('اختار الكل', 'Select all')}</button>}</div>
      <div className="im-l">{list.slice(0, n).map((i) => (hits ? <label key={i.id} className={cx('im-n', above(i) && 'up')}><input type="checkbox" checked={above(i) || on.has(i.id)} disabled={above(i)} onChange={() => flip(i.id)} /><PIcon icon={i.icon} kind={i.kind} s={18} /><span className="sp"><span className="ell" dir="auto">{i.title || UNTITLED()}</span><small className="dim ell" dir="auto">{crumbs(i)}</small></span></label> : row(i, 0)))}
        {!list.length && <p className="mempty">{L('مفيش نتايج', 'No results')}</p>}{list.length > n && <button className="btn ghost wide" onClick={() => setN(n + 400)}>{L(`اعرض الباقي (${list.length - n})`, `Show ${list.length - n} more`)}</button>}</div></section>
    {j.tree!.more && <p className="im-tip">{L('مساحة العمل كبيرة، فعرضنا أحدث 10,000 صفحة.', 'This workspace is large, so the latest 10,000 pages are listed.')}</p>}
    <Foot spot={spot} setSpot={setSpot} again={cancel} off={!picked.length} yes={picked.length ? L(`هات ${nPages(picked.length)}`, `Import ${nPages(picked.length)}`) : L('اختار صفحة الأول', 'Pick a page first')} on={() => run(j, { to: placeOf(spot), pick: picked.map((id) => `${by.at.get(id)!.kind}:${id}`), wrap: wrap && picked.length > 1 ? j.name : false })}>
      {picked.length > 1 && <label className="row im-wrap"><Sw on={wrap} set={setWrap} /><span className="ell">{L('جوه صفحة واحدة باسم ', 'Inside one page named ')}<b dir="auto">{j.name}</b></span></label>}
    </Foot>
  </div>
}

/* ---------- when it ends ---------- */
function Notes({ l }: { l: { k: string; n: number; of: string[] }[] }) {
  const [on, setOn] = useState<string | null>(null)
  const list = l.filter((n) => NOTES[n.k])
  if (!list.length) return null
  return <section className="im-box"><h3>{L('محتاج نظرة منك', 'Worth a look')}</h3><div className="im-notes">{list.map((n) => { const w = NOTES[n.k], why = L(w[2], w[3]); return <div key={n.k}><button onClick={() => setOn(on === n.k ? null : n.k)} aria-expanded={on === n.k}><span className="sp"><b>{L(w[0], w[1])}</b>{why && <small>{why}</small>}</span><span className="im-num num">{n.n}</span><ChevronDown size={15} className={cx('dim', on !== n.k && 'flip')} /></button>{on === n.k && <ul>{n.of.map((o, i) => <li key={i} dir="auto">{o}</li>)}{n.n > n.of.length && !!n.of.length && <li className="dim">{L(`و${n.n - n.of.length} كمان`, `and ${n.n - n.of.length} more`)}</li>}</ul>}</div> })}</div></section>
}
async function undoJob({ id, name, into }: { id: string; name: string; into?: string }, then: () => void) {
  const of = iso(fname(name))
  if (!(await ask({ title: L('نرجّع الاستيراد ده؟', 'Take this import back?'), text: into ? L(`الصفوف اللي اتضافت من "${of}" هتنتقل للمهملات، واللي اتحدّث هيرجع زي ما كان. اللي حد عدّله بعدها هيفضل زي ما هو.`, `Rows added from "${of}" move to the trash, and rows it updated go back to what they were. Anything changed since then stays.`) : L(`كل اللي جه من "${of}" هينتقل للمهملات، وتقدر ترجّعه من هناك.`, `Everything that came from "${of}" moves to the trash. You can restore it from there.`), yes: L('رجّعه', 'Take it back'), danger: true }))) return
  const r = await tryIt(call('import.undo', { id }))
  if (!r) return
  const j = S.jobs.get(id)
  if (j) { S.jobs.set(id, { ...j, state: 'back' }); bump('job:' + id) }
  toast(into ? L('الجدول رجع زي ما كان', 'The database is back to how it was') : L('اتنقل للمهملات', 'Moved to trash'))
  then()
}
function Done({ j, again }: { j: Job; again: () => void }) {
  useT('tree')
  const lost = (j.people || []).filter((p) => !p.uid)
  const back = j.state === 'back', cut = !!j.into && j.n < j.of
  const made = (j.made || []).map((id) => S.pages.get(id) || refOf(id)).filter((p): p is NonNullable<typeof p> => !!p && !('none' in p && p.none))
  const first = made[0] || (j.into ? refOf(j.into) : null)
  if (back) return <div className="im-mid"><span className="im-up"><RotateCcw size={24} /></span><h1>{L('الاستيراد اترجع', 'This import was taken back')}</h1><p className="mut">{j.into ? L('الصفوف اللي ضافها في المهملات، واللي غيّره رجع زي ما كان.', 'The rows it added are in the trash, and what it changed is back.') : L('كل اللي جه منه في المهملات.', 'Everything it brought is in the trash.')}</p><div className="row"><button className="btn" onClick={() => go('/trash')}>{L('افتح المهملات', 'Open trash')}</button><button className="btn main" onClick={again}>{L('استورد من جديد', 'Import again')}</button></div></div>
  return <div className="plainpage narrow im"><Back f={again} />
    <div className="im-done"><span className="im-up ok"><Check size={26} /></span><h1>{cut ? L('الاستيراد وقف في النص', 'Stopped part of the way') : L('كله وصل', 'Everything is in')}</h1><p className="mut">{j.into ? rowsIn(j) : sum(j.count)}</p></div>
    {!!made.length && <div className="im-made">{made.slice(0, 8).map((p) => <button key={p.id} onClick={(e) => openPage(p.id, e)}><PIcon icon={p.icon} kind={p.kind} s={20} /><span className="sp ell" dir="auto">{p.title || UNTITLED()}</span></button>)}{made.length > 8 && <small className="dim">{L(`و${nPages(made.length - 8)} كمان في القايمة`, `and ${nPages(made.length - 8)} more in the sidebar`)}</small>}</div>}
    <div className="row wrap im-acts">{first && <button className="btn main" onClick={() => openPage(first.id)}>{L('افتح', 'Open')}</button>}{made.length === 1 && !j.into && !(S.pages.get(made[0].id)?.opt.template) && <button className="btn" onClick={() => keepWin(made[0].id)}><LayoutTemplate size={15} />{L('احفظه كقالب للفريق', 'Keep as a team template')}</button>}<button className="btn" onClick={again}>{L('استورد حاجة تانية', 'Import something else')}</button><span className="sp" /><button className="btn ghost red" onClick={() => undoJob(j, () => {})}><RotateCcw size={15} />{L('رجّع الاستيراد', 'Undo import')}</button></div>
    <Notes l={j.notes || []} />
    {!!lost.length && <Later id={j.id} list={lost} />}
  </div>
}
/** People the import named who had no account here, to match once they do. */
function Later({ id, list, done }: { id: string; list: Who[]; done?: () => void }) {
  const guess = (p: Who) => people().find((u) => p.email && u.email === p.email.toLowerCase())?.id || people().find((u) => fold(u.name).trim() === fold(p.name).trim())?.id || null
  const [who, setWho] = useState<Record<string, string | null>>(() => Object.fromEntries(list.map((p) => [p.key, guess(p)])))
  const [left, setLeft] = useState(list), [busy, setBusy] = useState(false)
  const n = left.filter((p) => who[p.key]).length
  const mails = left.filter((p) => p.email && !who[p.key]).map((p) => p.email!)
  if (!left.length) return null
  return <div className="im-later"><Match key={left.length} list={left} who={who} set={(k, u) => setWho((x) => ({ ...x, [k]: u }))} title={L('أشخاص مالهمش حساب هنا', 'People without an account here')} text={L('أماكنهم فاضية دلوقتي. اختار حساب كل واحد، ولو لسه ماعندوش حساب ادعوه ووصّله بعدين.', 'Their places are empty for now. Pick an account for each, or invite them and match them later.')} />
    <div className="row wrap"><button className="btn main" disabled={!n || busy} onClick={async () => { setBusy(true); const r = await tryIt(call('import.people', { id, map: Object.fromEntries(Object.entries(who).filter(([, u]) => u)) })); setBusy(false); if (r) { toast(r.n ? L(`الأشخاص اتحطوا في ${nRows(r.n)}`, `People filled in on ${nRows(r.n)}`) : L('اتوصلوا بحساباتهم', 'Matched to their accounts')); const rest = left.filter((p) => !who[p.key]); setLeft(rest); if (!rest.length) done?.() } }}>{busy && <Spin size={16} />}{L('وصّلهم', 'Match them')}</button>
      {!!mails.length && (isAdmin() || S.ws.settings.membersInvite !== false) && <button className="btn" onClick={async () => { if (!(await ask({ title: L(`ندعو ${nPeople(mails.length)} لمساحة العمل؟`, `Invite ${nPeople(mails.length)} to the workspace?`), text: <span className="ltr">{mails.join(', ')}</span>, yes: L('ابعت الدعوات', 'Send invitations') }))) return; const r = await tryIt(call('member.invite', { ws: S.ws.id, emails: mails, role: 'member' })); if (r) toast(r.sent.some((x: any) => x.sent || x.ok) ? L('الدعوات اتبعتت. أول ما يدخلوا وصّلهم من صفحة الاستيراد.', 'Invitations sent. Match them from the import page once they join.') : L('الدعوات جاهزة في إعدادات الأعضاء. الإيميل مش متظبط لسه.', 'Invitations are ready under member settings. Email is not set up yet.')) }}><Users size={16} />{L('ادعوهم', 'Invite them')}</button>}</div></div>
}
function Past() {
  const [l, setL] = useState<any[]>([])
  const load = () => { call('import.jobs', { ws: S.ws.id }).then(setL).catch(() => {}) }
  useEffect(() => { load(); return undefined }, [S.ws.id])
  if (!l.length) return null
  const match = async (id: string) => { const j: Job | undefined = await tryIt(call('import.get', { id })); const lost = (j?.people || []).filter((p) => !p.uid); if (lost.length) modal((close) => <><header className="wh"><b className="sp">{L('وصّل الأشخاص', 'Match people')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header><div className="wb im"><Later id={id} list={lost} done={() => { close(); load() }} /></div></>, { cls: 'mid' }); else load() }
  return <><h2>{L('استوردتها قبل كده', 'Your imports')}</h2><div className="im-past">{l.map((j) => { const p = j.pages[0], busy = BUSY.concat('ready').includes(j.state)
    return <div key={j.id}><span className={cx('im-t s', j.state === 'done' ? 'c-green' : j.state === 'fail' ? 'c-red' : 'c-gray')}>{j.state === 'ready' ? <Eye size={16} /> : busy ? <Spin size={16} /> : j.state === 'done' ? <Check size={16} /> : j.state === 'back' ? <RotateCcw size={15} /> : <X size={16} />}</span>
      <div className="sp"><b className="ell" dir="auto">{fname(j.name)}</b><small className="dim">{busy ? (j.state === 'ready' ? L('مستني مراجعتك', 'Waiting for your check') : L('شغال دلوقتي', 'Working now')) : j.state === 'fail' ? L('ماكملش', 'Did not finish') : j.state === 'back' ? L('اترجع', 'Taken back') : j.into ? rowsIn(j) : sum(j.count)} · {ago(j.ct)}</small></div>
      {busy && <button className="btn sm main" onClick={() => setQuery({ job: j.id })}>{L('كمّل', 'Continue')}</button>}
      {j.state === 'done' && <>{!!j.left && <button className="btn sm" onClick={() => match(j.id)}><Users size={14} />{L(`وصّل ${nPeople(j.left)}`, `Match ${nPeople(j.left)}`)}</button>}{p && <button className="btn sm ghost" onClick={(e) => openPage(p.id, e)}>{L('افتح', 'Open')}</button>}<Ib tip={L('رجّع الاستيراد', 'Undo import')} onClick={() => undoJob(j, load)}><RotateCcw size={15} /></Ib></>}</div> })}</div></>
}

/* ---------- rows into a database that is already there ---------- */
export function csvInto(db: string) { modal((close) => <Into db={db} close={close} />, { cls: 'mid tall' }) }
const TAKEN = (p: Prop) => EDITABLE.has(p.type) && !['relation', 'place'].includes(p.type)
function Into({ db, close }: { db: string; close: () => void }) {
  useT('sending'); useT('db:' + db)
  const [id, setId] = useState<string | null>(null)
  const { j } = useJob(id)
  const d = S.dbs.get(db)?.db
  const [key, setKey] = useState(''), [map, setMap] = useState<string[]>([]), [same, setSame] = useState(false), [over, setOver] = useState(false)
  const t = j?.tables?.find((x) => x.key === key) || j?.tables?.[0]
  const props = (d?.props || []).filter((p) => TAKEN(p) && !d?.fixed?.includes(p.id))
  useEffect(() => { if (!t) return; const used = new Set<string>(); setMap(t.cols.map((c) => { const p = props.find((x) => fold(x.name).trim() === fold(c.name).trim() && !used.has(x.id)) || (c.type === 'title' ? props.find((x) => x.type === 'title' && !used.has(x.id)) : undefined); if (p) used.add(p.id); return p?.id || 'new' })) }, [t?.key])
  const take = async (l: Some[]) => { if (l[0]) { const x = await sendFiles(l.slice(0, 1)); if (x) setId(x.id) } }
  const quit = () => { if (id && j && ['up', 'read', 'ready'].includes(j.state)) call('import.stop', { id }).catch(() => {}); close() }
  const body = (() => {
    if (sending.now || (j && BUSY.includes(j.state))) return <Working name={j?.name || sending.now?.name || ''} title={sending.now ? L('الملف بيترفع', 'Uploading your file') : j!.state === 'write' ? L('بنضيف الصفوف', 'Adding rows') : L('بنقرا الملف', 'Reading your file')} p={sending.now ? sending.now.p : j!.of ? j!.n / j!.of : null} sub={j ? outOf(j) : undefined} stop={() => (sending.now ? sending.now.stop() : call('import.stop', { id }).catch(oops))} />
    if (j?.state === 'done') return <div className="im-mid"><span className="im-up ok"><Check size={26} /></span><h1>{j.n < j.of ? L('وقفنا في النص', 'Stopped part of the way') : j.added ? L('الصفوف اتضافت', 'Rows added') : L('الصفوف اتحدّثت', 'Rows updated')}</h1><p className="mut">{rowsIn(j)}</p><div className="row">{j.n > 0 && <button className="btn ghost red" onClick={() => undoJob(j, close)}><RotateCcw size={15} />{L('رجّع', 'Undo')}</button>}<button className="btn main" onClick={close}>{L('تمام', 'Done')}</button></div></div>
    if (j?.state === 'back') return <div className="im-mid"><span className="im-up"><RotateCcw size={24} /></span><h1>{L('الاستيراد اترجع', 'Import taken back')}</h1></div>
    if (j && (j.state !== 'ready' || !t)) return <Failed code={j.state === 'ready' ? 'need_table' : j.err || 'stopped'} again={() => setId(null)} />
    if (j && t) return <><div className="wb im">{j.tables!.length > 1 && <div className="row"><span className="mut">{L('الورقة', 'Sheet')}</span><button className="btn sm line" onClick={(e) => menu(e.currentTarget, j.tables!.map((x): Item => ({ text: x.title, hint: String(x.rows), on: x.key === t.key, f: () => setKey(x.key) })))}><span dir="auto">{t.title}</span><ChevronDown size={14} /></button></div>}
      <p className="mut">{L('كل عمود في الملف يروح لأنهي عمود هنا؟', 'Which column here does each file column go to?')}</p>
      <div className="im-map">{t.cols.map((c, i) => { const p = props.find((x) => x.id === map[i]); const set = (v: string) => setMap((m) => m.map((x, k) => (k === i ? v : v !== 'new' && v !== 'skip' && x === v ? 'new' : x)))
        return <div key={i}><div className="sp"><b className="ell" dir="auto">{c.name}</b><small className="dim ell" dir="auto">{c.sample.slice(0, 3).join(lang === 'ar' ? '، ' : ', ') || L('فاضي', 'Empty')}</small></div>{rtl() ? <ArrowLeft size={15} className="dim" /> : <ArrowRight size={15} className="dim" />}
          <button className={cx('btn sm', map[i] === 'skip' ? 'ghost' : 'line')} onClick={(e) => menu(e.currentTarget, [...props.map((x): Item => ({ text: x.name, icon: <PropIcon p={x} />, on: map[i] === x.id, f: () => set(x.id) })), { sep: true }, { text: L('عمود جديد', 'New column'), icon: <Plus />, on: map[i] === 'new', f: () => set('new') }, { text: L('متجيبوش', 'Leave it out'), icon: <X />, on: map[i] === 'skip', f: () => set('skip') }], { w: 230, search: props.length > 8 })}>{p ? <><PropIcon p={p} s={15} /><span className="ell" dir="auto">{p.name}</span></> : map[i] === 'skip' ? L('متجيبوش', 'Left out') : <><Plus size={14} />{L('عمود جديد', 'New column')}</>}<ChevronDown size={13} /></button></div> })}</div>
      <label className="set-row"><span>{L('لو فيه صف بنفس الاسم، حدّثه بدل ما تضيف واحد جديد', 'If a row with the same name exists, update it instead of adding another')}</span><Sw on={same} set={setSame} /></label></div>
      <footer className="wf"><small className="dim sp">{nRows(t.rows)}</small><button className="btn" onClick={quit}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={!map.some((m) => m !== 'skip')} onClick={() => run(j, { into: db, sheet: t.key, map, key: same })}>{L('ضيف الصفوف', 'Add the rows')}</button></footer></>
    return <div className="wb im" onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); dropped(e.dataTransfer).then(take).catch(oops) }}><div className={cx('im-drop big', over && 'on')} onClick={async () => take(some(await pickFiles('.csv,.tsv,.xlsx,.xlsm')))}><span className="im-up"><FileSpreadsheet size={22} /></span><b>{over ? L('سيبه هنا', 'Drop it here') : L('اسحب ملف Excel أو CSV هنا', 'Drag an Excel or CSV file here')}</b><p>{L('هنوصل أعمدته بأعمدة الجدول، وتراجعها قبل ما نضيف حاجة.', 'Its columns are matched to this database, and you check them before anything is added.')}</p><button className="btn main">{L('اختار ملف', 'Choose a file')}</button></div></div>
  })()
  return <><header className="wh"><b className="sp">{L('ضيف صفوف من ملف', 'Add rows from a file')}{t && <small className="mut"><bdi>{fname(j!.name)}</bdi></small>}</b><Ib tip={L('إغلاق', 'Close')} onClick={quit}><X size={18} /></Ib></header>{body}</>
}
