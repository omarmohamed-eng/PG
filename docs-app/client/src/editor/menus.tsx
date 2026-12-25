// The menus of the page body: "/" and "@" lists, the bar over chosen words, the menu of a block, and links.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { computePosition, flip, offset, shift, size as sizeM } from '@floating-ui/react'
import { AlignLeft, ArrowUpRight, AtSign, Baseline, Bell, Bold, Bookmark, Braces, CalendarDays, ChartColumn, CloudDownload, ChevronDown, ChevronsRight, ClipboardList, Clock, Code, CodeXml, Columns2, Columns3, Columns4, Copy, CornerUpRight, Eraser, FilePlus2, FileText, FileUp, Frame, GanttChart, Globe, Heading1, Heading2, Heading3, Heading4, Image as ImageI, Italic, Kanban, LayoutDashboard, LayoutGrid, Lightbulb, Link2, List, ListChecks, ListOrdered, ListTree, Map as MapI, MessageSquare, MessageSquarePlus, Mic, Minus, MoreHorizontal, MousePointerClick, Music, Newspaper, Paintbrush, PanelTop, Pencil, Quote, RefreshCw, Rows3, Sigma, Smile, Sparkles, SquareCheckBig, Strikethrough, Table, Table2, Trash2, Type, Underline, Unlink, Video, Workflow } from 'lucide-react'
import { TextSelection } from 'prosemirror-state'
import { schema, bid, cols, table, safeLink } from '../../../shared/schema.ts'
import { DAY, fmtDate, startOfDay, wallDay } from '../../../shared/dates.ts'
import type { DateVal } from '../../../shared/types.ts'
import { fold } from '../../../shared/engine.ts'
import { copied, tag, wordsOf } from '../../../shared/suggest.ts'
import { call, copyText } from '../api.ts'
import { keyOf, L, lang, rtl } from '../i18n.ts'
import { env, oops, putPage, refOf, S, toast, tryIt, UNTITLED, useT } from '../store.ts'
import { bots, cx, Face, Ib, keys, Menu, menu, people, PIcon, pop, touch, type Anchor, type Item } from '../ui.tsx'
import { colorItems, findEmos, loadEmos, PagePick, pickIcon, readDate } from '../pickers.tsx'
import { urlOf } from '../actions.tsx'
import { go, openPage, pagePath } from '../route.ts'
import { aiOn, askInPage, writer } from '../aistore.ts'
import { freshOpt } from '../custom.ts'
import { openMeet } from '../meetstore.ts'
import { allMarked, blockAt, find, fresh, fromJ, isText, kidsOf, lineOf, newBlk, picked, roots, toggleMark, turn, type Into } from './pm.ts'
import { hooks, type Ed } from './ed.ts'
import { justMade, useEd } from './blocks.tsx'
import { askUrl, copyBlocks, MIME, plainNext } from './clip.ts'
import { embedOf, isUrl, fullUrl, mediaOf, NAMES } from './embeds.ts'

export interface Cmd { id: string; ar: string; en: string; k?: string; d?: [string, string]; icon: ReactNode; sec: string; hint?: string; run: (ed: Ed) => any; off?: (ed: Ed) => boolean }
const SEC: Record<string, [string, string]> = { ai: ['المساعد الذكي', 'AI'], basic: ['الأساسية', 'Basic blocks'], db: ['الجداول', 'Database'], media: ['الوسائط', 'Media'], more: ['بلوكات متقدمة', 'Advanced blocks'], inline: ['وسط الكلام', 'Inline'], turn: ['حوّل البلوك لـ', 'Turn into'], act: ['أوامر', 'Actions'], color: ['الألوان', 'Colour'] }

/* ---------- making things ---------- */
/** A text block: an empty line becomes it, otherwise a new one goes below. */
const text = (t: Into, a: any = {}) => (ed: Ed) => {
  const f = blockAt(ed.state.selection.$from)
  if (f && isText(f.node) && !lineOf(f.node).content.size) { ed.turn([f.node.attrs.id], t, a); if (t === 'pre' || t === 'math') ed.focus(f.node.attrs.id) } else {
    const n = newBlk('p')
    ed.insert([n]); ed.turn([n.attrs.id], t, a)
    if (t === 'pre') ed.focus(n.attrs.id)
  }
  ed.view.focus()
}
const put = (type: string, a: any = {}, ask = true) => (ed: Ed) => { const id = bid(); if (ask) justMade.add(id); ed.insert([schema.nodes[type].create({ id, ...a })]) }
const nCols = (n: number) => (ed: Ed) => {
  const c = fromJ([cols(...Array.from({ length: n }, () => [newBlk().toJSON() as any]))])
  ed.insert(c, { focus: false }); const first = (c[0].firstChild!.firstChild!.attrs.id); ed.focus(first)
}
async function subPage(ed: Ed) {
  const id = bid()
  const p = await tryIt(call('page.create', { parent: ed.id, block: false, ...freshOpt() }))
  if (!p) return
  putPage(p)
  ed.insert([schema.nodes.page.create({ id, pid: p.id, link: false })], { focus: false })
  const { fresh: f } = await import('../actions.tsx')
  f.id = p.id
  setTimeout(() => go(pagePath(p.id)), 60)
}
export const newDb = (type: string, page = false) => async (ed: Ed) => {
  const id = bid()
  const wait = newBlk('p', schema.text(L('بنعمل الجدول…', 'Making the database…')))
  ed.insert([wait], { focus: false })
  const p = await tryIt(call('page.create', { parent: ed.id, kind: 'db', view: type, inline: !page, block: false }))
  ed.edit((tr) => { const f = find(tr.doc, wait.attrs.id); if (!f) return false; if (p) tr.replaceWith(f.pos, f.pos + f.node.nodeSize, page ? schema.nodes.page.create({ id, pid: p.id, link: false }) : schema.nodes.db.create({ id, db: p.id, link: false })); else tr.replaceWith(f.pos, f.pos + f.node.nodeSize, newBlk()); const g = find(tr.doc, id); if (g && !tr.doc.resolve(g.pos + g.node.nodeSize).nodeAfter) tr.insert(g.pos + g.node.nodeSize, newBlk()); return true })
  if (!p) return
  putPage(p)
  if (page) setTimeout(() => go(pagePath(p.id)), 60); else { const { freshDb } = await import('../db/index.tsx'); freshDb.id = p.id }
}
/** Makes a synced block out of the chosen blocks, or an empty one. */
export async function makeSynced(ed: Ed, ids: string[]): Promise<string | null> {
  const bs = copied(roots(ed.state.doc, ids).map((r) => r.node))
  const r = await tryIt(call('sync.new', { host: ed.id, blocks: bs.length ? bs.map((n) => n.toJSON()) : [newBlk().toJSON()] }))
  if (!r) return null
  const n = schema.nodes.synced.create({ id: bid(), sid: r.id })
  if (bs.length) ed.edit((tr) => { const l = roots(tr.doc, ids); tr.insert(l[0].pos, n); for (const x of roots(tr.doc, ids).reverse()) { const $p = tr.doc.resolve(x.pos); if ($p.parent.childCount > 1) tr.delete(x.pos, x.pos + x.node.nodeSize) } }); else ed.insert([n], { focus: false })
  return r.id
}
export async function copySynced(sid: string) {
  const j = JSON.stringify({ bs: [{ type: 'synced', attrs: { id: null, sid } }] })
  const md = L('بلوك متزامن', 'Synced block')
  const c = (e: ClipboardEvent) => { e.preventDefault(); e.clipboardData!.setData(MIME, j); e.clipboardData!.setData('text/plain', md) }
  document.addEventListener('copy', c, { capture: true, once: true })
  document.execCommand('copy')
  document.removeEventListener('copy', c, true)
  toast(L('اتنسخ. الصقه في أي صفحة وهيفضل متزامن.', 'Copied. Paste it on any page and it stays in sync.'))
}
const mentionDate = (d: DateVal) => schema.nodes.mention.create({ k: 'date', d, text: fmtDate(d, env().now, lang), uid: bid() })
export const putInline = (ed: Ed, n: any) => { ed.stop(); ed.view.dispatch(ed.state.tr.replaceSelectionWith(n, false).insertText(' ').scrollIntoView()); ed.spaced = ed.state.selection.from; ed.view.focus() }
const today = (n = 0) => wallDay(startOfDay(env().now) + n * DAY)
const at = (ed: Ed): Anchor => { const c = ed.view.coordsAtPos(ed.state.selection.head); return new DOMRect(c.left, c.top, 0, c.bottom - c.top) }

export const TURN: [Into, ReactNode, string, string, string?][] = [['p', <Type />, 'نص', 'Text', 'text paragraph'], ['h1', <Heading1 />, 'عنوان 1', 'Heading 1', 'h1'], ['h2', <Heading2 />, 'عنوان 2', 'Heading 2', 'h2'], ['h3', <Heading3 />, 'عنوان 3', 'Heading 3', 'h3'], ['h4', <Heading4 />, 'عنوان 4', 'Heading 4', 'h4'], ['todo', <ListChecks />, 'قايمة مهام', 'To-do list', 'todo checkbox'], ['bullet', <List />, 'قايمة نقط', 'Bulleted list', 'bullet'], ['number', <ListOrdered />, 'قايمة مرقمة', 'Numbered list', 'number'], ['toggle', <ChevronsRight />, 'قايمة بتتفتح', 'Toggle list', 'toggle'], ['pre', <Code />, 'كود', 'Code', 'code'], ['quote', <Quote />, 'اقتباس', 'Quote', 'quote'], ['callout', <Lightbulb />, 'صندوق مميز', 'Callout', 'callout'], ['math', <Sigma />, 'معادلة', 'Block equation', 'math latex'], ['th1', <Heading1 />, 'عنوان 1 بيتفتح', 'Toggle heading 1', 'th1'], ['th2', <Heading2 />, 'عنوان 2 بيتفتح', 'Toggle heading 2', 'th2'], ['th3', <Heading3 />, 'عنوان 3 بيتفتح', 'Toggle heading 3', 'th3']]
const VT: [string, ReactNode, string, string, string, string][] = [['table', <Table2 />, 'جدول بيانات', 'Table view', 'صفوف وأعمدة بكل أنواع البيانات', 'Rows and columns of anything'], ['board', <Kanban />, 'بورد', 'Board view', 'كروت بتتحرك بين الحالات', 'Cards moving between stages'], ['gallery', <LayoutGrid />, 'معرض', 'Gallery view', 'كروت بصور', 'Cards with pictures'], ['list', <Rows3 />, 'قايمة', 'List view', 'صفحات في قايمة بسيطة', 'A simple list of pages'], ['calendar', <CalendarDays />, 'تقويم', 'Calendar view', 'كل حاجة في يومها', 'Everything on its day'], ['timeline', <GanttChart />, 'خط زمني', 'Timeline view', 'مواعيد البداية والنهاية', 'Start and end dates'], ['chart', <ChartColumn />, 'رسم بياني', 'Chart', 'أعمدة وخطوط ودواير', 'Columns, lines and donuts'], ['form', <ClipboardList />, 'فورم', 'Form', 'اجمع إجابات في جدول', 'Collect answers in a database'], ['map', <MapI />, 'خريطة', 'Map view', 'أماكن على الخريطة', 'Places on a map'], ['feed', <Newspaper />, 'أخبار', 'Feed view', 'الصفحات تحت بعضها زي الأخبار', 'Pages one after the other'], ['dashboard', <LayoutDashboard />, 'لوحة متابعة', 'Dashboard', 'كذا عرض وأرقام في مكان واحد', 'Several views and numbers together']]
export const VTYPES = VT
export const cmds = (): Cmd[] => [
  ...(aiOn() ? [{ id: 'ai', ar: 'اطلب من المساعد يكتب', en: 'Ask AI to write', icon: <Sparkles />, sec: 'ai', k: 'ai write ذكاء مساعد', run: (ed: Ed) => ask(ed, 'write') }, { id: 'aisum', ar: 'لخص الصفحة', en: 'Summarise this page', icon: <AlignLeft />, sec: 'ai', k: 'summary', run: (ed: Ed) => ask(ed, 'sum') }, { id: 'meet', ar: 'ملخص اجتماع', en: 'Meeting notes', d: ['اتكلموا، والمساعد يكتب الملخص والمهام', 'Talk, and the assistant writes the minutes and to-dos'], icon: <Mic />, sec: 'ai', k: 'meeting minutes zoom teams transcript محضر تفريغ تسجيل ميتنج', run: (ed: Ed) => openMeet(ed) } as Cmd] : []),
  ...TURN.filter(([t]) => !['pre', 'math', 'callout', 'quote'].includes(t)).slice(0, 9).map(([t, icon, ar, en, k]): Cmd => ({ id: t, ar, en, k, icon, sec: 'basic', hint: { h1: '#', h2: '##', h3: '###', h4: '####', bullet: '-', number: '1.', todo: '[]', toggle: '>' }[t as string], run: text(t) })),
  { id: 'page', ar: 'صفحة', en: 'Page', d: ['صفحة جديدة جوه الصفحة دي', 'A new page inside this one'], k: 'subpage', icon: <FileText />, sec: 'basic', run: subPage },
  { id: 'callout', ar: 'صندوق مميز', en: 'Callout', k: 'callout تنبيه ملاحظة', icon: <Lightbulb />, sec: 'basic', run: text('callout') },
  { id: 'quote', ar: 'اقتباس', en: 'Quote', k: 'quote', icon: <Quote />, sec: 'basic', hint: '"', run: text('quote') },
  { id: 'grid', ar: 'جدول بسيط', en: 'Table', k: 'simple table', icon: <Table />, sec: 'basic', run: (ed) => { const n = fromJ([table([['', '', ''], ['', '', ''], ['', '', '']], { head: true })]); ed.insert(n) } },
  { id: 'divider', ar: 'خط فاصل', en: 'Divider', k: 'hr line', icon: <Minus />, sec: 'basic', hint: '---', run: put('divider', {}, false) },
  { id: 'plink', ar: 'لينك لصفحة', en: 'Link to page', k: 'link', icon: <ArrowUpRight />, sec: 'basic', run: put('page', { link: true }) },
  { id: 'image', ar: 'صورة', en: 'Image', k: 'picture photo', icon: <ImageI />, sec: 'media', run: put('media', { k: 'image' }) },
  { id: 'video', ar: 'فيديو', en: 'Video', k: 'youtube', icon: <Video />, sec: 'media', run: put('media', { k: 'video' }) },
  { id: 'audio', ar: 'صوت', en: 'Audio', k: 'sound', icon: <Music />, sec: 'media', run: put('media', { k: 'audio' }) },
  { id: 'code', ar: 'كود', en: 'Code', k: 'code snippet', icon: <Code />, sec: 'media', hint: '```', run: (ed) => text('pre', { lang: (() => { try { return localStorage.getItem('dt:lang') || 'plain' } catch { return 'plain' } })() })(ed) },
  { id: 'file', ar: 'ملف', en: 'File', k: 'upload attachment', icon: <FileUp />, sec: 'media', run: put('media', { k: 'file' }) },
  { id: 'pdf', ar: 'PDF', en: 'PDF', k: 'pdf', icon: <FileText />, sec: 'media', run: put('media', { k: 'pdf' }) },
  { id: 'bookmark', ar: 'كارت لينك', en: 'Web bookmark', k: 'bookmark', icon: <Bookmark />, sec: 'media', run: put('bookmark') },
  ...VT.map(([t, icon, ar, en, da, de]): Cmd => ({ id: 'v' + t, ar, en, k: 'database view ' + t, d: [da, de], icon, sec: 'db', run: newDb(t) })),
  { id: 'dbpage', ar: 'جدول في صفحة لوحده', en: 'Database, full page', k: 'database full page', icon: <FilePlus2 />, sec: 'db', run: newDb('table', true) },
  { id: 'feed', ar: 'جدول متزامن', en: 'Synced table', k: 'sync feed google sheets excel calendar github jira notion sprint tasks api مزامنة تقويم شيت', d: ['بيتملي لوحده من شيت أو تقويم أو GitHub أو Jira', 'Fills itself from a sheet, a calendar, GitHub or Jira'], icon: <CloudDownload />, sec: 'db', run: (ed) => { import('../feed.tsx').then((m) => m.newFeed({ ed })) } },
  { id: 'dblink', ar: 'عرض من جدول موجود', en: 'Linked view of a database', k: 'linked database', icon: <Link2 />, sec: 'db', run: put('db', { link: true }) },
  { id: 'toc', ar: 'محتويات الصفحة', en: 'Table of contents', k: 'toc outline فهرس', icon: <ListTree />, sec: 'more', run: put('toc', {}, false) },
  { id: 'math', ar: 'معادلة', en: 'Block equation', k: 'latex tex', icon: <Sigma />, sec: 'more', hint: '$$', run: put('math') },
  { id: 'button', ar: 'زرار', en: 'Button', k: 'button action', icon: <MousePointerClick />, sec: 'more', run: put('button') },
  { id: 'crumbs', ar: 'مسار الصفحة', en: 'Breadcrumb', k: 'breadcrumb path', icon: <ChevronsRight />, sec: 'more', run: put('crumbs', {}, false) },
  { id: 'synced', ar: 'بلوك متزامن', en: 'Synced block', d: ['نفس المحتوى في كذا صفحة', 'The same content on several pages'], k: 'sync', icon: <RefreshCw />, sec: 'more', run: (ed) => { const f = blockAt(ed.state.selection.$from); makeSynced(ed, f && isText(f.node) && !lineOf(f.node).content.size && !kidsOf(f.node).length ? [] : []) } },
  ...TURN.filter(([t]) => t.startsWith('th')).map(([t, icon, ar, en, k]): Cmd => ({ id: t, ar, en, k, icon, sec: 'more', run: text(t) })),
  ...([[2, <Columns2 />], [3, <Columns3 />], [4, <Columns4 />], [5, <Columns4 />]] as [number, ReactNode][]).map(([n, icon]): Cmd => ({ id: 'c' + n, ar: `${n === 2 ? 'عمودين' : n + ' أعمدة'}`, en: `${n} columns`, k: 'columns ' + n, icon, sec: 'more', run: nCols(n) })),
  { id: 'tabs', ar: 'تابات', en: 'Tabs', d: ['محتوى مقسوم على تابات', 'Content split into tabs'], k: 'tabs', icon: <PanelTop />, sec: 'more', run: (ed) => { const n = schema.nodes.tabs.create({ id: bid() }, [1, 2, 3].map((i) => schema.nodes.tab.create({ label: L(`تاب ${i}`, `Tab ${i}`) }, newBlk()))); ed.insert([n], { focus: false }) } },
  { id: 'mermaid', ar: 'رسم توضيحي (Mermaid)', en: 'Diagram (Mermaid)', k: 'mermaid diagram flowchart', icon: <Workflow />, sec: 'more', run: (ed) => ed.insert([schema.nodes.pre.create({ id: bid(), lang: 'mermaid', view: 'split' }, schema.text('graph LR\n  A[Start] --> B{OK?}\n  B -->|Yes| C[Done]\n  B -->|No| A'))]) },
  { id: 'html', ar: 'كود HTML شغال', en: 'Live HTML', k: 'html custom widget', icon: <CodeXml />, sec: 'more', run: (ed) => ed.insert([schema.nodes.pre.create({ id: bid(), lang: 'html', view: 'split' }, schema.text('<h2 style="font-family:sans-serif">Hello</h2>'))]) },
  { id: 'embed', ar: 'موقع أو تطبيق تاني', en: 'Embed', d: ['خرايط، فيجما، جوجل درايف', 'Maps, Figma, Google Drive'], k: 'embed iframe', icon: <Frame />, sec: 'more', run: put('embed') },
  { id: 'gmaps', ar: 'خرايط جوجل', en: 'Google Maps', k: 'maps', icon: <MapI />, sec: 'more', run: put('embed', { kind: 'gmaps' }) },
  { id: 'figma', ar: 'فيجما', en: 'Figma', k: 'figma design', icon: <Frame />, sec: 'more', run: put('embed', { kind: 'figma' }) },
  { id: 'mperson', ar: 'منشن لشخص', en: 'Mention a person', k: 'mention user', icon: <AtSign />, sec: 'inline', hint: '@', run: (ed) => { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText('@')) } },
  { id: 'mpage', ar: 'منشن لصفحة', en: 'Mention a page', k: 'mention page', icon: <FileText />, sec: 'inline', hint: '[[', run: (ed) => { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText('[[')) } },
  { id: 'date', ar: 'تاريخ', en: 'Date', k: 'date today', icon: <CalendarDays />, sec: 'inline', run: (ed) => putInline(ed, mentionDate({ s: today() })) },
  { id: 'remind', ar: 'تذكير', en: 'Reminder', k: 'reminder', icon: <Bell />, sec: 'inline', run: (ed) => putInline(ed, mentionDate({ s: today(1) + 'T09:00', rem: '0m' })) },
  { id: 'emoji', ar: 'إيموجي', en: 'Emoji', k: 'emoji', icon: <Smile />, sec: 'inline', hint: ':', run: (ed) => pickIcon(at(ed), (i) => { if (i?.t === 'emoji') { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText(i.v)) } else if (i?.t === 'img') putInline(ed, schema.nodes.emoji.create({ src: i.v })) }, { none: false, emojiOnly: false }) },
  { id: 'imath', ar: 'معادلة وسط الكلام', en: 'Inline equation', k: 'inline math', icon: <Sigma />, sec: 'inline', run: (ed) => { putInline(ed, schema.nodes.imath.create({ tex: 'x^2' })) } },
  ...(S.pub?.tasks ? [{ id: 'task', ar: 'مهمة في DigiTell Tasks', en: 'DigiTell task', d: ['اعمل مهمة واربطها هنا', 'Make a task and link it here'], k: 'task digitell', icon: <SquareCheckBig />, sec: 'inline', run: (ed: Ed) => import('../tasks.tsx').then((m) => m.taskPop(at(ed), '', (t) => { ed.view.focus(); ed.view.dispatch(ed.state.tr.insertText(t.title, ed.state.selection.from).addMark(ed.state.selection.from, ed.state.selection.from + t.title.length, schema.marks.link.create({ href: t.url }))) }, ed.id)) } as Cmd] : []),
]
const acts = (ed: Ed): Cmd[] => {
  const f = blockAt(ed.state.selection.$from)
  const id = f?.node.attrs.id
  return [
    { id: 'a-del', ar: 'امسح البلوك', en: 'Delete', k: 'delete remove', icon: <Trash2 />, sec: 'act', run: () => ed.remove([id]) },
    { id: 'a-dup', ar: 'اعمل نسخة', en: 'Duplicate', k: 'duplicate copy', icon: <Copy />, sec: 'act', run: () => ed.dup([id]) },
    { id: 'a-link', ar: 'انسخ لينك البلوك', en: 'Copy link to block', k: 'copy link', icon: <Link2 />, sec: 'act', run: () => linkTo(ed, id) },
    ...(ed.o.offer ? [] : [{ id: 'a-move', ar: 'انقل لصفحة', en: 'Move to', k: 'move', icon: <CornerUpRight />, sec: 'act', run: () => moveBlocks(ed, [id], at(ed)) }]),
    { id: 'a-com', ar: 'علّق', en: 'Comment', k: 'comment', icon: <MessageSquare />, sec: 'act', run: () => comment(ed, [id]) },
  ]
}
const colors = (ed: Ed): Cmd[] => { const f = blockAt(ed.state.selection.$from); return colorItems(null, () => {}).filter((i) => i.id).map((i) => { const c = i.id === 'fdefault' ? null : i.id![0] === 'f' ? i.id!.slice(1) : i.id!.slice(1) + '_background'; return { id: 'col' + i.id, ar: i.text!, en: i.text!, k: (i.find || '') + (i.id![0] === 'b' ? ' background خلفيه' : ' لون color'), icon: i.icon, sec: 'color', run: () => { if (f?.node.attrs.id) ed.color([f.node.attrs.id], c) } } }) }

export const linkTo = async (ed: Ed, id: string) => { let r: Ed = ed; while (r.o.nested) r = r.o.nested; if (await copyText(urlOf(r.id, { block: id }))) toast(L('لينك البلوك اتنسخ', 'Link to block copied')) }
export const comment = (ed: Ed, ids: string[]) => { import('../comments.tsx').then((m) => m.newThread(ed, { block: ids[0] })) }
export const ask = (ed: Ed, k: string) => askInPage(ed, k)
/** Sends blocks to the end of another page. */
export function moveBlocks(ed: Ed, ids: string[], a: Anchor) {
  pop(a, (close) => <PagePick close={close} kind="page" place={L('انقل البلوكات لصفحة', 'Move blocks to…')} skip={(p) => p.id === ed.id} pick={(p) => { sendBlocks(ed, ids, p.id, p.title) }} />, { w: 320 })
}
export async function sendBlocks(ed: Ed, ids: string[], to: string, title?: string) {
  const bs = copied(roots(ed.state.doc, ids).map((r) => r.node)).map((n) => n.toJSON())
  const r = await tryIt(call('page.append', { id: to, blocks: bs, from: ed.id }))
  if (!r) return
  ed.remove(ids)
  toast(L(`اتنقلوا لـ "${title || refOf(to)?.title || UNTITLED()}"`, `Moved to "${title || refOf(to)?.title || UNTITLED()}"`), { act: { label: L('افتحها', 'Open'), f: () => openPage(to) } })
}

/* ---------- the list that opens while typing ---------- */
interface Row { id: string; icon?: ReactNode; text: string; desc?: string; hint?: string; head?: string; run: () => void }
export function Suggest({ ed }: { ed: Ed }) {
  useEd(ed, 'sug')
  const g = ed.sug
  return g ? createPortal(<SugBox key={g.k + g.from} ed={ed} />, document.body) : null
}
function SugBox({ ed }: { ed: Ed }) {
  const g = ed.sug!
  const [rows, setRows] = useState<Row[]>([])
  const [n, setN] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const miss = useRef(0)
  const live = useRef(rows)
  live.current = rows
  const idx = useRef(0)
  idx.current = n
  const run = (r?: Row) => { if (!r) return; r.run() }
  useEffect(() => {
    let on = true
    const done = (l: Row[]) => { if (!on) return; setRows(l); setN(0); if (g.k === '/') { miss.current = l.length ? 0 : miss.current + 1; if (miss.current > 3) ed.shut() } }
    if (g.k === '/') done(slashRows(ed, g.q)); else if (g.k === ':') loadEmos().then((all) => { const l = findEmos(all, g.q).slice(0, 40); const c = S.emojis.filter((e) => fold(e.name).includes(fold(g.q))); if (!l.length && !c.length) ed.shut(); done([...c.map((e) => ({ id: e.id, text: ':' + e.name + ':', icon: <img src={e.src} alt="" width={18} height={18} />, run: () => { ed.eat(); putInline(ed, schema.nodes.emoji.create({ src: e.src, name: e.name })) } })), ...l.map((e) => ({ id: e.unicode, text: e.label, icon: <span className="em" style={{ fontSize: 18 }}>{e.unicode}</span>, run: () => { ed.eat(); ed.view.dispatch(ed.state.tr.insertText(e.unicode)) } }))]) }); else {
      const t = setTimeout(async () => { const l = await atRows(ed, g.q, g.k as '@' | '['); if (g.k === '@' && !l.length && g.q.length > 8) ed.shut(); done(l) }, g.q ? 90 : 0)
      return () => { on = false; clearTimeout(t) }
    }
    return () => { on = false }
  }, [g.q, g.k])
  useEffect(() => {
    ed.keyer = (e) => {
      const l = live.current
      if (e.key === 'Escape') { ed.shut(); return true }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!l.length) return false; setN((idx.current + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length); return true }
      if ((e.key === 'Enter' || e.key === 'Tab') && l.length) { run(l[idx.current]); return true }
      return false
    }
    return () => { ed.keyer = null }
  }, [])
  const dock = touch && innerWidth < 700
  useLayoutEffect(() => {
    const el = box.current!
    if (dock) {
      // It sits above the keyboard, and the line being written moves up out of its way.
      el.style.visibility = 'visible'
      const c = ed.view.coordsAtPos(Math.min(g.from, ed.state.doc.content.size)), over = c.bottom + 10 - el.getBoundingClientRect().top
      if (over > 0) ed.view.dom.closest('.scroller')?.scrollBy({ top: over })
      return
    }
    const v = { getBoundingClientRect: () => { const c = ed.view.coordsAtPos(Math.min(g.from, ed.state.doc.content.size)); return new DOMRect(c.left, c.top, 0, c.bottom - c.top) } }
    const go = () => computePosition(v as any, el, { placement: rtl() ? 'bottom-end' : 'bottom-start', strategy: 'fixed', middleware: [offset(6), flip({ padding: 10 }), shift({ padding: 8 }), sizeM({ padding: 10, apply({ availableHeight }) { el.style.maxHeight = Math.min(380, Math.max(150, availableHeight)) + 'px' } })] }).then((p) => { el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.visibility = 'visible' })
    go()
    addEventListener('scroll', go, true); addEventListener('resize', go)
    return () => { removeEventListener('scroll', go, true); removeEventListener('resize', go) }
  }, [rows])
  useEffect(() => { box.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }) }, [n, rows])
  return <div ref={box} className={cx('pop mini sugbox', dock && 'dock', dock && g.k === '/' && 'two')} style={{ visibility: 'hidden' }} onMouseDown={(e) => e.preventDefault()}><div className="menu">{rows.map((r, i) => <div key={r.id}>{r.head && <div className="mhead">{r.head}</div>}<div className={cx('mi', i === n && 'at', !!r.desc && 'tall')} onPointerMove={() => i !== n && setN(i)} onClick={() => run(r)}>{r.icon && <span className="mic">{r.icon}</span>}<span className="mtx"><span dir="auto">{r.text}</span>{r.desc && <small dir="auto">{r.desc}</small>}</span>{r.hint && <kbd>{r.hint}</kbd>}</div></div>)}
    {!rows.length && <div className="mempty">{g.k === '/' ? L('مفيش أمر بالاسم ده', 'No matching command') : L('مفيش نتايج', 'No results')}</div>}</div></div>
}
function slashRows(ed: Ed, q: string): Row[] {
  const f = fold(q.trim())
  // What makes a page, a database or a task of its own cannot wait for an answer, so it is not there while suggesting.
  const all = ed.o.local || ed.o.offer ? cmds().filter((c) => c.sec !== 'db' && !['page', 'button', 'synced', 'task', ...(ed.o.local ? ['crumbs', 'html'] : ['meet'])].includes(c.id)) : cmds()
  const inCellNow = (() => { const $p = ed.state.selection.$from; for (let d = $p.depth; d; d--) if ($p.node(d).type.name === 'table_cell') return true; return false })()
  let l: Cmd[] = inCellNow ? all.filter((c) => c.sec === 'inline') : all
  if (f) {
    const tq = /^(turn ?|حول ?ل?|تحويل ?)(.*)$/.exec(f)
    const turnInto = TURN.map(([t, icon, ar, en, k]): Cmd => ({ id: 't' + t, ar, en, k, icon, sec: 'turn', run: () => { const b = blockAt(ed.state.selection.$from); if (b) ed.turn([b.node.attrs.id], t) } }))
    const pool = tq ? turnInto.filter((c) => !tq[2] || hay(c).includes(tq[2])) : [...l, ...(inCellNow ? [] : [...(ed.o.local ? acts(ed).slice(0, 2) : acts(ed)), ...colors(ed)])]
    l = tq ? pool : pool.map((c) => ({ c, s: score(c, f) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 14).map((x) => x.c)
  }
  let sec = ''
  return l.map((c) => { const head = f && !c.id.startsWith('t') ? undefined : c.sec !== sec ? L(...SEC[c.sec]) : undefined; sec = c.sec; return { id: c.id, icon: c.icon, text: L(c.ar, c.en), desc: c.d && f ? undefined : c.d ? L(...c.d) : undefined, hint: c.hint, head, run: () => { ed.eat(); c.run(ed) } } })
}
/** Other words people try for a block, mostly Arabic. */
const SAY: Record<string, string> = {
  p: 'فقرة كلام عادي', h1: 'هيدينج عنوان كبير تايتل title', h2: 'هيدينج عنوان متوسط', h3: 'هيدينج عنوان صغير', h4: 'هيدينج عنوان صغير', todo: 'تودو تشيك ليست مهمة مهام علامة صح checklist task', bullet: 'بوليت نقط نقاط قائمة list', number: 'ترقيم ارقام مرقم قائمة ordered list',
  toggle: 'توجل قفل يتقفل بيتقفل مقفول طي مطوي اخفي collapse accordion', th1: 'توجل قفل يتقفل بيتقفل طي collapse', th2: 'توجل قفل يتقفل بيتقفل طي collapse', th3: 'توجل قفل يتقفل بيتقفل طي collapse', page: 'صفحه جديدة subpage new page', callout: 'كول اوت مهم برواز ملحوظة note info', quote: 'كوت مقولة',
  grid: 'تيبل table grid', divider: 'فاصل خط separator', plink: 'صفحة موجودة', image: 'صور فوتو سكرين شوت img', video: 'يوتيوب', audio: 'تسجيل صوتي', code: 'برمجة سكريبت script', file: 'مرفق مرفقات رفع', bookmark: 'بوك مارك موقع رابط link', toc: 'فهرس عناوين index', math: 'رياضة لاتكس equation', button: 'بوتن زر', crumbs: 'مكان الصفحة',
  synced: 'سينك مكرر', c2: 'كولوم جنب بعض columns', c3: 'كولوم جنب بعض', c4: 'كولوم جنب بعض', c5: 'كولوم جنب بعض', tabs: 'تاب تبويب', mermaid: 'رسمة مخطط فلوتشارت flow chart', embed: 'امبد موقع', gmaps: 'لوكيشن مكان ماب', mperson: 'تاج شخص حد person', mpage: 'لينك صفحة', date: 'النهارده يوم ميعاد', remind: 'فكرني ريمايندر منبه', emoji: 'ايموشن وش سمايل', dbpage: 'داتا بيز قاعدة بيانات', vtable: 'داتا بيز قاعدة بيانات شيت اكسل', vboard: 'لوحة كانبان بورد kanban', vcalendar: 'كاليندر نتيجة', vtimeline: 'جانت تايم لاين gantt', vchart: 'جراف شارت graph', vform: 'استبيان استمارة survey', vgallery: 'جاليري صور', meet: 'اجتماع', task: 'تاسك',
}
const hay = (c: Cmd) => fold(c.ar + ' ' + c.en + ' ' + (c.k || '') + ' ' + (SAY[c.id] || ''))
function score(c: Cmd, f: string): number { const n = fold(L(c.ar, c.en)), o = fold(L(c.en, c.ar)), k = fold((c.k || '') + ' ' + (SAY[c.id] || '')); const base = c.sec === 'color' ? -1.5 : c.sec === 'act' ? -0.5 : 0; for (const [t, w] of [[n, 10], [o, 9], [k, 7]] as [string, number][]) { if (t === f) return w + 3 + base; if (t.startsWith(f)) return w + 1 + base; if (t.split(' ').some((x) => x.startsWith(f) || x.startsWith('ال' + f))) return w + base } return f.length > 2 && hay(c).includes(f) ? 3 + base : 0 }

async function atRows(ed: Ed, q: string, k: '@' | '['): Promise<Row[]> {
  const f = fold(q.trim()), e = env()
  const out: Row[] = []
  const put = (n: any) => () => { ed.eat(); putInline(ed, n) }
  if (k === '@') {
    const rem = /^(remind|ذكرني|فكرني|تذكير)\s*(.*)$/.exec(f)
    const d = readDate(rem ? q.trim().replace(/^\S+\s*/, '') : q, e.now)
    const dates: [string, DateVal][] = d ? [[fmtDate({ s: d }, e.now, lang, { fmt: 'full' }), { s: d }]] : !f ? [[L('النهارده', 'Today'), { s: today() }], [L('بكرة', 'Tomorrow'), { s: today(1) }]] : ([[L('النهارده', 'Today'), { s: today() }], [L('بكرة', 'Tomorrow'), { s: today(1) }], [L('امبارح', 'Yesterday'), { s: today(-1) }]] as [string, DateVal][]).filter(([t]) => fold(t).startsWith(f))
    for (const [t, v] of dates) out.push({ id: 'd' + v.s, icon: <CalendarDays />, text: t, desc: t === fmtDate(v, e.now, lang, { fmt: 'full' }) ? undefined : fmtDate(v, e.now, lang, { fmt: 'full' }), head: out.length ? undefined : L('تاريخ', 'Date'), run: put(mentionDate(v)) })
    if (d || rem) { const s = d ? (d.length > 10 ? d : d + 'T09:00') : today(1) + 'T09:00'; out.push({ id: 'rem', icon: <Clock />, text: L('فكرني ', 'Remind me ') + fmtDate({ s }, e.now, lang), run: put(mentionDate({ s, rem: '0m' })) }) }
    const ps = people().filter((p) => !f || fold(p.name).split(' ').some((w) => w.startsWith(f)) || fold(p.name).includes(f)).slice(0, f ? 8 : 5)
    ps.forEach((p, i) => out.push({ id: p.id, icon: <Face id={p.id} s={20} tip={false} />, text: p.name, head: i ? undefined : L('ناس', 'People'), run: put(schema.nodes.mention.create({ k: 'user', id: p.id, text: p.name, uid: bid() })) }))
    bots().filter((b) => !f || fold(b.name).includes(f)).slice(0, f ? 6 : 3).forEach((b, i) => out.push({ id: b.id, icon: <Face id={b.id} s={20} tip={false} />, text: b.name, desc: b.about || undefined, head: i ? undefined : L('مساعدين', 'Agents'), run: put(schema.nodes.mention.create({ k: 'user', id: b.id, text: b.name, uid: bid() })) }))
  }
  const r = S.ws ? await call('search', { ws: S.ws.id, q, titles: true, plain: true, n: 12 }).catch(() => ({ list: [] })) : { list: [] }
  r.list.filter((p: any) => p.id !== ed.id).slice(0, k === '[' ? 12 : 7).forEach((p: any, i: number) => out.push({ id: p.id, icon: <PIcon icon={p.icon} kind={p.kind} s={18} />, text: p.title || UNTITLED(), desc: (p.crumbs || []).map((x: string) => x || UNTITLED()).join(' / ') || undefined, head: i ? undefined : L('صفحات', 'Pages'), run: put(schema.nodes.mention.create({ k: p.kind === 'db' ? 'db' : 'page', id: p.id, text: p.title, uid: bid() })) }))
  if (q.trim() && !/^\d/.test(q) && !ed.o.offer) out.push({ id: 'new', icon: <FilePlus2 />, text: L(`صفحة جديدة "${q.trim()}" جوه الصفحة دي`, `New "${q.trim()}" page inside this one`), head: L('جديد', 'New'), run: async () => { ed.eat(); const p = await tryIt(call('page.create', { parent: ed.id, title: q.trim(), block: false, ...freshOpt() })); if (p) { putPage(p); putInline(ed, schema.nodes.mention.create({ k: 'page', id: p.id, text: p.title, uid: bid() })) } } })
  return out
}

/* ---------- the bar over chosen words ---------- */
export function Bar({ ed }: { ed: Ed }) {
  useEd(ed, 'state'); useEd(ed, 'focus'); useT('aiwriter')
  const [down, setDown] = useState(false)
  const [hold, setHold] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const d = (e: PointerEvent) => { if (ed.view.dom.contains(e.target as Element)) setDown(true) }, u = () => setTimeout(() => setDown(false), 10); addEventListener('pointerdown', d, true); addEventListener('pointerup', u, true); return () => { removeEventListener('pointerdown', d, true); removeEventListener('pointerup', u, true) } }, [])
  const s = ed.dead ? null : ed.state.selection
  const ok = !!s && s instanceof TextSelection && !s.empty && !down && writer.v?.ed !== ed && (ed.o.edit || ed.o.comment) && !s.$from.parent.type.spec.code && !picked(ed.state).length && (ed.view.hasFocus() || hold > 0) && ed.state.doc.textBetween(s.from, s.to, ' ', '.').trim() !== ''
  useLayoutEffect(() => {
    if (!ok || !ref.current) return
    const el = ref.current
    const v = { getBoundingClientRect: () => { const a = ed.view.coordsAtPos(s!.from), b = ed.view.coordsAtPos(s!.to, -1); const same = Math.abs(a.top - b.top) < 4; const x = same ? Math.min(a.left, b.left) : Math.min(a.left, ed.view.dom.getBoundingClientRect().left + 40); return new DOMRect(x, a.top, same ? Math.abs(b.left - a.left) : 200, b.bottom - a.top) } }
    const go = () => computePosition(v as any, el, { placement: 'top', strategy: 'fixed', middleware: [offset(8), flip({ padding: 60 }), shift({ padding: 8 })] }).then((p) => { el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.visibility = 'visible' })
    go()
    addEventListener('scroll', go, true)
    return () => removeEventListener('scroll', go, true)
  })
  if (!ok || touch) return null
  const on = (n: string, a?: any) => allMarked(ed.state, n, a)
  const mk = (n: string, a?: any) => () => { ed.stop(); ed.run(toggleMark(n, a)); ed.view.focus() }
  const f = blockAt(s!.$from)
  const cur = f && isText(f.node) ? TURN.find(([t]) => t === (f.node.attrs.tog && /^h/.test(f.node.attrs.t) ? 't' + f.node.attrs.t : f.node.attrs.t)) : null
  const keep = { onClose: () => setHold((n) => Math.max(0, n - 1)) }
  const open = (fn: () => void) => { setHold((n) => n + 1); fn() }
  const B = ({ tip, n, a, children }: any) => <Ib tip={tip} on={on(n, a)} onClick={mk(n, a)}>{children}</Ib>
  return createPortal(<div ref={ref} className="pop mini fbar" style={{ visibility: 'hidden' }} onMouseDown={(e) => e.preventDefault()}>
    {ed.o.edit && aiOn() && <button className="fb-t ai" onClick={() => ask(ed, 'edit')}><Sparkles size={15} />{L('المساعد', 'Ask AI')}</button>}
    {ed.o.edit && cur && !inTable(ed) && <button className="fb-t" onClick={(e) => { const el = e.currentTarget; open(() => menu(el, turnItems(ed, ed.current()), { w: 220, ...keep })) }}>{L(cur[2], cur[3])}<ChevronDown size={13} /></button>}
    {ed.o.edit && <><i className="fb-s" /><B tip={L('تقيل', 'Bold') + '|Mod+B'} n="b"><Bold size={16} /></B><B tip={L('مايل', 'Italic') + '|Mod+I'} n="i"><Italic size={16} /></B><B tip={L('تحته خط', 'Underline') + '|Mod+U'} n="u"><Underline size={16} /></B><B tip={L('مشطوب', 'Strikethrough') + '|Mod+Shift+S'} n="s"><Strikethrough size={16} /></B><B tip={L('كود', 'Code') + '|Mod+E'} n="code"><Braces size={16} /></B>
      <Ib tip={L('معادلة', 'Equation') + '|Mod+Shift+E'} onClick={() => toMath(ed)}><Sigma size={16} /></Ib>
      <Ib tip={L('لينك', 'Link') + '|Mod+K'} on={on('link')} onClick={(e: any) => { const el = e.currentTarget; open(() => linkPop(ed, el, keep.onClose)) }}><Link2 size={16} /></Ib>
      <Ib tip={L('اللون', 'Colour')} onClick={(e: any) => { const el = e.currentTarget; open(() => menu(el, colorItems(null, (c) => colorText(ed, c)), { w: 220, ...keep })) }}><Baseline size={16} /></Ib></>}
    {ed.o.comment && <><i className="fb-s" /><button className="fb-t" onClick={() => import('../comments.tsx').then((m) => m.newThread(ed, { sel: true }))}><MessageSquarePlus size={16} />{L('علّق', 'Comment')}</button></>}
    {ed.o.edit && <Ib tip={L('خيارات', 'More')} onClick={(e: any) => { const el = e.currentTarget; open(() => menu(el, blockItems(ed, ed.current(), el), { w: 250, search: L('ابحث عن أمر', 'Search actions'), ...keep })) }}><MoreHorizontal size={16} /></Ib>}
  </div>, document.body)
}
const inTable = (ed: Ed) => { const $p = ed.state.selection.$from; for (let d = $p.depth; d; d--) if ($p.node(d).type.name === 'table_cell') return true; return false }
export function colorText(ed: Ed, c: string | null) {
  ed.stop()
  const { from, to } = ed.state.selection
  const tr = ed.state.tr.removeMark(from, to, schema.marks.fg).removeMark(from, to, schema.marks.bg)
  if (c) tr.addMark(from, to, (c.endsWith('_background') ? schema.marks.bg : schema.marks.fg).create({ c: c.replace('_background', '') }))
  ed.view.dispatch(tr); ed.view.focus()
  try { localStorage.setItem('dt:lastc', 'f' + (c || '')) } catch { /* private window */ }
}
export function toMath(ed: Ed) { const { from, to } = ed.state.selection; const t = ed.state.doc.textBetween(from, to, ' ').trim(); if (!t) return; ed.stop(); ed.view.dispatch(ed.state.tr.replaceSelectionWith(schema.nodes.imath.create({ tex: t }), false)); ed.view.focus() }
export const turnItems = (ed: Ed, ids: string[]): Item[] => {
  const f = ids.length === 1 ? find(ed.state.doc, ids[0]) : null
  const now = f && isText(f.node) ? (f.node.attrs.tog && /^h/.test(f.node.attrs.t) ? 't' + f.node.attrs.t : f.node.attrs.t) : f?.node.type.name === 'pre' ? 'pre' : ''
  return [...TURN.map(([t, icon, ar, en, k]): Item => ({ id: t, text: L(ar, en), icon, find: k, on: t === now, f: () => { ed.turn(ids, t); ed.view.focus() } })),
    { sep: true },
    ...(ed.o.offer ? [] : [{ text: L('صفحة لوحدها', 'Page'), icon: <FileText />, find: 'page', f: () => { toPage(ed, ids) } },
      { text: L('بلوك متزامن', 'Synced block'), icon: <RefreshCw />, find: 'synced', f: () => { makeSynced(ed, ids).then((sid) => { if (sid) copySynced(sid) }) } }] as Item[]),
    ...[2, 3, 4].map((n): Item => ({ text: n === 2 ? L('عمودين', '2 columns') : L(`${n} أعمدة`, `${n} columns`), icon: <Columns2 />, find: 'columns', off: ids.length < 2, f: () => { inCols(ed, ids, n) } }))]
}
/** Splits the chosen blocks over side-by-side columns. */
function inCols(ed: Ed, ids: string[], n: number) {
  ed.edit((tr) => {
    const rs = roots(tr.doc, ids)
    if (rs.length < 2) return false
    const per = Math.ceil(rs.length / n)
    const cs = Array.from({ length: n }, (_, i) => rs.slice(i * per, (i + 1) * per).map((r) => r.node)).filter((c) => c.length)
    const c = schema.nodes.cols.create({ id: bid() }, cs.map((x) => schema.nodes.col.create({ w: 1 }, x)))
    const l = rs[rs.length - 1]
    tr.insert(l.pos + l.node.nodeSize, c)
    for (const r of rs.reverse()) tr.delete(r.pos, r.pos + r.node.nodeSize)
    return true
  })
}
/** Each chosen block becomes a page of its own, with what was nested under it inside. */
async function toPage(ed: Ed, ids: string[]) {
  for (const id of ids) {
    const f = find(ed.state.doc, id)
    if (!f || !isText(f.node)) continue
    const kids = copied(kidsOf(f.node))
    const p = await tryIt(call('page.create', { parent: ed.id, title: wordsOf(lineOf(f.node)).slice(0, 500), blocks: kids.map((k) => k.toJSON()), block: false, ...freshOpt() }))
    if (!p) return
    putPage(p)
    ed.edit((tr) => { const g = find(tr.doc, id); if (!g) return false; tr.replaceWith(g.pos, g.pos + g.node.nodeSize, schema.nodes.page.create({ id: bid(), pid: p.id, link: false })); return true })
  }
}

/* ---------- the menu of a block ---------- */
export function blockItems(ed: Ed, ids: string[], a: Anchor): Item[] {
  const f = ids.length === 1 ? find(ed.state.doc, ids[0]) : null
  const isT = ids.some((i) => { const x = find(ed.state.doc, i); return isText(x?.node) || x?.node.type.name === 'pre' })
  const edit = ed.o.edit
  const c = f && 'c' in f.node.attrs ? f.node.attrs.c : null
  const n = f?.node
  return [
    ...(edit && isT ? [{ text: L('حوّله لـ', 'Turn into'), icon: <RefreshCw />, find: 'turn', subW: 220, sub: () => <Menu items={turnItems(ed, ids)} close={shutAll} search={L('ابحث', 'Search')} /> } as Item] : []),
    ...(edit && (isT || n?.type.name === 'toc') ? [{ text: L('اللون', 'Colour'), icon: <Paintbrush />, find: 'color', subW: 220, sub: () => <Menu items={colorItems(c, (x) => ed.color(ids, x))} close={shutAll} /> } as Item] : []),
    ...(edit && n && isText(n) && /^h[1-4]$/.test(n.attrs.t) ? [{ text: L('عنوان بيتفتح ويتقفل', 'Toggle heading'), icon: <ChevronsRight />, sw: n.attrs.tog, f: () => ed.attrs(ids[0], { tog: !n.attrs.tog }) } as Item] : []),
    ...(edit && n && isText(n) && n.attrs.t === 'number' ? [{ text: L('يبدأ من رقم', 'Start from number'), icon: <ListOrdered />, f: async () => { const { askText } = await import('../ui.tsx'); const v = await askText({ title: L('يبدأ من رقم كام؟', 'Start from which number?'), value: String(n.attrs.st ?? 1) }); if (v != null) ed.attrs(ids[0], { st: v.trim() === '' || +v === 1 ? null : +v || null }) } } as Item] : []),
    ...(edit && n && isText(n) && n.attrs.t === 'callout' ? [{ text: L('الأيقونة', 'Icon'), icon: <Smile />, f: () => setTimeout(() => pickIcon(a, (i) => ed.attrs(ids[0], { icon: i || 'none' }))) } as Item] : []),
    ...(edit && n?.type.name === 'table' ? [{ text: L('صف عناوين', 'Header row'), icon: <Table />, sw: n.attrs.head, f: () => ed.attrs(ids[0], { head: !n.attrs.head }) }, { text: L('عمود عناوين', 'Header column'), icon: <Table />, sw: n.attrs.hcol, f: () => ed.attrs(ids[0], { hcol: !n.attrs.hcol }) }, { text: L('على عرض الصفحة', 'Fit to page width'), icon: <Columns2 />, sw: n.attrs.fit, f: () => ed.attrs(ids[0], { fit: !n.attrs.fit }) }] as Item[] : []),
    { sep: true },
    { text: L('انسخ لينك البلوك', 'Copy link to block'), icon: <Link2 />, off: ids.length > 1, f: () => { linkTo(ed, ids[0]) } },
    { text: L('انسخ', 'Copy'), icon: <Copy />, hint: keys('Mod+C'), f: async () => { if (await copyBlocks(ed, ids)) toast(L('اتنسخ', 'Copied')) } },
    ...(edit ? [{ text: L('اعمل نسخة', 'Duplicate'), icon: <Copy />, hint: keys('Mod+D'), f: () => { ed.dup(ids) } }, ...(ed.o.offer ? [] : [{ text: L('انقل لصفحة', 'Move to'), icon: <CornerUpRight />, f: () => { setTimeout(() => moveBlocks(ed, ids, a)) } }]), { text: L('امسح', 'Delete'), icon: <Trash2 />, hint: 'Del', danger: true, f: () => ed.remove(ids) }] as Item[] : []),
    ...(ed.o.comment && !ed.o.nested ? [{ sep: true }, { text: L('علّق', 'Comment'), icon: <MessageSquare />, hint: keys('Mod+Shift+M'), f: () => comment(ed, ids) }] as Item[] : []),
    ...(edit && aiOn() ? [{ text: L('اسأل المساعد الذكي', 'Ask AI'), icon: <Sparkles />, f: () => ask(ed, 'edit') } as Item] : []),
    ...(edit && isT ? [{ text: L('شيل التنسيق', 'Clear formatting'), icon: <Eraser />, f: () => { ed.edit((tr) => { for (const r of roots(tr.doc, ids)) for (const m of ['b', 'i', 'u', 's', 'code', 'fg', 'bg', 'link']) tr.removeMark(r.pos, r.pos + r.node.nodeSize, schema.marks[m]); turn(tr, ids, 'p', { c: null }); return true }) } } as Item] : []),
    ...(S.pub?.tasks && f && isText(f.node) && !ed.o.offer ? [{ text: L('اعمل منه مهمة في Tasks', 'Make a DigiTell task'), icon: <SquareCheckBig />, f: () => { const t = wordsOf(lineOf(f.node)); setTimeout(() => import('../tasks.tsx').then((m) => m.taskPop(a, t, (k) => { ed.edit((tr) => { const g = find(tr.doc, ids[0]); if (!g) return false; const s = g.pos + 2, e = s + lineOf(g.node).content.size; if (e > s) tr.addMark(s, e, schema.marks.link.create({ href: k.url })); else tr.insertText(k.title, s).addMark(s, s + k.title.length, schema.marks.link.create({ href: k.url })); return true }) }, ed.id))) } } as Item] : []),
  ]
}
const shutAll = () => { import('../ui.tsx').then((m) => m.closePops()) }

/* ---------- links ---------- */
export function linkPop(ed: Ed, a: Anchor, onClose?: () => void) {
  const { from, to } = ed.state.selection
  let href = ''
  ed.state.doc.nodesBetween(from, to, (n) => { const m = n.marks.find((x) => x.type.name === 'link'); if (m && !href) href = m.attrs.href })
  const set = (u: string | null) => { const [f, t] = ed.held() || [from, to]; ed.stop(); const tr = ed.state.tr.removeMark(f, t, schema.marks.link); if (u) tr.addMark(f, t, schema.marks.link.create({ href: u })); ed.view.dispatch(tr); ed.view.focus() }
  // The words stay lit while the address is being written, and stay the right ones if somebody types before them.
  ed.hold(from, to)
  pop(a, (close) => <LinkBox href={href} set={(u) => { set(u); close() }} />, { w: 330, onClose: () => { ed.release(); onClose?.() } })
}
function LinkBox({ href, set }: { href: string; set: (u: string | null) => void }) {
  const [q, setQ] = useState(href)
  const [l, setL] = useState<any[]>([])
  useEffect(() => { if (isUrl(q) || !S.ws) { setL([]); return } let on = true; const t = setTimeout(() => call('search', { ws: S.ws.id, q, titles: true, plain: true, n: 8 }).then((r) => on && setL(r.list)).catch(() => {}), 120); return () => { on = false; clearTimeout(t) } }, [q])
  const val = q.trim()
  const direct = isUrl(val) ? fullUrl(val) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) ? 'mailto:' + val : /^(\/|#|mailto:|tel:)/.test(val) ? val : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(val) ? 'https://' + val : ''
  return <form className="menu" onSubmit={(e) => { e.preventDefault(); if (direct) set(direct); else if (l[0]) set(pagePath(l[0].id)) }}><input className="inp" autoFocus dir="auto" value={q} placeholder={L('الصق لينك أو ابحث عن صفحة', 'Paste a link or search pages')} onFocus={(e) => e.target.select()} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 5 }} />
    {direct && direct !== href && <div className="mi at" onClick={() => set(direct)}><span className="mic"><Globe size={16} /></span><span className="mtx"><span dir="ltr">{direct}</span><small>{L('لينك لموقع', 'Link to web page')}</small></span></div>}
    {l.map((p) => <div key={p.id} className="mi" onClick={() => set(pagePath(p.id))}><span className="mic"><PIcon icon={p.icon} kind={p.kind} /></span><span className="mtx"><span dir="auto">{p.title || UNTITLED()}</span></span></div>)}
    {href && <><div className="msep" /><div className="mi danger" onClick={() => set(null)}><span className="mic"><Unlink size={16} /></span><span className="mtx"><span>{L('شيل اللينك', 'Remove link')}</span></span></div></>}</form>
}
/** Opens a link from the page: our own pages open here, everything else in a new window. */
export function follow(href: string, e?: any) {
  try { const u = new URL(safeLink(href), location.origin); const m = u.origin === location.origin && /^\/p\/([0-9a-z]+)$/.exec(u.pathname); if (m) { openPage(m[1], e, { block: u.hash.slice(1) || undefined, view: u.searchParams.get('v') || undefined }); return } if (u.origin === location.origin && !u.pathname.startsWith('/f/') && !u.pathname.startsWith('/s/')) { go(u.pathname + u.search + u.hash); return } window.open(u.href, '_blank', 'noopener') } catch { /* not an address */ }
}
/** Small bubble over a link with its address. */
export function LinkTip({ ed }: { ed: Ed }) {
  const [t, setT] = useState<{ el: HTMLElement; href: string } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (touch) return
    let a: any, b: any
    const root = ed.view.dom
    const over = (e: Event) => { const el = (e.target as Element).closest?.('a.lnk') as HTMLElement | null; if (el && root.contains(el)) { clearTimeout(b); clearTimeout(a); a = setTimeout(() => setT({ el, href: el.getAttribute('href') || '' }), 380) } else { clearTimeout(a); clearTimeout(b); b = setTimeout(() => setT(null), 220) } }
    const keep = (e: Event) => { if (ref.current?.contains(e.target as Element)) clearTimeout(b) }
    root.addEventListener('mouseover', over); root.addEventListener('mouseleave', over); document.addEventListener('mouseover', keep)
    return () => { root.removeEventListener('mouseover', over); root.removeEventListener('mouseleave', over); document.removeEventListener('mouseover', keep); clearTimeout(a); clearTimeout(b) }
  }, [ed])
  useLayoutEffect(() => { if (t && ref.current) computePosition(t.el, ref.current, { placement: 'bottom', strategy: 'fixed', middleware: [offset(5), flip(), shift({ padding: 8 })] }).then((p) => { if (ref.current) Object.assign(ref.current.style, { left: p.x + 'px', top: p.y + 'px' }) }) }, [t])
  if (!t || !t.el.isConnected) return null
  const pick = () => { const p = ed.view.posAtDOM(t.el, 0), $p = ed.state.doc.resolve(p); let from = $p.start(), to = from; $p.parent.forEach((n, o) => { const s = $p.start() + o; const m = n.marks.some((x) => x.type.name === 'link' && x.attrs.href && safeLink(x.attrs.href) === t.href); if (m) { if (!(to === s && to > from)) { if (p >= s && p <= s + n.nodeSize) from = s; else if (p > s + n.nodeSize) from = s } to = s + n.nodeSize; if (p > to) from = to } }); return [Math.min(from, p), Math.max(to, p + 1)] }
  return createPortal(<div ref={ref} className="pop mini ltip" onMouseLeave={() => setT(null)}><Globe size={14} className="dim" /><button className="ell" dir="ltr" onClick={(e) => follow(t.href, e)}>{t.href.replace(/^https?:\/\//, '').replace(/^mailto:/, '')}</button><Ib className="s" tip={L('انسخ', 'Copy')} onClick={async () => { if (await copyText(new URL(t.href, location.href).href)) toast(L('اللينك اتنسخ', 'Link copied')); setT(null) }}><Copy size={13} /></Ib>{ed.o.edit && <Ib className="s" tip={L('عدّل', 'Edit')} onClick={() => { const [a, b] = pick(); ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, a, b))); const r = t.el.getBoundingClientRect(); setT(null); linkPop(ed, r) }}><Pencil size={13} /></Ib>}</div>, document.body)
}
/** After pasting an address on its own: keep it as text, or show it as a page name, a card or the site itself. */
askUrl.f = (ed, url, from, to) => {
  const u = new URL(url)
  const own = u.origin === location.origin && /^\/p\/([0-9a-z]+)$/.exec(u.pathname)?.[1]
  const k = embedOf(url).kind, m = mediaOf(url)
  const swap = (n: any, block: boolean) => { ed.edit((tr) => { if (tr.doc.textBetween(from, Math.min(to, tr.doc.content.size)).length !== to - from) return false; if (!block) { tr.replaceWith(from, to, n); return true } const f = blockAt(tr.doc.resolve(from)); if (!f) return false; tr.delete(from, to); const g = find(tr.doc, f.node.attrs.id)!; if (isText(g.node) && !lineOf(g.node).content.size && !kidsOf(g.node).length) { tr.replaceWith(g.pos, g.pos + g.node.nodeSize, [n, newBlk()]) } else tr.insert(g.pos + g.node.nodeSize, n); return true }); ed.view.focus() }
  const alone = (() => { const $p = ed.state.doc.resolve(from); return $p.parent.type.name === 'line' && !inTable(ed) })()
  const items: Item[] = own
    ? [{ text: L('اسم الصفحة', 'Mention page'), icon: <AtSign />, f: () => swap(schema.nodes.mention.create({ k: 'page', id: own, text: refOf(own)?.title || '', uid: bid() }), false) }, ...(alone ? [{ text: L('بلوك لينك للصفحة', 'Link to page'), icon: <FileText />, f: () => swap(schema.nodes.page.create({ id: bid(), pid: own, link: true }), true) }] : []), { text: L('سيبه لينك', 'Keep as link'), icon: <Link2 />, f: () => ed.view.focus() }]
    : [{ text: L('سيبه لينك', 'Keep as link'), icon: <Link2 />, f: () => ed.view.focus() }, ...(alone ? [{ text: L('كارت للينك', 'Bookmark'), icon: <Bookmark />, f: () => swap(schema.nodes.bookmark.create({ id: bid(), url }), true) }, ...(k || m || !S.me?.id ? [] : [{ text: L('كلام الصفحة كله هنا', 'The whole text of the page'), icon: <Newspaper />, f: () => { const b = blockAt(ed.state.doc.resolve(from)); ed.view.focus(); if (b) import('../clipper.tsx').then((x) => x.intoPage(ed, url, b.node.attrs.id)).catch(oops) } }]), { text: m ? L('اعرضه هنا', 'Show it here') : k ? L(`اعرض ${NAMES[k]} هنا`, `Embed ${NAMES[k]}`) : L('اعرض الموقع هنا', 'Embed'), icon: <Frame />, f: () => swap(m ? schema.nodes.media.create({ id: bid(), k: m, src: url, name: decodeURIComponent(u.pathname.split('/').pop() || '') }) : schema.nodes.embed.create({ id: bid(), url, kind: k }), true) }] : [])]
  if (items.length < 2) return
  const c = ed.view.coordsAtPos(to)
  let done = false
  const shut = pop(new DOMRect(c.left - 10, c.top, 10, c.bottom - c.top), (close) => <PasteMenu items={items} close={() => { done = true; close() }} ed={ed} />, { w: 220, cls: 'mini' })
  // Typing on means the link was fine as it is. The first word of a change is of the paste itself.
  const doc = ed.state.doc, off = ed.on('doc', () => { if (ed.state.doc === doc) return; off(); if (!done) shut() })
}
function PasteMenu({ items, close, ed }: { items: Item[]; close: () => void; ed: Ed }) {
  const [n, setN] = useState(0)
  const at = useRef(0)
  at.current = n
  useEffect(() => { ed.keyer = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { setN((at.current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); return true } if (e.key === 'Enter') { close(); items[at.current].f!(); return true } if (e.key === 'Escape') { close(); return true } return false }; return () => { ed.keyer = null } }, [])
  return <div className="menu" onMouseDown={(e) => e.preventDefault()}>{items.map((i, k) => <div key={k} className={cx('mi', k === n && 'at')} onPointerMove={() => setN(k)} onClick={() => { close(); i.f!() }}><span className="mic">{i.icon}</span><span className="mtx"><span>{i.text}</span></span></div>)}</div>
}

/* ---------- keys and clicks that need menus ---------- */
hooks.key = (ed, e) => {
  const mod = e.ctrlKey || e.metaKey, k = keyOf(e)
  if (!mod) return false
  if (e.shiftKey && k === 'v') { plainNext.on = true; setTimeout(() => { plainNext.on = false }, 600); return false }
  if (k === 'k' && !e.shiftKey && ed.o.edit && !ed.state.selection.empty && !picked(ed.state).length) { e.preventDefault(); const c = ed.view.coordsAtPos(ed.state.selection.from); linkPop(ed, new DOMRect(c.left, c.top, 0, c.bottom - c.top)); return true }
  if (k === 'm' && e.shiftKey && ed.o.comment) { e.preventDefault(); if (ed.state.selection.empty) comment(ed, ed.current()); else import('../comments.tsx').then((m) => m.newThread(ed, { sel: true })); return true }
  if (k === 'e' && e.shiftKey && ed.o.edit) { e.preventDefault(); toMath(ed); return true }
  if (e.key === '/' && ed.o.edit) { e.preventDefault(); const ids = ed.current(); if (ids.length) { ed.pick(ids); const el = ed.el(ids[0]); if (el) menu(el, blockItems(ed, ids, el), { w: 260, search: L('ابحث عن أمر', 'Search actions') }) } return true }
  if (k === 'p' && e.shiftKey && ed.o.edit) { e.preventDefault(); const ids = ed.current(); if (ed.o.offer) hooks.no?.(ed, 'away'); else if (ids.length) moveBlocks(ed, ids, ed.el(ids[0])); return true }
  return false
}
/** The suggestions that the words or the block under the pointer belong to. */
function tagsAt(ed: Ed, e: HTMLElement): string[] {
  const l: string[] = []
  for (let x: HTMLElement | null = e; x && x !== ed.view.dom; x = x.parentElement) if (x.dataset.sug) l.push(x.dataset.sug)
  if (l.length) return [...new Set(l)]
  const id = (e.closest('[data-id]') as HTMLElement | null)?.dataset.id
  return id ? ed.sugs().filter((i) => i.blocks.includes(id)).map(tag) : []
}
hooks.click = (ed, e) => {
  const t = e.target as Element
  const a = t.closest?.('a.lnk') as HTMLAnchorElement | null
  if (a && ed.view.dom.contains(a) && ed.state.selection.empty) { e.preventDefault(); follow(a.getAttribute('href') || '', e); return true }
  const c = t.closest?.('.cm') as HTMLElement | null
  if (c && ed.state.selection.empty) { const id = c.dataset.cm!; import('../comments.tsx').then((m) => m.openThread(ed.id, id, c)); return false }
  const g = ed.state.selection.empty && !ed.agreed ? t.closest?.('ins[data-sug], del[data-sug], .s-ins, .s-del, .s-set') as HTMLElement | null : null
  if (g && ed.view.dom.contains(g) && !t.closest('button, a, input, [data-act]')) {
    const l = tagsAt(ed, g)
    // Whoever is still writing a suggestion does not want its card.
    if (l.length && !(ed.o.offer && l.every((x) => x.startsWith(S.me?.id + ':')))) { import('../suggested.tsx').then((m) => m.openSugs(ed, l, g)); return false }
  }
  const i = t.closest?.('[data-act=icon]') as HTMLElement | null
  if (i && ed.o.edit) { const id = (i.closest('[data-b]') as HTMLElement).dataset.id!; pickIcon(i, (x) => ed.attrs(id, { icon: x || 'none' })); return true }
  return false
}
/** Copies blocks in place; pages and databases among them are copied for real. */
export async function dupBlocks(ed: Ed, ids: string[]) {
  const rs = roots(ed.state.doc, ids)
  const own = rs.filter((r) => ['page', 'db'].includes(r.node.type.name) && !r.node.attrs.link && (r.node.attrs.pid || r.node.attrs.db))
  if (own.length && ed.o.offer) { hooks.no?.(ed, 'holds'); return }
  if (!own.length) { let n: string[] = []; ed.edit((tr) => { const l = rs[rs.length - 1]; const c = copied(rs.map((r) => r.node)).map((x) => linked(fresh(x))); if (!l || !c.length) return false; tr.insert(l.pos + l.node.nodeSize, c); n = c.map((x) => x.attrs.id); return true }); if (n.length) ed.pick(n); return }
  const map = new Map<string, string>()
  for (const r of own) { const id = r.node.attrs.pid || r.node.attrs.db; const p = await tryIt(call('page.dup', { id, block: false })); if (!p) return; putPage(p); map.set(id, p.id) }
  let n: string[] = []
  ed.edit((tr) => { const l = roots(tr.doc, ids).pop(); if (!l) return false; const c = copied(rs.map((r) => r.node)).map((b) => { const id = b.attrs.pid || b.attrs.db; const x = fresh(b); return map.has(id) ? x.type.create({ ...x.attrs, [x.type.name === 'page' ? 'pid' : 'db']: map.get(id) }) : linked(x) }); tr.insert(l.pos + l.node.nodeSize, c); n = c.map((x) => x.attrs.id); return true })
  ed.pick(n)
}
const linked = (n: any): any => { if ((n.type.name === 'page' || n.type.name === 'db') && !n.attrs.link) return n.type.create({ ...n.attrs, link: true }); if (n.isLeaf || n.isTextblock) return n; const c: any[] = []; n.forEach((x: any) => { c.push(linked(x)) }); return n.type.create(n.attrs, c, n.marks) }
