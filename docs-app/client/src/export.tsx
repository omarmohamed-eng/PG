// Taking a page, a database or the whole workspace out as files.
import { useEffect, useState } from 'react'
import { Download, FileCode2, FileText, Hash, Printer, Table2, X } from 'lucide-react'
import { call } from './api.ts'
import { count, errText, L, size } from './i18n.ts'
import { local, S, setLocal, toast } from './store.ts'
import { cx, Ib, modal, Seg, Spin, Sw, touch } from './ui.tsx'

type As = 'print' | 'docx' | 'html' | 'md' | 'csv'
interface Info { db: boolean; pages: number; dbs: number; rows: number; files: number; bytes: number; one: number; long: boolean }
interface Set { as?: As; sub?: boolean; files?: boolean; size?: 'A4' | 'Letter'; dir?: 'tall' | 'wide' }

const KINDS: Record<As, [any, string, string, string, string]> = {
  print: [Printer, 'c-red', 'PDF', 'للطباعة، أو تبعته لحد من بره', 'To print, or to send to someone outside'],
  docx: [FileText, 'c-blue', 'Word', 'ملف واحد تكمل تعديل عليه', 'One file you can go on editing'],
  html: [FileCode2, 'c-orange', 'HTML', 'نفس شكل الصفحة، وينفع يرجع هنا تاني', 'Looks the same, and can be imported again'],
  md: [Hash, 'c-gray', 'Markdown + CSV', 'نص بسيط يفتح في أي برنامج', 'Plain text that opens anywhere'],
  csv: [Table2, 'c-green', 'CSV', 'الصفوف بس، تفتح في Excel', 'Just the rows, for Excel and Google Sheets'],
}

/** Asks for a file without leaving the page. A refusal comes back as a page inside the frame, so it can be read and said properly. */
export function fetchFile(url: string): Promise<void> {
  return new Promise((ok, no) => {
    const t = Math.random().toString(36).slice(2, 10), f = document.createElement('iframe')
    f.style.display = 'none'
    const end = (e?: Error) => { clearInterval(wait); setTimeout(() => f.remove(), e ? 0 : 120000); if (e) no(e); else ok() }
    // The answer carries this mark as soon as the file starts to arrive.
    const wait = setInterval(() => { if (document.cookie.includes('dtx=' + t)) { document.cookie = 'dtx=; max-age=0; path=/'; end() } }, 250)
    f.onload = () => { let code = 'server'; try { code = JSON.parse(f.contentDocument!.body.textContent || '').error || code } catch { /* not ours */ } end(new Error(errText(code))) }
    f.src = `${url}&t=${t}`
    document.body.append(f)
  })
}

/** The app's own fonts, so paper has the same letters as the screen. */
const fontRules = () => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules] } catch { return [] } }).filter((r) => r instanceof CSSFontFaceRule).map((r) => r.cssText).join('')
async function ready(w: Window) {
  const d = w.document, st = d.createElement('style')
  st.textContent = fontRules()
  d.head.append(st)
  const pics = [...d.images].map((i) => { i.loading = 'eager'; return i.complete ? null : new Promise((r) => { i.onload = i.onerror = r }) })
  await Promise.race([Promise.all([...pics, d.fonts.ready.then(() => d.fonts.ready)]), new Promise((r) => setTimeout(r, 20000))])
  await new Promise((r) => setTimeout(r, 120))
}
async function paper(url: string) {
  // Phones only print a page that is really open.
  const tab = touch ? window.open('', '_blank') : null
  const r = await fetch(url, { credentials: 'same-origin' }).catch(() => null)
  if (!r?.ok) { tab?.close(); throw new Error(errText(r ? (await r.json().catch(() => null))?.error || 'server' : 'offline')) }
  const html = await r.text()
  if (tab) { tab.document.open(); tab.document.write(html); tab.document.close(); await ready(tab); tab.focus(); tab.print(); return }
  document.getElementById('paper')?.remove()
  const f = document.createElement('iframe')
  f.id = 'paper'
  f.style.cssText = 'position:fixed;inset-inline-start:-9999px;top:0;width:820px;height:1100px;border:0;visibility:hidden'
  await new Promise((ok) => { f.onload = ok; f.srcdoc = html; document.body.append(f) })
  const w = f.contentWindow!
  await ready(w)
  // The file is offered under the name of the page in front.
  const was = document.title
  document.title = w.document.title || was
  const back = () => { document.title = was }
  w.addEventListener('afterprint', back, { once: true })
  w.focus(); w.print()
  setTimeout(back, 1500)
}

/** With an id: that page or database. Without one: the whole workspace. */
export const exportWin = (id?: string) => modal((close) => <Out id={id} close={close} />, { cls: 'mid' })

function Out({ id, close }: { id?: string; close: () => void }) {
  const [i, setI] = useState<Info | null>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false)
  const [o, setO] = useState<Set>(() => local<Set>('export', {})), p = id ? S.pages.get(id) : null
  useEffect(() => { if (id) call('export.info', { id }).then(setI, (e) => setBad(e.message)) }, [id])
  const put = (x: Set) => { const n = { ...o, ...x }; setO(n); setLocal('export', n) }
  const list: As[] = !id ? ['html', 'md'] : i?.db ? ['csv', 'print', 'docx', 'html', 'md'] : ['print', 'docx', 'html', 'md']
  const as = o.as && list.includes(o.as) ? o.as : list[0]
  const inner = !!i && i.pages + i.dbs - (i.db ? 1 : 0) > 0, sub = inner && as !== 'csv' && o.sub !== false
  const paperish = as === 'print' || as === 'docx', long = paperish && sub && !!i?.long
  const withFiles = (as === 'html' || as === 'md') && (!id || !!i && (sub ? i.files : i.one) > 0)
  const go = async () => {
    setBusy(true); setBad('')
    const q = `/api/export?${id ? 'id=' + id : 'ws=' + S.ws.id}&as=${as}${sub ? '&sub=1' : ''}${withFiles && o.files === false ? '&files=0' : ''}${paperish && o.size === 'Letter' ? '&size=Letter' : ''}${as === 'print' && o.dir === 'wide' ? '&dir=wide' : ''}`
    try {
      if (as === 'print') await paper(q); else { await fetchFile(q); toast(L('الملف بينزل دلوقتي', 'Your file is downloading')) }
      close()
    } catch (e: any) { setBad(e.message); setBusy(false) }
  }
  const inside = i && [i.pages > 0 && count(i.pages, ['صفحة واحدة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages']), i.dbs - (i.db ? 1 : 0) > 0 && count(i.dbs - (i.db ? 1 : 0), ['جدول واحد', 'جدولين', 'جداول', 'جدول'], ['database', 'databases']), i.rows > 0 && !i.db && count(i.rows, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])].filter(Boolean).join(L('، ', ', '))
  const name = p?.title || (id ? L('من غير عنوان', 'Untitled') : S.ws.name)
  return <>
    <header className="wh"><b className="sp">{id ? (i?.db ? L('تنزيل الجدول', 'Export database') : L('تنزيل الصفحة', 'Export page')) : L('تنزيل مساحة العمل', 'Export workspace')}<small><bdi>{name}</bdi></small></b><Ib tip={L('اقفل', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb">
      <div className="ex-kinds" role="radiogroup">{list.map((k) => { const [I, c, t, ar, en] = KINDS[k]; return <button key={k} role="radio" aria-checked={as === k} className={cx('ex-kind', as === k && 'on')} onClick={() => put({ as: k })}><span className={cx('im-t', c)}><I size={19} /></span><span><b>{t}</b><small>{L(ar, en)}</small></span></button> })}</div>
      <div className="ex-sets">
        {inner && as !== 'csv' && <label><span><b>{i!.db ? L('محتوى الصفوف', 'What is inside the rows') : L('الصفحات اللي جواها', 'Pages inside it')}</b><small>{inside}</small></span><Sw on={sub} set={(v) => put({ sub: v })} /></label>}
        {withFiles && <label><span><b>{L('الصور والملفات المرفقة', 'Pictures and attached files')}</b><small>{!id ? L('ممكن الملف يكبر جدا لو فيه فيديوهات.', 'The file can get very large if there are videos.') : sub && i!.bytes ? size(i!.bytes) : L('جوه نفس الملف', 'In the same file')}</small></span><Sw on={o.files !== false} set={(v) => put({ files: v })} /></label>}
        {paperish && <div><span><b>{L('حجم الورقة', 'Paper size')}</b></span><Seg value={o.size || 'A4'} set={(v) => put({ size: v })} list={[['A4', 'A4'], ['Letter', 'Letter']]} /></div>}
        {as === 'print' && <div><span><b>{L('اتجاه الورقة', 'Orientation')}</b></span><Seg value={o.dir || 'tall'} set={(v) => put({ dir: v })} list={[['tall', L('طولي', 'Portrait')], ['wide', L('عرضي', 'Landscape')]]} /></div>}
      </div>
    </div>
    <footer className="wf">{bad || long ? <small className="bad sp">{bad || errText('export_long')}</small>
      : <small className="dim sp">{as === 'print' ? L('هيفتحلك شباك الطباعة. اختار منه "حفظ كملف PDF".', 'The print window opens next. Choose "Save as PDF" there.') : !id ? L('كل اللي تقدر تشوفه بس، في ملف ZIP واحد.', 'Everything you can see, in one ZIP file.') : as === 'csv' ? L('كل الصفوف والأعمدة، من غير فلتر.', 'Every row and column, without filters.') : ''}</small>}
      <button className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={busy || long || (!!id && !i)} onClick={go}>{busy ? <Spin size={16} /> : as === 'print' ? <Printer size={16} /> : <Download size={16} />}{as === 'print' ? L('كمّل', 'Continue') : L('نزّل', 'Download')}</button></footer>
  </>
}
