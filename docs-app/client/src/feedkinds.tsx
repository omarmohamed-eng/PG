// Tables that follow an outside source: what each source is called and looks like, and the mark such a table carries.
import { Braces, CalendarDays, ExternalLink, FileSpreadsheet, GitPullRequest, ListChecks, NotebookText, RefreshCw, Rocket, Settings2, SquareKanban, TriangleAlert } from 'lucide-react'
import type { FeedKind, FeedNow } from '../../shared/feeds.ts'
import { call } from './api.ts'
import { ago, count, errText, L } from './i18n.ts'
import { S, tryIt } from './store.ts'
import { cx, menu, Spin, type Item } from './ui.tsx'
import type { Vw } from './db/core.tsx'

interface Look { name: [string, string]; about: [string, string]; I: any; c: string }
export const KIND: Record<FeedKind, Look> = {
  sheet: { name: ['Google Sheets وExcel', 'Google Sheets and Excel'], about: ['شيت أو ملف Excel أو CSV بلينك', 'A sheet, Excel or CSV file by its link'], I: FileSpreadsheet, c: 'c-green' },
  calendar: { name: ['التقويم', 'Calendar'], about: ['مواعيد Google وOutlook وiCloud', 'Google, Outlook and iCloud events'], I: CalendarDays, c: 'c-blue' },
  github: { name: ['GitHub', 'GitHub'], about: ['المشاكل والـpull requests', 'Issues and pull requests'], I: GitPullRequest, c: 'c-purple' },
  jira: { name: ['Jira', 'Jira'], about: ['المهام بحالتها والمسؤول عنها', 'Issues with their status and assignee'], I: SquareKanban, c: 'c-blue' },
  notion: { name: ['Notion', 'Notion'], about: ['جدول من مساحتك على Notion', 'A database from your Notion workspace'], I: NotebookText, c: 'c-gray' },
  sprint: { name: ['DigiTell Sprint', 'DigiTell Sprint'], about: ['شغل فريق السوفت وير', 'The software team’s work'], I: Rocket, c: 'c-orange' },
  tasks: { name: ['DigiTell Tasks', 'DigiTell Tasks'], about: ['مهام فريق DigiTell', 'The DigiTell team’s tasks'], I: ListChecks, c: 'c-orange' },
  json: { name: ['لينك بيانات (API)', 'Web address (API)'], about: ['أي عنوان بيرجّع JSON أو CSV', 'Any address that answers with JSON or CSV'], I: Braces, c: 'c-gray' },
}
export const feedName = (k: string) => { const x = KIND[k as FeedKind]; return x ? L(...x.name) : k }
export const FeedTile = ({ k, s, bad }: { k: FeedKind; s?: boolean; bad?: boolean }) => { const x = KIND[k], I = x.I; return <span className={cx('im-t', s && 's', bad ? 'c-yellow' : x.c)}>{bad ? <TriangleAlert size={s ? 16 : 20} /> : <I size={s ? 16 : 20} />}</span> }
export const everyText = (n: number) => (n < 60 ? L(`كل ${n === 15 ? 'ربع ساعة' : n + ' دقيقة'}`, `Every ${n} minutes`) : n === 60 ? L('كل ساعة', 'Every hour') : n < 1440 ? L(`كل ${n / 60} ساعات`, `Every ${n / 60} hours`) : L('كل يوم', 'Every day'))
export const rowsText = (n: number) => count(n, ['صف واحد', 'صفين', 'صفوف', 'صف'], ['row', 'rows'])

/** One line about how things stand: reading now, in trouble, or up to date. */
export function feedLine(s: FeedNow): string {
  if (s.busy !== undefined) return s.busy ? L(`بيتحدّث دلوقتي، قرا ${rowsText(s.busy)}`, `Updating now, ${rowsText(s.busy)} so far`) : L('بيتحدّث دلوقتي', 'Updating now')
  if (s.err) return errText(s.err)
  return s.at ? L(`اتحدّث ${ago(s.at)}، وبيتحدّث ${everyText(s.every)}`, `Updated ${ago(s.at)}, checks ${everyText(s.every).toLowerCase()}`) : L('لسه ماتقراش', 'Not read yet')
}
export const feedNow = (db: string) => { const s = S.dbs.get(db)?.db.settings.sync; if (s) s.busy ??= 0; return tryIt(call('feed.run', { db })) }
export const syncWin = (db: string) => { import('./feed.tsx').then((m) => m.syncWin(db)) }

/** Beside the tools of a table that fills itself: where from, how fresh, and a way to ask again. */
export function SyncMark({ x }: { x: Vw }) {
  const s = x.d.db.settings.sync
  if (!s) return null
  const busy = s.busy !== undefined, I = KIND[s.kind].I, bad = !!s.err && !busy
  const items = (): Item[] => {
    const n = S.dbs.get(x.db)?.db.settings.sync || s
    return [
      { node: <div className={cx('fsync-h', !!n.err && n.busy === undefined && 'bad')} key="h"><FeedTile k={n.kind} s bad={!!n.err && n.busy === undefined} /><span><b>{feedName(n.kind)}</b><small>{feedLine(n)}</small></span></div> },
      ...(x.may ? [{ text: L('حدّثه دلوقتي', 'Update now'), icon: <RefreshCw />, off: n.busy !== undefined, f: () => { feedNow(x.db) } }] : []),
      ...(n.link ? [{ text: L(`افتح ${feedName(n.kind)}`, `Open ${feedName(n.kind)}`), icon: <ExternalLink />, f: () => { window.open(n.link, '_blank', 'noopener') } }] : []),
      ...(x.mayDb ? [{ text: L('إعدادات المزامنة', 'Sync settings'), icon: <Settings2 />, f: () => syncWin(x.db) }] : []),
    ]
  }
  return <button className={cx('fsync', bad && 'is-bad')} data-tip={`${feedName(s.kind)}: ${feedLine(s)}`} onClick={(e) => menu(e.currentTarget, items, { w: 280 })}>
    {busy ? <Spin size={15} /> : bad ? <TriangleAlert size={15} /> : <I size={15} />}<span>{busy ? (s.busy ? rowsText(s.busy) : L('بيتحدّث', 'Updating')) : bad ? L('محتاج نظرة', 'Needs a look') : s.at ? L(`اتحدّث ${ago(s.at)}`, `Updated ${ago(s.at)}`) : L('لسه ماتقراش', 'Not read yet')}</span></button>
}
