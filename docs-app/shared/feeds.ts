// Tables that fill themselves from somewhere else: the shapes the screen and the server share.
import type { PropType } from './types.ts'

export const FEEDS = ['sheet', 'calendar', 'github', 'jira', 'notion', 'sprint', 'tasks', 'json'] as const
export type FeedKind = (typeof FEEDS)[number]
/** How often a table may ask its source for news, in minutes. */
export const EVERY = [15, 60, 360, 1440] as const
/** How far back the first reading goes, in days. Zero is everything. */
export const HISTORY = [30, 90, 365, 0] as const
export const MAX_ROWS = 10000

/** What everyone who can open the table is told about where it comes from. */
export interface FeedNow { kind: FeedKind; every: number; at?: number; err?: string; link?: string; /** Rows that left the source stay, so people may delete those by hand. */ keep?: boolean; /** Added on the way out while a reading is under way: how many rows it has so far. */ busy?: number }

/** The choices that say what to bring. Anything secret travels separately and never comes back. */
export interface FeedConf {
  /** A sheet or a plain web address that answers with a list. */
  url?: string
  /** One sheet of a workbook. */
  tab?: string
  /** The column that tells rows apart. An empty text means there is none, so whole rows are compared. */
  id?: string
  /** The header a key is sent in, for plain addresses. */
  header?: string
  /** Days before and after today, for calendars. */
  back?: number
  ahead?: number
  repos?: string[]
  what?: 'all' | 'issues' | 'pulls'
  site?: string
  email?: string
  projects?: string[]
  /** One project and one person in DigiTell Tasks, by name. */
  project?: string
  person?: string
  /** The source's own way of asking, such as JQL. */
  query?: string
  days?: number
  /** A Notion database. */
  base?: string
  /** Columns added at the source later come along. */
  grow?: boolean
  /** Rows that leave the source stay here. */
  keep?: boolean
}
/** What the person typed that nobody else may read back. */
export interface FeedKey { token?: string; urls?: string[] }

/** One column found at the source, and how it will be kept here. */
export interface FeedCol { key: string; name: string; type: PropType | 'skip'; can: PropType[]; sample: string[]; low?: boolean; fmt?: string; order?: 'dmy' | 'mdy' }
export interface FeedLook { title: string; n: number; /** There is more at the source than this look brought. */ more?: boolean; /** There is more than a table takes. */ cut?: boolean; /** How many the source says it has. */ total?: number; cols: FeedCol[]; top: string[][]; ids?: string[]; id?: string; tabs?: string[]; tab?: string }
/** One finished or failed reading, for the list in the settings window. */
export interface FeedRun { at: number; ms: number; add?: number; set?: number; gone?: number; back?: number; err?: string; hand?: boolean; /** Rows the source has and would not give. */ miss?: number }
