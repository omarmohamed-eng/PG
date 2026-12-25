// Choosing things: icons, covers, dates, people, pages, colours.
import type { Accent } from '../../shared/custom.ts'
import { GRADS } from '../../shared/covers.ts'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ImagePlus, Search, Shuffle, Trash2, Upload, UserPlus } from 'lucide-react'
import type { Color, Cover, DateVal, Icon } from '../../shared/types.ts'
import { COLORS } from '../../shared/types.ts'
import { DAY, addMonths, dayName, fmtDate, monthName, parseWall, startOfDay, startOfMonth, startOfWeek, wallDay, wallTime } from '../../shared/dates.ts'
import { fold } from '../../shared/engine.ts'
import { pickFiles, upload } from './api.ts'
import { L, lang } from './i18n.ts'
import { env, nameOf, oops, S, tryIt, UNTITLED, useT } from './store.ts'
import { call } from './api.ts'
import { bots, cx, Face, FG, Menu, people, PIcon, pop, Seg, Spin, touch, type Anchor, type Item } from './ui.tsx'
import { PICON_AR, PICONS } from './picons.ts'
import { isBot } from '../../shared/agents.ts'

/* ---------- icons ---------- */
interface Emo { unicode: string; label: string; tags?: string[]; group?: number; skins?: { unicode: string }[] }
let emos: Emo[] | null = null
const EGROUP: [number, string, string][] = [[0, 'وشوش', 'Smileys'], [1, 'ناس', 'People'], [3, 'حيوانات وطبيعة', 'Animals and nature'], [4, 'أكل وشرب', 'Food and drink'], [5, 'سفر وأماكن', 'Travel and places'], [6, 'أنشطة', 'Activities'], [7, 'أدوات', 'Objects'], [8, 'رموز', 'Symbols'], [9, 'أعلام', 'Flags']]
const EAR: Record<string, string> = {
  '🚀': 'صاروخ إطلاق', '🎯': 'هدف', '📚': 'كتب مكتبة', '📖': 'كتاب', '📝': 'ملاحظات كتابة', '✍️': 'كتابة قلم', '📅': 'تقويم موعد', '🗓️': 'تقويم', '📆': 'تقويم', '💡': 'فكرة لمبة', '🔥': 'نار', '✅': 'تمام صح', '❌': 'غلط', '⚠️': 'تحذير', '📣': 'إعلان ميكروفون حملة', '📢': 'إعلان', '📊': 'تقرير رسم بياني', '📈': 'نمو صاعد', '📉': 'نازل', '💰': 'فلوس', '💸': 'فلوس مصاريف', '💳': 'بطاقة', '🧾': 'فاتورة', '🏢': 'شركة مبنى', '🏠': 'بيت', '🏪': 'محل', '🛒': 'سلة تسوق', '📦': 'شحنة طرد', '🚚': 'توصيل شاحنة', '✈️': 'سفر طيارة', '🚗': 'عربية', '🌍': 'عالم', '⭐': 'نجمة', '🌟': 'نجمة', '❤️': 'قلب حب', '👋': 'سلام', '👍': 'لايك تمام', '👎': 'لا', '🙏': 'شكرا', '👏': 'تصفيق', '💪': 'قوة', '🤝': 'اتفاق', '👥': 'فريق ناس', '👤': 'شخص', '😀': 'ضحك', '😂': 'ضحك', '😍': 'حب', '😎': 'نضارة', '🤔': 'تفكير', '😢': 'زعلان', '😡': 'غضب', '🎉': 'احتفال', '🎁': 'هدية', '🎂': 'عيد ميلاد تورتة', '🏆': 'كاس فوز', '🥇': 'ميدالية', '⚽': 'كورة', '🎮': 'لعبة', '🎵': 'موسيقى', '🎬': 'فيديو فيلم', '📷': 'كاميرا', '🖼️': 'صورة', '🎨': 'تصميم ألوان', '💻': 'لابتوب', '📱': 'موبايل', '⌨️': 'كيبورد', '🖥️': 'كمبيوتر', '⚙️': 'إعدادات', '🔧': 'صيانة', '🛠️': 'أدوات تقنية', '🔒': 'قفل', '🔑': 'مفتاح', '🔍': 'بحث', '🔔': 'تنبيه جرس', '📌': 'تثبيت', '📎': 'مرفق', '🔗': 'لينك', '📁': 'فولدر', '📂': 'فولدر', '🗂️': 'ملفات', '📄': 'صفحة', '✉️': 'إيميل', '📧': 'إيميل', '📥': 'وارد', '📤': 'صادر', '📞': 'تليفون', '💬': 'رسالة كلام', '🗣️': 'كلام', '🧠': 'مخ', '🤖': 'روبوت ذكاء', '🧪': 'تجربة معمل', '🔬': 'ميكروسكوب', '🩺': 'دكتور', '💊': 'دوا', '🏥': 'مستشفى', '🏋️': 'جيم رياضة', '🏃': 'جري', '🧘': 'يوجا', '🍎': 'تفاح', '🥗': 'سلطة أكل', '🍕': 'بيتزا', '☕': 'قهوة', '🍽️': 'أكل مطعم', '🥬': 'خضار', '🌱': 'زرع نمو', '🌳': 'شجر', '🌸': 'ورد', '☀️': 'شمس', '🌙': 'قمر هلال رمضان', '🕌': 'جامع مسجد', '🕋': 'الكعبة', '📿': 'سبحة', '🐪': 'جمل', '🌴': 'نخلة', '🏜️': 'صحرا', '🎓': 'تخرج تعليم', '🏫': 'مدرسة', '✏️': 'قلم', '📐': 'مسطرة', '🧹': 'تنضيف', '🧽': 'تنضيف', '🟣': 'بنفسجي', '🟢': 'أخضر', '🔵': 'أزرق', '🔴': 'أحمر', '🟠': 'برتقالي', '🟡': 'أصفر', '⚫': 'أسود', '⚪': 'أبيض', '💼': 'شغل شنطة', '📋': 'قائمة', '⏰': 'منبه وقت', '⏳': 'وقت انتظار', '🧭': 'بوصلة', '🗺️': 'خريطة', '📍': 'مكان', '🚩': 'علم', '🇸🇦': 'السعودية', '🇪🇬': 'مصر', '🇦🇪': 'الإمارات', '🇰🇼': 'الكويت', '🇶🇦': 'قطر', '🇧🇭': 'البحرين', '🇴🇲': 'عمان', '🇯🇴': 'الأردن',
}
/** Leaves out the newest emojis on a device whose font does not have them yet: they would show as empty boxes, or as two pictures side by side. */
function drawable(l: any[]): any[] {
  const c = document.createElement('canvas'); c.width = c.height = 20
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return l
  g.font = '15px sans-serif'; g.textBaseline = 'top'; g.fillStyle = '#f00'
  const one = g.measureText('😀').width
  return l.filter((e) => {
    if (e.unicode.includes('\u200d')) return g.measureText(e.unicode).width < one * 1.5
    const p = e.unicode.codePointAt(0)
    if (p < 0x1fa70 && !(p >= 0x1f6d5 && p <= 0x1f6df) && !(p >= 0x1f6fa && p <= 0x1f6ff) && ![0x1f90c, 0x1f972, 0x1f977, 0x1f978, 0x1f979, 0x1f9a3, 0x1f9a4, 0x1f9ab, 0x1f9ac, 0x1f9ad, 0x1f9cb, 0x1f9cc].includes(p)) return true
    // A picture brings its own colours; an empty box takes the red it is drawn with.
    g.clearRect(0, 0, 20, 20); g.fillText(e.unicode, 0, 1)
    const d = g.getImageData(0, 0, 20, 20).data
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] && (d[i + 1] > 9 || d[i + 2] > 9)) return true
    return false
  })
}
export async function loadEmos(): Promise<Emo[]> { if (!emos) emos = drawable(((await import('emojibase-data/en/compact.json')).default as any[]).filter((e) => e.group != null && e.group !== 2)); return emos! }
export const findEmos = (l: Emo[], q: string) => { const f = fold(q.trim()); return !f ? l : l.filter((e) => e.label.includes(f) || e.tags?.some((t) => t.includes(f)) || fold(EAR[e.unicode] || EAR[e.unicode + '\ufe0f'] || '').includes(f)) }

export function IconPick({ set, close, page, none = true, emojiOnly }: { set: (i: Icon) => void; close: () => void; page?: string | null; none?: boolean; emojiOnly?: boolean }) {
  const [tab, setTab] = useState<'e' | 'i' | 'u'>('e')
  const [q, setQ] = useState('')
  const [all, setAll] = useState(emos)
  const [col, setCol] = useState<Color>(() => (localStorage.getItem('dt:icol') as Color) || 'default')
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadEmos().then(setAll) }, [])
  const used: string[] = useMemo(() => { try { return JSON.parse(localStorage.getItem('dt:emo') || '[]') } catch { return [] } }, [])
  const pickE = (u: string) => { try { localStorage.setItem('dt:emo', JSON.stringify([u, ...used.filter((x) => x !== u)].slice(0, 24))) } catch { /* private */ } set({ t: 'emoji', v: u }); close() }
  const list = all ? findEmos(all, q) : []
  const up = async (f?: File) => { f ||= (await pickFiles('image/*'))[0]; if (!f) return; setBusy(true); const r = await tryIt(upload(f, { ws: S.ws.id, page })); setBusy(false); if (r) { set({ t: 'img', v: r.url }); close() } }
  const f = fold(q)
  return (
    <div className="ipick" onPaste={(e) => { const x = [...e.clipboardData.files][0]; if (x?.type.startsWith('image/')) { e.preventDefault(); up(x) } }}>
      {!emojiOnly && <div className="row phead"><Seg value={tab} set={setTab} list={[['e', L('إيموجي', 'Emoji')], ['i', L('أيقونات', 'Icons')], ['u', L('رفع صورة', 'Upload')]]} /><span className="sp" />{none && <button className="btn sm ghost" onClick={() => { set(null); close() }}>{L('شيل', 'Remove')}</button>}</div>}
      {tab !== 'u' && <div className="row"><div className="msearch"><Search size={15} /><input autoFocus={!touch} value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('ابحث بالعربي أو الإنجليزي', 'Search')} /></div>
        <button className="ib" aria-label={L('اختار لي', 'Random')} data-tip={L('اختار لي', 'Random')} onClick={() => { if (tab === 'e') { const l = all || []; if (l.length) pickE(l[Math.floor(Math.random() * 900)].unicode) } else { const k = Object.keys(PICONS); set({ t: 'icon', v: k[Math.floor(Math.random() * k.length)], c: col }); close() } }}><Shuffle size={16} /></button></div>}
      {tab === 'e' && <div className="egrid-w">
        {!q && !!S.emojis.length && !emojiOnly && <><h6>{L('بتاعة الفريق', 'Yours')}</h6><div className="egrid">{S.emojis.map((e) => <button key={e.id} title={e.name} onClick={() => { set({ t: 'img', v: e.src }); close() }}><img src={e.src} alt={e.name} /></button>)}</div></>}
        {!q && !!used.length && <><h6>{L('استخدمتها قريب', 'Recent')}</h6><div className="egrid">{used.map((u) => <button key={u} onClick={() => pickE(u)}>{u}</button>)}</div></>}
        {q ? <div className="egrid">{list.slice(0, 240).map((e) => <button key={e.unicode} title={e.label} onClick={() => pickE(e.unicode)}>{e.unicode}</button>)}</div>
          : EGROUP.map(([g, ar, en]) => <section key={g}><h6>{L(ar, en)}</h6><div className="egrid">{list.filter((e) => e.group === g).map((e) => <button key={e.unicode} title={e.label} onClick={() => pickE(e.unicode)}>{e.unicode}</button>)}</div></section>)}
        {q && !list.length && <div className="mempty">{L('مفيش نتايج', 'No results')}</div>}
      </div>}
      {tab === 'i' && <><div className="cdots">{COLORS.map((c) => <button key={c} className={cx(c === col && 'on')} style={{ background: FG[c] }} aria-label={c} onClick={() => { setCol(c); localStorage.setItem('dt:icol', c) }} />)}</div>
        <div className="egrid-w"><div className="egrid ic">{Object.keys(PICONS).filter((k) => !f || k.includes(f) || fold(PICON_AR[k] || '').includes(f)).map((k) => { const I = PICONS[k]; return <button key={k} title={k} onClick={() => { set({ t: 'icon', v: k, c: col }); close() }}><I size={20} color={FG[col]} strokeWidth={1.9} /></button> })}</div></div></>}
      {tab === 'u' && <div className="updrop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); up(e.dataTransfer.files[0]) }}><button className="btn main" disabled={busy} onClick={() => up()}>{busy ? <Spin /> : <Upload size={16} />}{L('اختار صورة', 'Choose an image')}</button><small>{L('أو اسحبها هنا، أو الصقها. المقاس المناسب 280×280.', 'Or drop it here, or paste it. 280×280 works best.')}</small></div>}
    </div>
  )
}
export const pickIcon = (a: Anchor, set: (i: Icon) => void, o: { page?: string | null; none?: boolean; emojiOnly?: boolean } = {}) => pop(a, (close) => <IconPick set={set} close={close} {...o} />, { w: 372 })

/* ---------- covers ---------- */
export const COVERS: [string, string, string][] = [['riyadh', 'الرياض', 'Riyadh'], ['riyadh2', 'الرياض بالليل', 'Riyadh at night'], ['cairo', 'القاهرة', 'Cairo'], ['pyramids', 'الأهرامات', 'Pyramids'], ['nile', 'النيل', 'The Nile'], ['desert', 'صحرا', 'Desert'], ['dunes', 'كثبان', 'Dunes'], ['valley', 'وادي', 'Valley'], ['beach', 'بحر', 'Beach'], ['fog', 'ضباب', 'Fog'], ['stars', 'نجوم', 'Stars'], ['office', 'مكتب', 'Office'], ['desk', 'مكتب شغل', 'Desk'], ['workspace', 'مساحة شغل', 'Workspace'], ['team', 'فريق', 'Team'], ['meeting', 'اجتماع', 'Meeting'], ['notebook', 'كشكول', 'Notebook'], ['paper', 'ورق', 'Paper'], ['paint', 'ألوان', 'Paint'], ['abstract', 'تجريدي', 'Abstract'], ['cleaning', 'تنضيف', 'Cleaning'], ['grad1', 'تدرج 1', 'Gradient 1'], ['grad2', 'تدرج 2', 'Gradient 2'], ['grad3', 'تدرج 3', 'Gradient 3']]
export { GRADS }
export const coverStyle = (c: Cover) => (!c ? {} : c.t === 'grad' ? { background: GRADS[c.v] || GRADS.sand } : { backgroundImage: `url("${c.v.replace(/"/g, '%22')}")`, backgroundPosition: `center ${c.y ?? 50}%` })
export const randomCover = (): Cover => { const c = COVERS[Math.floor(Math.random() * COVERS.length)]; return { t: 'img', v: `/covers/${c[0]}.jpg` } }
export function CoverPick({ set, close, page }: { set: (c: Cover) => void; close: () => void; page?: string | null }) {
  const [tab, setTab] = useState<'g' | 'u' | 'l'>('g')
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const up = async (f?: File) => { f ||= (await pickFiles('image/*'))[0]; if (!f) return; setBusy(true); const r = await tryIt(upload(f, { ws: S.ws.id, page })); setBusy(false); if (r) { set({ t: 'img', v: r.url }); close() } }
  return <div className="cpick">
    <div className="row phead"><Seg value={tab} set={setTab} list={[['g', L('المعرض', 'Gallery')], ['u', L('رفع', 'Upload')], ['l', L('لينك', 'Link')]]} /><span className="sp" /><button className="btn sm ghost" onClick={() => { set(null); close() }}><Trash2 size={14} />{L('شيل الغلاف', 'Remove')}</button></div>
    {tab === 'g' && <div className="cgrid">{COVERS.map(([k, ar, en]) => <button key={k} title={L(ar, en)} style={{ backgroundImage: `url(/covers/s-${k}.jpg)` }} onClick={() => { set({ t: 'img', v: `/covers/${k}.jpg` }); close() }} />)}{Object.keys(GRADS).map((k) => <button key={k} title={k} style={{ background: GRADS[k] }} onClick={() => { set({ t: 'grad', v: k }); close() }} />)}</div>}
    {tab === 'u' && <div className="updrop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); up(e.dataTransfer.files[0]) }}><button className="btn main" disabled={busy} onClick={() => up()}>{busy ? <Spin /> : <ImagePlus size={16} />}{L('اختار صورة', 'Choose an image')}</button><small>{L('الصور الأعرض من 1500 بكسل بتبان أحسن.', 'Images wider than 1500 pixels look best.')}</small></div>}
    {tab === 'l' && <form className="row pad" onSubmit={(e) => { e.preventDefault(); if (/^https?:\/\//.test(url)) { set({ t: 'img', v: url }); close() } }}><input className="inp" autoFocus dir="ltr" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /><button className="btn main">{L('حط', 'Use')}</button></form>}
  </div>
}

/* ---------- a colour of one's own ---------- */
const HUES: [Accent, string, string, string][] = [['orange', '#d9572b', 'برتقاني DigiTell', 'DigiTell orange'], ['blue', '#2e75ce', 'أزرق', 'Blue'], ['teal', '#088187', 'تركواز', 'Teal'], ['green', '#1c854f', 'أخضر', 'Green'], ['purple', '#885ed0', 'بنفسجي', 'Purple'], ['pink', '#c64380', 'وردي', 'Pink'], ['wine', '#902c41', 'عنابي', 'Wine'], ['graphite', '#454e59', 'رمادي غامق', 'Graphite']]
/** The colour of buttons, links and chosen things. The first choice leaves it to the look. */
export function Swatches({ value, set, none }: { value: Accent; set: (a: Accent) => void; none: string }) {
  return <div className="hues" role="radiogroup" aria-label={L('اللون', 'Colour')}><button type="button" role="radio" aria-checked={value === 'auto'} className={cx('hue-0', value === 'auto' && 'is-on')} onClick={() => set('auto')}>{none}</button>
    {HUES.map(([k, c, ar, en]) => <button type="button" key={k} role="radio" aria-checked={value === k} aria-label={L(ar, en)} data-tip={L(ar, en)} className={cx('hue', value === k && 'is-on')} style={{ '--hue': c } as any} onClick={() => set(k)}>{value === k && <Check size={14} strokeWidth={3} />}</button>)}</div>
}

/* ---------- dates ---------- */
export const REMS = (time: boolean): [string, string][] => time
  ? [['none', L('من غير تذكير', 'None')], ['0m', L('في وقته', 'At time of event')], ['5m', L('قبلها بـ5 دقايق', '5 minutes before')], ['10m', L('قبلها بـ10 دقايق', '10 minutes before')], ['30m', L('قبلها بنص ساعة', '30 minutes before')], ['1h', L('قبلها بساعة', '1 hour before')], ['2h', L('قبلها بساعتين', '2 hours before')], ['1d', L('قبلها بيوم', '1 day before')], ['2d', L('قبلها بيومين', '2 days before')]]
  : [['none', L('من غير تذكير', 'None')], ['0d@09:00', L('في نفس اليوم 9 الصبح', 'On day of event, 9 AM')], ['1d@09:00', L('قبلها بيوم 9 الصبح', '1 day before, 9 AM')], ['2d@09:00', L('قبلها بيومين 9 الصبح', '2 days before, 9 AM')], ['7d@09:00', L('قبلها بأسبوع 9 الصبح', '1 week before, 9 AM')]]
/** "15/1", "2027-01-15", "tomorrow 3pm", "بكرة" and the like. */
export function readDate(s: string, now: number): string | null {
  let t = fold(s.trim()).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  if (!t) return null
  const day = startOfDay(now)
  let time: string | null = null
  const tm = /(?:^|\s|at\s|الساعه\s)(\d{1,2})(?::(\d\d))?\s*(am|pm|ص|م|صباحا|مساء)?$/.exec(t)
  if (tm && (tm[2] || tm[3])) { let h = +tm[1] % 24; const pm = /pm|^م/.test(tm[3] || ''); if (tm[3]) h = (h % 12) + (pm ? 12 : 0); time = `${String(h).padStart(2, '0')}:${tm[2] || '00'}`; t = t.slice(0, tm.index).trim() }
  let d: number | null = null
  const W: [RegExp, number][] = [[/^(today|النهارده|اليوم)$/, 0], [/^(tomorrow|tom|بكره|غدا)$/, 1], [/^(yesterday|امبارح|امس)$/, -1], [/^(next week|الاسبوع الجاي)$/, 7]]
  for (const [r, n] of W) if (r.test(t)) d = day + n * DAY
  const DN = [['sun', 'الاحد', 'حد'], ['mon', 'الاثنين', 'اتنين', 'الاتنين'], ['tue', 'الثلاثاء', 'التلات'], ['wed', 'الاربعاء', 'الاربع'], ['thu', 'الخميس', 'خميس'], ['fri', 'الجمعه', 'جمعه'], ['sat', 'السبت', 'سبت']]
  if (d == null) DN.forEach((l, i) => { if (l.some((x) => t === x || (/[a-z]/.test(x) && t.startsWith(x) && t.length <= 9))) { const diff = (i - new Date(day).getUTCDay() + 7) % 7 || 7; d = day + diff * DAY } })
  let m
  if (d == null && (m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) d = Date.UTC(+m[1], +m[2] - 1, +m[3])
  if (d == null && (m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/.exec(t))) d = Date.UTC(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : new Date(now).getUTCFullYear(), +m[2] - 1, +m[1])
  if (d == null && (m = /^(\d{1,2})\s+([\p{L}]+)(?:\s+(\d{4}))?$/u.exec(t) || /^([\p{L}]+)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/u.exec(t))) { const dn = +(/^\d/.test(m[1]) ? m[1] : m[2]), mn = /^\d/.test(m[1]) ? m[2] : m[1]; for (let i = 0; i < 12; i++) if (fold(monthName(i, 'ar')) === mn || (mn.length >= 3 && monthName(i, 'en').toLowerCase().startsWith(mn))) d = Date.UTC(m[3] ? +m[3] : new Date(now).getUTCFullYear(), i, dn) }
  if (d == null && !t && time) d = day
  return d == null || Number.isNaN(d) ? null : wallDay(d) + (time ? 'T' + time : '')
}
/** `day` is for places that only want a day: no time, no end, no reminder, and it closes once a day is picked. */
export function DatePick({ value, set, close, day = false, range = !day, reminder = !day, clear = true }: { value: DateVal | null | undefined; set: (v: DateVal | null) => void; close?: () => void; day?: boolean; range?: boolean; reminder?: boolean; clear?: boolean }) {
  const e = env()
  const [v, setV] = useState<DateVal | null>(value || null)
  const [end, setEnd] = useState(!!value?.e)
  const [next, setNext] = useState<'s' | 'e'>('s')
  const time = !!v && v.s.length > 10
  const [mon, setMon] = useState(startOfMonth(parseWall(v?.s) ?? e.now))
  const [txt, setTxt] = useState<string | null>(null)
  const put = (n: DateVal | null) => { setV(n); set(n) }
  const start = startOfWeek(mon, e.weekStart)
  const days = Array.from({ length: 42 }, (_, i) => start + i * DAY)
  const s = v ? startOfDay(parseWall(v.s)!) : null, x = v?.e ? startOfDay(parseWall(v.e)!) : null
  const pick = (d: number) => {
    if (day) { put({ s: wallDay(d) }); close?.(); return }
    const t = (o?: string) => (o && o.length > 10 ? o.slice(10) : time ? 'T09:00' : '')
    if (!end) { put({ ...(v || {}), s: wallDay(d) + t(v?.s), e: undefined }); return }
    if (next === 'e' && s != null && d >= s) { put({ ...v!, e: wallDay(d) + t(v?.e) }); setNext('s') } else { put({ ...(v || {}), s: wallDay(d) + t(v?.s), e: undefined }); setNext('e') }
  }
  const Prev = lang === 'ar' ? ChevronRight : ChevronLeft, Next = lang === 'ar' ? ChevronLeft : ChevronRight, PP = lang === 'ar' ? ChevronsRight : ChevronsLeft, NN = lang === 'ar' ? ChevronsLeft : ChevronsRight
  return <div className="dpick">
    <form onSubmit={(ev) => { ev.preventDefault(); const d = readDate(txt || '', e.now); if (d && day) { put({ s: d.slice(0, 10) }); close?.() } else if (d) { put({ ...(v || {}), s: d }); setMon(startOfMonth(parseWall(d)!)); setTxt(null) } }}>
      <input className="inp" value={txt ?? (v ? fmtDate({ s: v.s, e: v.e }, e.now, lang, { fmt: 'full' }) : '')} placeholder={day ? L('اكتب تاريخ: 15/1 أو بكرة', 'Type a date: 15/1 or tomorrow') : L('اكتب تاريخ: 15/1 أو بكرة 3 م', 'Type a date: 15/1, tomorrow 3pm')} onFocus={() => setTxt('')} onBlur={() => setTxt(null)} onChange={(ev) => setTxt(ev.target.value)} />
    </form>
    <div className="row dnav"><button className="ib" onClick={() => setMon(addMonths(mon, -12))} aria-label={L('السنة اللي فاتت', 'Previous year')}><PP size={15} /></button><button className="ib" onClick={() => setMon(addMonths(mon, -1))} aria-label={L('الشهر اللي فات', 'Previous month')}><Prev size={16} /></button><b className="sp ctr">{monthName(new Date(mon).getUTCMonth(), lang)} {new Date(mon).getUTCFullYear()}</b><button className="ib" onClick={() => setMon(addMonths(mon, 1))} aria-label={L('الشهر الجاي', 'Next month')}><Next size={16} /></button><button className="ib" onClick={() => setMon(addMonths(mon, 12))} aria-label={L('السنة الجاية', 'Next year')}><NN size={15} /></button></div>
    <div className="dgrid"><>{Array.from({ length: 7 }, (_, i) => <span key={i} className="dh">{dayName((e.weekStart + i) % 7, lang, true)}</span>)}</>
      {days.map((d) => <button key={d} type="button" className={cx(startOfMonth(d) !== mon && 'out', d === startOfDay(e.now) && 'today', (d === s || d === x) && 'on', s != null && x != null && d > s && d < x && 'mid')} onClick={() => pick(d)}>{new Date(d).getUTCDate()}</button>)}</div>
    {time && <div className="row times"><input type="time" className="inp" dir="ltr" value={v!.s.slice(11)} onChange={(ev) => ev.target.value && put({ ...v!, s: v!.s.slice(0, 11) + ev.target.value })} />{v!.e && <input type="time" className="inp" dir="ltr" value={v!.e.slice(11) || '10:00'} onChange={(ev) => ev.target.value && put({ ...v!, e: v!.e!.slice(0, 10) + 'T' + ev.target.value })} />}</div>}
    {!day && <div className="dopts">
      {range && <label className="mi">{L('تاريخ نهاية', 'End date')}<span className="sp" /><span className={cx('sw', end && 'on')} onClick={() => { const n = !end; setEnd(n); if (!n && v) put({ ...v, e: undefined }); else if (n) setNext(v ? 'e' : 's') }}><i /></span></label>}
      <label className="mi">{L('بالساعة', 'Include time')}<span className="sp" /><span className={cx('sw', time && 'on')} onClick={() => { const now = wallTime(e.now).slice(10); const base = v || { s: wallDay(e.now) }; put(time ? { ...base, s: base.s.slice(0, 10), ...(base.e ? { e: base.e.slice(0, 10) } : {}), rem: undefined } : { ...base, s: base.s + now.slice(0, 4) + '00', ...(base.e ? { e: base.e + now.slice(0, 4) + '00' } : {}), rem: undefined }) }}><i /></span></label>
      {reminder && <label className="mi"><Bell size={15} />{L('تذكير', 'Remind')}<span className="sp" /><select className="sel" value={v?.rem || 'none'} onChange={(ev) => put({ ...(v || { s: wallDay(e.now) }), rem: ev.target.value === 'none' ? undefined : ev.target.value })}>{REMS(time).map(([k, t]) => <option key={k} value={k}>{t}</option>)}{v?.rem && !REMS(time).some(([k]) => k === v.rem) && <option value={v.rem}>{v.rem}</option>}</select></label>}
    </div>}
    <div className="row"><button className="btn sm ghost" onClick={() => { pick(startOfDay(e.now)); setMon(startOfMonth(e.now)) }}>{L('النهارده', 'Today')}</button><span className="sp" />{clear && <button className="btn sm ghost" onClick={() => { put(null); close?.() }}>{L('امسح', 'Clear')}</button>}</div>
  </div>
}

/* ---------- people ---------- */
/** `crew` adds agents, for columns and rules that can hold one. */
export function PeoplePick({ value, set, one, close, me = false, crew = false }: { value: string[]; set: (v: string[]) => void; one?: boolean; close: () => void; me?: boolean; crew?: boolean }) {
  useT('team')
  const [v, setV] = useState(value)
  const put = (n: string[]) => { setV(n); set(n); if (one) close() }
  const robots = crew ? [...bots(), ...value.filter((x) => isBot(x) && !bots().some((b) => b.id === x)).map((id) => ({ id, name: nameOf(id), about: '' }))] : []
  const items: Item[] = [...(me ? [{ id: 'me', text: L('أنا', 'Me'), icon: <Face id={S.me.id} s={20} />, on: v.includes('me'), keep: true, f: () => put(v.includes('me') ? v.filter((x) => x !== 'me') : one ? ['me'] : [...v, 'me']) }] : []),
    ...people().sort((a, b) => +v.includes(b.id) - +v.includes(a.id) || a.name.localeCompare(b.name)).map((p) => ({ id: p.id, text: p.name, find: p.email, icon: <Face p={p} s={22} tip={false} />, right: p.role === 'guest' ? <small className="dim">{L('ضيف', 'Guest')}</small> : undefined, on: v.includes(p.id), keep: true, f: () => put(v.includes(p.id) ? v.filter((x) => x !== p.id) : one ? [p.id] : [...v, p.id]) })),
    ...(robots.length ? [{ head: L('مساعدين', 'Agents') }] : []), ...robots.map((b): Item => ({ id: b.id, text: b.name, find: b.about, icon: <Face id={b.id} s={22} tip={false} />, on: v.includes(b.id), keep: true, f: () => put(v.includes(b.id) ? v.filter((x) => x !== b.id) : one ? [b.id] : [...v, b.id]) }))]
  return <Menu items={items} search={L('ابحث عن شخص', 'Search people')} close={close} />
}
export const PEOPLE_NONE = <UserPlus size={15} />

/* ---------- pages ---------- */
/** Finds a page or database by name, with an extra choice such as "make a new one". */
/** `spaces` stand before the pages and are looked through by name; `extra` is always offered, after them. */
export function PagePick({ pick, close, kind, spaces, extra, skip, place }: { pick: (p: any) => void; close: () => void; kind?: 'page' | 'db'; spaces?: Item[]; extra?: Item[]; skip?: (p: any) => boolean; place?: string }) {
  const [q, setQ] = useState('')
  const [list, setList] = useState<any[] | null>(null)
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => { (kind === 'db' ? call('db.list', { ws: S.ws.id, q }) : call('search', { ws: S.ws.id, q, titles: true, plain: true, n: 30, kind }).then((r) => r.list)).then((l) => { if (live) { setList(l.filter((p: any) => !skip?.(p))); setAt(0) } }).catch(oops) }, q ? 140 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  const near = (spaces || []).filter((i) => fold(i.text || '').includes(fold(q.trim())))
  const rows: { p?: any; i?: Item }[] = [...near.map((i) => ({ i })), ...(list || []).map((p) => ({ p })), ...(extra || []).map((i) => ({ i }))]
  const go = (r?: { p?: any; i?: Item }) => { if (!r) return; if (r.p) pick(r.p); else r.i!.f?.(); close() }
  useEffect(() => { box.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }) }, [at])
  return <div className="menu" ref={box}>
    <div className="msearch"><Search size={15} /><input autoFocus={!touch} value={q} placeholder={place || L('ابحث عن صفحة', 'Search pages')} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(rows.length - 1, n + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)) } if (e.key === 'Enter') { e.preventDefault(); go(rows[at]) } }} /></div>
    <div className="mlist">{!list && !near.length && <div className="mempty"><Spin /></div>}
      {rows.map((r, n) => <Fragment key={r.p?.id || 'i' + n}>{!!n && n === near.length && r.p && <div className="mhead">{L('صفحات', 'Pages')}</div>}<div className={cx('mi', n === at && 'at', !!(r.p?.crumbs?.length || r.p?.up) && 'tall')} onPointerMove={() => n !== at && setAt(n)} onClick={() => go(r)}>
        <span className="mic">{r.p ? <PIcon icon={r.p.icon} kind={kind || r.p.kind} /> : r.i!.icon}</span><span className="mtx"><span dir="auto">{r.p ? r.p.title || UNTITLED() : r.i!.text}</span>{r.p && (r.p.crumbs?.length || r.p.up) ? <small dir="auto">{r.p.up ?? r.p.crumbs.map((x: string) => x || UNTITLED()).join(' / ')}</small> : null}</span></div></Fragment>)}
      {list && !rows.length && <div className="mempty">{L('مفيش نتايج', 'No results')}</div>}</div>
  </div>
}

/* ---------- colours ---------- */
export const CNAME: Record<string, [string, string]> = { default: ['عادي', 'Default'], gray: ['رمادي', 'Gray'], brown: ['بني', 'Brown'], orange: ['برتقالي', 'Orange'], yellow: ['أصفر', 'Yellow'], green: ['أخضر', 'Green'], blue: ['أزرق', 'Blue'], purple: ['بنفسجي', 'Purple'], pink: ['بمبي', 'Pink'], red: ['أحمر', 'Red'] }
export const cname = (c: string) => L(...(CNAME[c] || CNAME.default))
/** Text colours and backgrounds, as one list. The value is "red" or "red_background". */
export const colorItems = (now: string | null | undefined, set: (c: string | null) => void): Item[] => [
  { head: L('لون الكلام', 'Text colour') }, ...COLORS.map((c) => ({ id: 'f' + c, text: cname(c), icon: <span className={cx('csq', 'fg-' + c)}>{L('أ', 'A')}</span>, on: (now || 'default') === c, find: c, f: () => set(c === 'default' ? null : c) })),
  { head: L('لون الخلفية', 'Background') }, ...COLORS.filter((c) => c !== 'default').map((c) => ({ id: 'b' + c, text: L(`خلفية ${cname(c)}`, `${cname(c)} background`), icon: <span className={cx('csq', 'bg-' + c)}>{L('أ', 'A')}</span>, on: now === c + '_background', find: c, f: () => set(c + '_background') })),
]
