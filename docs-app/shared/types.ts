// Types shared by the server and the browser.
import type { Accent } from './custom.ts'
import type { FeedNow } from './feeds.ts'

export type Color = 'default' | 'gray' | 'brown' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'red'
export const COLORS: Color[] = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']

export type Icon = { t: 'emoji'; v: string } | { t: 'icon'; v: string; c?: Color } | { t: 'img'; v: string } | null
export type Cover = { t: 'img'; v: string; y?: number } | { t: 'grad'; v: string } | null

export type PropType =
  | 'title' | 'text' | 'number' | 'select' | 'multi' | 'status' | 'date' | 'person' | 'files' | 'checkbox'
  | 'url' | 'email' | 'phone' | 'formula' | 'relation' | 'rollup' | 'created_time' | 'created_by'
  | 'edited_time' | 'edited_by' | 'uid' | 'button' | 'place' | 'verification'

export interface Opt { id: string; name: string; color: Color; group?: StatusGroup }
export type StatusGroup = 'todo' | 'doing' | 'done'

export type AggFn =
  | 'none' | 'count_all' | 'count_values' | 'count_unique' | 'count_empty' | 'count_not_empty'
  | 'percent_empty' | 'percent_not_empty' | 'sum' | 'average' | 'median' | 'min' | 'max' | 'range'
  | 'earliest' | 'latest' | 'date_range' | 'checked' | 'unchecked' | 'percent_checked' | 'percent_unchecked'
  | 'show_original' | 'show_unique'

export interface Prop {
  id: string
  name: string
  type: PropType
  icon?: Icon
  desc?: string
  opts?: Opt[]
  num?: { fmt?: string; show?: 'number' | 'bar' | 'ring'; color?: Color; max?: number; dec?: number; hideNum?: boolean }
  date?: { fmt?: 'full' | 'short' | 'mdy' | 'dmy' | 'ymd' | 'relative'; h24?: boolean; hijri?: boolean }
  person?: { limit?: 1 | 0; notify?: boolean; def?: 'me' | '' }
  formula?: { src: string }
  relation?: { db: string; limit?: 1 | 0; back?: string }
  rollup?: { rel: string; prop: string; fn: AggFn; show?: 'number' | 'bar' | 'ring'; color?: Color; max?: number }
  /** Sent with rollups: how the column on the other side looks. Never saved. */
  far?: { type: PropType; name: string; opts?: Opt[]; num?: Prop['num']; date?: Prop['date'] }
  uid?: { prefix?: string }
  /** `by` is who wrote the steps, set by the server. */
  button?: { label?: string; color?: Color; actions: Action[]; by?: string }
  ai?: { kind: 'summary' | 'keywords' | 'translate' | 'custom'; prompt?: string; lang?: string; auto?: boolean }
  /** Who may see or change this column. Missing means everyone who can open the database. */
  access?: { view?: string[]; edit?: string[] }
  hideIn?: 'never' | 'empty' | 'always'
  /** Filled by the table's outside source, under this name there. Nobody can type in it here. */
  sync?: string
}

export interface DateVal { s: string; e?: string; rem?: string }
export interface FileVal { id?: string; url: string; name: string; size?: number; mime?: string }
export interface PlaceVal { name: string; addr?: string; lat: number; lon: number }
export interface VerifyVal { by: string; at: number; until?: number | null }
export type Val = null | undefined | string | number | boolean | string[] | DateVal | FileVal[] | PlaceVal

export type FilterLeaf = { p: string; c: string; v?: any }
export type FilterGroup = { op: 'and' | 'or'; items: (FilterLeaf | FilterGroup)[] }
export interface Sort { p: string; d: 'asc' | 'desc' }
export interface GroupBy {
  p: string
  by?: 'exact' | 'alpha' | 'day' | 'week' | 'month' | 'quarter' | 'year' | 'relative' | 'group' | 'option' | 'range'
  range?: { from: number; to: number; step: number }
  sort?: 'manual' | 'asc' | 'desc' | 'count'
  hideEmpty?: boolean
  hidden?: string[]
  order?: string[]
  closed?: string[]
}

export type ViewType =
  | 'table' | 'board' | 'list' | 'gallery' | 'calendar' | 'timeline' | 'chart' | 'form' | 'map' | 'feed' | 'dashboard'

export interface ViewCfg {
  filter?: FilterGroup
  /** The chips on the bar above the view. */
  quick?: FilterLeaf[]
  sorts?: Sort[]
  group?: GroupBy
  sub?: GroupBy
  /** Column order, and the columns that are hidden. */
  order?: string[]
  hidden?: string[]
  shown?: string[]
  widths?: Record<string, number>
  wrap?: boolean | Record<string, boolean>
  frozen?: number
  lines?: boolean
  calc?: Record<string, AggFn>
  groupCalc?: { p: string; fn: AggFn }
  openIn?: 'side' | 'center' | 'full'
  limit?: number
  colors?: { f: FilterLeaf; color: Color; on: 'row' | 'prop' }[]
  showTitle?: boolean
  cover?: { from: 'none' | 'cover' | 'content' | 'prop'; p?: string; fit?: boolean; size?: 's' | 'm' | 'l' }
  colorCols?: boolean
  dateProp?: string
  endProp?: string
  calMode?: 'month' | 'week' | 'day'
  weekends?: boolean
  zoom?: 'hours' | 'day' | 'week' | 'biweek' | 'month' | 'quarter' | 'year'
  tlTable?: boolean
  arrows?: string
  place?: string
  chart?: ChartCfg
  form?: FormCfg
  dash?: { rows: { h?: number; items: { view: string; w: number }[] }[]; filters?: FilterLeaf[] }
  subItems?: 'nested' | 'parents' | 'flat' | 'off'
}

export interface ChartCfg {
  kind: 'column' | 'bar' | 'line' | 'donut' | 'number'
  x?: GroupBy
  y?: { fn: AggFn; p?: string }
  split?: GroupBy
  color?: string
  height?: 's' | 'm' | 'l' | 'xl'
  smooth?: boolean
  area?: boolean
  cumulative?: boolean
  labels?: boolean
  legend?: boolean
  grid?: 'none' | 'x' | 'y' | 'both'
  goal?: { v: number; name?: string }
  sort?: 'x_asc' | 'x_desc' | 'y_asc' | 'y_desc'
  omitZero?: boolean
  caption?: string
  stack?: 'stack' | 'percent' | 'group'
}

export interface FormQ {
  p: string
  title?: string
  desc?: string
  req?: boolean
  long?: boolean
  /** Show only when an earlier answer matches (a paid Notion feature). */
  when?: FilterGroup
  max?: number
}
export interface FormCfg {
  title?: string
  desc?: string
  cover?: Cover
  icon?: Icon
  qs: FormQ[]
  submit?: string
  thanks?: { title?: string; desc?: string; again?: boolean; redirect?: string }
  closed?: boolean
  closeAt?: string
  maxAnswers?: number
  anon?: boolean
  who?: 'web' | 'ws' | 'none'
  notify?: string[]
  key?: string
  color?: Color
}

export interface View {
  id: string
  owner: string
  db: string
  name: string
  type: ViewType
  icon?: Icon
  cfg: ViewCfg
  pos: string
  by?: string
  dash?: string | null
}

export interface DbSettings {
  desc?: string
  inline?: boolean
  locked?: boolean
  /** Property ids that hold the parent and children for sub-items, and dependencies. */
  sub?: { parent: string; child: string }
  dep?: { blockedBy: string; blocking: string; shift?: 'overlap' | 'keep' | 'none'; weekends?: boolean }
  rowAccess?: { prop: string; level: Level }[]
  defTpl?: string | null
  layout?: { hideEmpty?: boolean; pinned?: string[]; tabs?: boolean }
  /** The table fills itself from another program. Written by the server only. */
  sync?: FeedNow
  tasks?: boolean
}

export type Level = 'none' | 'view' | 'comment' | 'content' | 'edit' | 'full'
export const LEVELS: Level[] = ['none', 'view', 'comment', 'content', 'edit', 'full']
export const atLeast = (a: Level | undefined, b: Level) => LEVELS.indexOf(a || 'none') >= LEVELS.indexOf(b)

export interface PageOpt {
  font?: 'sans' | 'serif' | 'mono'
  small?: boolean
  full?: boolean
  lock?: boolean
  dir?: 'auto' | 'rtl' | 'ltr'
  outline?: boolean
  numHeads?: boolean
  backlinks?: 'open' | 'pop' | 'off'
  comments?: 'open' | 'min' | 'off'
  /** The form view this row came from. */
  form?: string
  /** Kept by the team as a template to copy. */
  template?: { text?: string; by?: string; at?: number }
  /** Which ready-made template a copy on the shelf belongs to. */
  shelf?: string
  /** The address of the web page this one was saved from. */
  src?: string
}

export interface PageMeta {
  id: string
  ws: string
  /** "sync" holds the body of a synced block. It is never shown as a page of its own. */
  kind: 'page' | 'db' | 'sync'
  parent: string | null
  space: string | null
  owner: string | null
  title: string
  icon: Icon
  cover: Cover
  pos: string
  opt: PageOpt
  tpl?: boolean
  num?: number | null
  ct: number
  cb: string | null
  et: number
  eb: string | null
  trashed?: number | null
  verify?: VerifyVal | null
  pub?: PubCfg | null
  level?: Level
  shared?: boolean
  restricted?: boolean
  /** A table whose column names mostly read from right to left. */
  rtl?: boolean
  kids?: boolean
  inline?: boolean
  /** Nothing is written in it yet. */
  empty?: boolean
}

export interface PubCfg {
  on: boolean
  slug?: string
  dup?: boolean
  index?: boolean
  until?: number | null
  theme?: 'auto' | 'light' | 'dark'
  look?: 'dt' | 'classic'
  acc?: Accent
  /** The pages right under this one, as links along the top. */
  nav?: boolean
  /** An address of its own that points at this server. */
  host?: string
  /** Addresses it had before; they still lead here. */
  old?: string[]
  search?: boolean
  crumbs?: boolean
  ga?: string
  desc?: string
  pass?: string
}

export interface Row extends PageMeta {
  props: Record<string, Val>
  /** Formulas and rollups, worked out on the server. */
  c?: Record<string, any>
  /** First picture inside the page, for card covers. */
  img?: string | null
}

export interface DbData {
  id: string
  props: Prop[]
  settings: DbSettings
}

export type Trigger =
  | { k: 'added' }
  | { k: 'edited'; p: string | '*'; c?: string; v?: any }
  | { k: 'every'; unit: 'day' | 'week' | 'month' | 'year'; n?: number; days?: number[]; date?: number; time: string; tz?: string }

export type Action =
  | { k: 'set'; p: string; op?: 'set' | 'add' | 'remove' | 'clear' | 'toggle' | 'inc'; v?: any; f?: string }
  | { k: 'addPage'; db: string; title?: string; vals?: { p: string; v?: any; f?: string }[]; tpl?: string; open?: boolean }
  | { k: 'editPages'; db: string; filter?: FilterGroup; vals: { p: string; op?: string; v?: any; f?: string }[] }
  | { k: 'notify'; to: string[]; toProp?: string; msg: string }
  | { k: 'mail'; to: string; subject: string; body: string }
  /** In the text of a page the address and keys are kept on the server, under the name in `hook`. */
  | { k: 'webhook'; url: string; props?: string[]; headers?: { k: string; v: string }[]; hook?: string }
  | { k: 'insert'; blocks: any[]; where?: 'above' | 'below' | 'top' | 'bottom' }
  | { k: 'open'; page?: string; url?: string }
  | { k: 'confirm'; msg: string; yes?: string; no?: string }
  | { k: 'archive'; db?: string; filter?: FilterGroup }
  | { k: 'var'; name: string; f: string }
  | { k: 'task'; title: string; f?: string }
  /** Gives an agent work, about the page and with a note. */
  | { k: 'agent'; id: string; note?: string }

export interface Automation {
  id: string
  db: string
  name: string
  on: boolean
  any: 'any' | 'all'
  triggers: Trigger[]
  view?: string | null
  actions: Action[]
  by: string
  last?: number | null
  err?: string | null
}

export interface User {
  id: string
  name: string
  email: string
  avatar?: string | null
  color?: string
  /** An agent, which has an icon where a person has a photo. */
  bot?: boolean
  icon?: Icon
}
