// The template gallery: ready-made pages to look through and copy, and the ones the team keeps.
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, LayoutTemplate, NotebookText, Search, X } from 'lucide-react'
import type { Cover, Icon, PageMeta } from '../../shared/types.ts'
import { fold } from '../../shared/engine.ts'
import { mySpot, wherePop, type Spot } from './actions.tsx'
import { call } from './api.ts'
import './css/templates.css'
import { ago, count, L, lang } from './i18n.ts'
import { dropKept } from './kept.tsx'
import { isDark, look } from './look.ts'
import { coverStyle } from './pickers.tsx'
import { go, openPage, queryOf, setQuery, useRoute } from './route.ts'
import { local, nameOf, oops, putPage, refOf, S, setLocal, toast, tryIt, UNTITLED, useT } from './store.ts'
import { cx, Ib, Loading, modal, PIcon, Seg, Spin, Sw, usePhone, useSize } from './ui.tsx'

type Two = [ar: string, en: string]
type Ln = 'ar' | 'en'
interface Ready { key: string; cat: string; icon: string; name: Two; text: Two; has: Two[]; n: { tables: number; views: number; forms: number; pages: number } }
interface Own { id: string; title: string; icon: Icon; cover: Cover; kind: string; text: string; by: string; at: number; may: boolean }
interface All { cats: Record<string, Two>; list: Ready[]; team: Own[] }

const at = (l: Ln) => (l === 'ar' ? 0 : 1)
const inside = (n: Ready['n']) => [
  n.tables && count(n.tables, ['جدول واحد', 'جدولين', 'جداول', 'جدول'], ['database', 'databases']), n.views && count(n.views, ['عرض واحد', 'عرضين', 'عروض', 'عرض'], ['view', 'views']),
  n.forms && count(n.forms, ['فورم واحدة', 'فورمتين', 'فورمات', 'فورم'], ['form', 'forms']), n.pages && count(n.pages, ['صفحة واحدة', 'صفحتين', 'صفحات', 'صفحة'], ['page', 'pages']),
].filter(Boolean).join(' · ')
const pic = (key: string, l: Ln) => `/tpl/${key}-${l}-${isDark() ? 'dark' : 'light'}.webp`

export function TemplatesPage() {
  useRoute(); useT('look'); useT('tree')
  const [all, setAll] = useState<All | null>(null), [q, setQ] = useState(''), [ln, setLn] = useState<Ln>(() => local<Ln>('tpl-lang', lang)), phone = usePhone()
  const load = () => call('tpl.list', { ws: S.ws.id }).then(setAll).catch(oops)
  useEffect(() => { load() }, [S.ws.id])
  const cat = queryOf('c') || 'all', open = queryOf('t'), to = queryOf('to'), take = queryOf('take')
  // The open template sits in the address, so the back button closes it and its link can be sent.
  useEffect(() => {
    if (!all || !open) return
    const t = all.list.find((x) => x.key === open), own = all.team.find((x) => x.id === open)
    if (!t && !own) { setQuery({ t: null }, true); return }
    return modal((close) => <Look t={t} own={own} to={to} ln={ln} close={close} changed={load} />, { cls: 'tp-win', onClose: () => { if (queryOf('t') === open) setQuery({ t: null }) } })
  }, [all, open])
  useEffect(() => { if (take) return modal((close) => <Take slug={take} close={close} />, { cls: 'small', onClose: () => { if (queryOf('take')) setQuery({ take: null }, true) } }) }, [take])
  const w = fold(q.trim()), i = at(ln)
  const list = useMemo(() => (all?.list || []).filter((t) => (w ? fold([...t.name, ...t.text, ...t.has.flat(), ...(all!.cats[t.cat] || [])].join(' ')).includes(w) : cat === 'all' || t.cat === cat)), [all, w, cat])
  const team = (all?.team || []).filter((t) => (w ? fold(`${t.title} ${t.text}`).includes(w) : cat === 'all' || cat === 'ours'))
  const target = to ? S.pages.get(to) || refOf(to) : null
  if (!all) return <Loading />
  const chips: [string, string][] = [['all', L('الكل', 'All')], ['ours', L('قوالب فريقنا', 'Our team’s')], ...Object.entries(all.cats).map(([k, t]): [string, string] => [k, L(...t)])]
  return <div className="plainpage tp">
    <header className="tp-top"><div><h1>{L('القوالب', 'Templates')}</h1><p className="mut">{target ? target.title ? <>{L('القالب هيتحط في ', 'The template goes into ')}<b dir="auto">{target.title}</b></> : L('القالب هيتحط في الصفحة الفاضية اللي كنت فيها.', 'The template goes into the empty page you were on.') : L('ابدأ من صفحة جاهزة بدل صفحة فاضية. كل حاجة فيها تتغير.', 'Start from a ready page instead of an empty one. Everything in it can change.')}</p></div>
      <label className="inp tp-q"><Search size={16} /><input value={q} dir="auto" placeholder={L('ابحث في القوالب', 'Search templates')} onChange={(e) => setQ(e.target.value)} />{q && <button className="ib s" aria-label={L('امسح', 'Clear')} onClick={() => setQ('')}><X size={14} /></button>}</label>
      <Seg value={ln} set={(x) => { setLn(x as Ln); setLocal('tpl-lang', x) }} list={[['ar', 'عربي'], ['en', 'English']]} /></header>
    <nav className="tp-cats" aria-label={L('الأقسام', 'Categories')}>{chips.map(([k, t]) => <button key={k} className={cx(!w && cat === k && 'on')} aria-pressed={!w && cat === k} onClick={() => { setQ(''); setQuery({ c: k === 'all' ? null : k }, true) }}>{t}{k === 'ours' && !!all.team.length && <small>{all.team.length}</small>}</button>)}</nav>
    {!w && ['all', 'ours'].includes(cat) && <div className="tp-notion"><span className="im-t c-gray"><NotebookText size={20} /></span><span className="sp"><b>{L('عندك قالب في Notion؟', 'Have a template in Notion?')}</b><small>{L('هاته بجداوله وطرق عرضه ومعادلاته، واحفظه هنا للفريق كله.', 'Bring it with its databases, views and formulas, and keep it here for the whole team.')}</small></span><button className="btn" onClick={() => go('/import?from=template' + (to ? '&to=' + to : ''))}>{L('استورده', 'Import it')}</button></div>}
    {(!!team.length || (cat === 'ours' && !w)) && <section>{cat === 'all' && !w && <h2>{L('قوالب فريقنا', 'Our team’s templates')}</h2>}
      {team.length ? <div className="tp-grid">{(cat === 'all' && !w ? team.slice(0, phone ? 2 : 3) : team).map((t) => <button key={t.id} className="tp-card" onClick={() => setQuery({ t: t.id })}><Front t={t} /><b className="ell" dir="auto">{t.title || UNTITLED()}</b><small><bdi>{t.text || L('من ', 'By ') + nameOf(t.by)}</bdi></small></button>)}</div>
        : <div className="empty tp-none"><span className="im-t c-orange"><LayoutTemplate size={22} /></span><h3>{L('لسه مفيش قوالب للفريق', 'No team templates yet')}</h3><p>{L('افتح أي صفحة عاجباكم، ومن قايمة النقط فوق اختار "احفظها كقالب للفريق".', 'Open a page you like, then choose “Save as a team template” from its ••• menu.')}</p></div>}</section>}
    {!!list.length && <section>{cat === 'all' && !w && !!team.length && <h2>{L('قوالب جاهزة', 'Ready-made')}</h2>}<div className="tp-grid">{list.map((t) => <button key={t.key} className="tp-card" dir={ln === 'ar' ? 'rtl' : 'ltr'} onClick={() => setQuery({ t: t.key })}>
      <span className="tp-pic"><img src={pic(t.key, ln)} alt="" loading="lazy" width={720} height={450} /></span><b className="ell">{t.icon} {t.name[i]}</b><small>{t.text[i]}</small></button>)}</div></section>}
    {!!w && !list.length && !team.length && <div className="empty tp-none"><h3>{L('مفيش قالب بالكلام ده', 'No template matches')}</h3><p>{L('جرب كلمة تانية، أو استورد قالب من Notion.', 'Try another word, or import a template from Notion.')}</p></div>}
  </div>
}
/** The face of a template that has no picture of its own: its cover, or a quiet colour, and its icon. */
const Front = ({ t }: { t: Own }) => <span className={cx('tp-pic', 'own', !t.cover && 'c-orange')} style={t.cover ? coverStyle(t.cover) : undefined}><span><PIcon icon={t.icon} kind={t.kind} s={34} /></span></span>

/* ---------- looking through one ---------- */
function Look({ t, own, to, ln: first, close, changed }: { t?: Ready; own?: Own; to: string; ln: Ln; close: () => void; changed: () => void }) {
  const [ln, setLn] = useState<Ln>(first), [id, setId] = useState(''), [samples, setSamples] = useState(true), [spot, setSpot] = useState<Spot>(mySpot), [busy, setBusy] = useState(false), phone = usePhone()
  const into = to ? S.pages.get(to) || refOf(to) : null, i = at(ln)
  useEffect(() => { if (!t) return; let on = true; setId(''); call('tpl.show', { key: t.key, lang: ln }).then((r) => { if (on) setId(r.id) }).catch(oops); return () => { on = false } }, [ln])
  const src = own ? `/p/${own.id}` : id && `/s/${id}`, name = own ? own.title || UNTITLED() : t!.name[i]
  const use = async () => {
    setBusy(true)
    const p: PageMeta | null | undefined = await tryIt(call('tpl.use', { ...(own ? { page: own.id } : { key: t!.key, lang: ln }), samples, ...(into ? { into: to } : { to: spot.parent ? { parent: spot.parent } : spot.space ? { space: spot.space } : { ws: S.ws.id } }) }))
    setBusy(false)
    if (!p) return
    putPage(p); close(); openPage(p.id)
    toast(L('القالب بقى عندك. غيّر فيه براحتك.', 'The template is yours now. Change anything you like.'), into ? {} : { act: { label: L('تراجع', 'Undo'), f: () => { call('page.trash', { ids: [p.id] }).then(() => go('/templates')).catch(oops) } } })
  }
  const go2 = <button className="btn main lg wide" disabled={busy} onClick={use}>{busy ? <Spin /> : L('استخدم القالب', 'Use template')}</button>
  return <div className="tp-look">
    <aside dir={own ? undefined : ln === 'ar' ? 'rtl' : 'ltr'}>
      <div className="tp-head">{own ? <PIcon icon={own.icon} kind={own.kind} s={34} /> : <span className="tp-emo">{t!.icon}</span>}<Ib tip={L('اقفل', 'Close')} onClick={close}><X size={19} /></Ib></div>
      <h2 dir="auto">{name}</h2>
      <p className="mut" dir="auto">{own ? own.text : t!.text[i]}</p>
      {t && <ul className="tp-has">{t.has.map((h) => <li key={h[1]}><Check size={16} />{h[i]}</li>)}</ul>}
      <p className="dim tp-n" dir={lang === 'ar' ? 'rtl' : 'ltr'}>{own ? <>{nameOf(own.by)} · {ago(own.at)}</> : inside(t!.n)}</p>
      <span className="sp" />
      <div className="tp-opts" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        {t && <div className="set-row"><span>{L('لغة القالب', 'Template language')}</span><Seg value={ln} set={(x) => setLn(x as Ln)} list={[['ar', 'عربي'], ['en', 'English']]} /></div>}
        {!!(own ? own.kind === 'db' : t!.n.tables) && <div className="set-row"><span>{L('بالأمثلة اللي جواه', 'Keep the sample rows')}</span><Sw on={samples} set={setSamples} /></div>}
        <div className="set-row"><span>{L('مكانه', 'Goes into')}</span>{into ? <b className="ell" dir="auto">{into.title || L('الصفحة الفاضية', 'The empty page')}</b> : <button className="btn line sm tp-where" onClick={(e) => wherePop(e.currentTarget, setSpot, { place: L('يتحط فين؟', 'Where should it go?'), skip: (p) => p.kind === 'db' })}>{spot.icon}<span className="ell" dir="auto">{spot.text}</span><ChevronDown size={14} /></button>}</div>
      </div>
      {go2}
      {own && <div className="row tp-own"><button className="btn ghost sm" onClick={(e) => { close(); openPage(own.id, e) }}><ArrowUpRight size={15} />{L('افتح الصفحة نفسها', 'Open the page itself')}</button>{own.may && <button className="btn ghost sm red" onClick={async () => { await dropKept(own.id); close(); changed() }}>{L('شيله من القوالب', 'Remove')}</button>}</div>}
    </aside>
    {(!phone || !!src) && <Frame key={src || 'wait'} src={src} name={name} />}
  </div>
}
/** The page as it is, drawn small enough to see it whole. */
function Frame({ src, name }: { src: string; name: string }) {
  const [box, w] = useSize<HTMLDivElement>(), [on, setOn] = useState(false)
  const wide = w < 620 ? w : Math.max(w, 1200), k = w && wide ? w / wide : 1
  return <div className={cx('tp-view', on && 'on')} ref={box}>{!on && <Loading />}{!!src && w > 0 && <iframe title={L('معاينة ', 'Preview of ') + name} src={`${src}?embed=1&mode=${isDark() ? 'dark' : 'light'}&look=${look.look}&acc=${look.acc}`} onLoad={() => setTimeout(() => setOn(true), 350)} style={{ width: wide, height: `${100 / k}%`, transform: `scale(${k})` }} />}</div>
}

/* ---------- a copy of a page someone published ---------- */
function Take({ slug, close }: { slug: string; close: () => void }) {
  const [x, setX] = useState<any>(undefined), [spot, setSpot] = useState<Spot>(mySpot), [busy, setBusy] = useState(false)
  useEffect(() => { call('site.info', { slug }).then(setX).catch(() => setX(null)) }, [slug])
  const mine = x && S.pages.get(x.id)
  if (x === undefined) return <Loading />
  if (!x) return <><header className="wh"><b className="sp">{L('الصفحة دي مش متاحة للنسخ', 'This page cannot be copied')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header><div className="wb"><p className="mut">{L('صاحبها وقف النشر أو قفل النسخ منها.', 'Its owner stopped publishing it or turned copying off.')}</p></div><footer className="wf"><button className="btn main" onClick={close}>{L('تمام', 'OK')}</button></footer></>
  const use = async () => {
    setBusy(true)
    const p = await tryIt(call('site.take', { slug, to: spot.parent ? { parent: spot.parent } : spot.space ? { space: spot.space } : { ws: S.ws.id } }))
    setBusy(false)
    if (p) { putPage(p); close(); go('/p/' + p.id, { replace: true }); toast(L('النسخة بقت عندك.', 'The copy is yours now.')) }
  }
  return <><header className="wh"><b className="sp">{L('تاخد نسخة من الصفحة دي؟', 'Take a copy of this page?')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb"><div className="tp-mine"><PIcon icon={x.icon} kind={x.kind} s={24} /><span className="sp"><b className="ell" dir="auto">{x.title || UNTITLED()}</b>{x.desc && <small className="dim" dir="auto">{x.desc}</small>}</span></div>
      <p className="mut">{mine ? L('دي صفحة من مساحة العمل بتاعتك أصلًا. النسخة هتبقى منفصلة عنها.', 'This page is already in your workspace. The copy will be separate from it.') : L('هتاخدها بصفحاتها وجداولها المنشورة، وتعديلك مش هيوصل لصاحبها.', 'You get its published pages and databases. Your changes never reach the owner.')}</p>
      <div className="set-row"><span>{L('مكانها', 'Goes into')}</span><button className="btn line sm tp-where" onClick={(e) => wherePop(e.currentTarget, setSpot, { place: L('تتحط فين؟', 'Where should it go?'), skip: (p) => p.kind === 'db' })}>{spot.icon}<span className="ell" dir="auto">{spot.text}</span><ChevronDown size={14} /></button></div></div>
    <footer className="wf"><button className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={busy} onClick={use}>{busy ? <Spin /> : L('خد النسخة', 'Take a copy')}</button></footer></>
}
