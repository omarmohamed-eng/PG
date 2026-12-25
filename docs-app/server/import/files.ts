// The files inside an export, found by the links that point at them.
import type { Color, Cover, Icon } from '../../shared/types.ts'
import { decodeURIComponentSafe } from '../../shared/html2blocks.ts'
import type { Entry } from '../zip.ts'
import { safeFetch } from '../rpc.ts'
import type { Book, Item } from './book.ts'

export const HEX = /([0-9a-f]{32})(?=\.\w+$|$|[?#/])/
export const hexOf = (s: string) => { const m = [...s.replace(/([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})/g, '$1$2$3$4$5').matchAll(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g)]; return m.length ? m[m.length - 1][0] : null }
/** A file name without the page id Notion adds to it. */
export const bare = (name: string) => name.replace(/\.(html?|md|csv)$/i, '').replace(/_all$/, '').replace(/\s+[0-9a-f]{32}$/, '').replace(/\s+[0-9a-f]{4}(?:[0-9a-f]{4})?$/, (m) => (/\d/.test(m) && /[a-f]/.test(m) ? '' : m))
export const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const extOf = (p: string) => (/\.([a-z0-9]+)$/i.exec(p)?.[1] || '').toLowerCase()
export function join(dir: string, rel: string): string {
  const out = rel.startsWith('/') ? [] : dir ? dir.split('/') : []
  for (const x of rel.split('/')) { if (!x || x === '.') continue; if (x === '..') out.pop(); else out.push(x) }
  return out.join('/')
}

export class Files {
  map = new Map<string, Entry>()
  hex = new Map<string, string>()
  low = new Map<string, string>()
  saved = new Map<string, { url: string; name: string; size: number; mime: string } | null>()
  book: Book
  constructor(list: Entry[], book: Book) {
    this.book = book
    for (const e of list) {
      const p = e.name.normalize('NFC')
      if (this.map.has(p)) continue
      this.map.set(p, e)
      this.low.set(p.toLowerCase(), p)
      const h = hexOf(baseOf(p))
      // The page itself wins over other files that carry its id.
      if (h && (!this.hex.has(h) || /\.(html?|md)$/i.test(p))) this.hex.set(h, p)
    }
  }
  paths(...ext: string[]) { return [...this.map.keys()].filter((p) => ext.includes(extOf(p))) }
  find(dir: string, href: string): string | null {
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return null
    const raw = href.split(/[?#]/)[0]
    for (const h of [decodeURIComponentSafe(raw), raw]) {
      const p = join(dir, h).normalize('NFC')
      if (this.map.has(p)) return p
      const l = this.low.get(p.toLowerCase())
      if (l) return l
    }
    const h = hexOf(raw)
    return (h && this.hex.get(h)) || null
  }
  read(p: string): Buffer { const e = this.map.get(p)!; return e.file.read(e) }
  text(p: string): string { return this.read(p).toString('utf8').replace(/^\ufeff/, '') }
  /** A file in a column: saved when it came along, kept as an address when it did not. */
  val(dir: string, src: string, page: string | null) {
    const p = this.find(dir, src)
    if (p) { const s = this.keep(p, page); return s && { url: s.url, name: s.name, size: s.size, mime: s.mime } }
    return /^https?:/.test(src) ? { url: src, name: decodeURIComponentSafe(baseOf(src.split(/[?#]/)[0])) || src } : null
  }
  /** Saves a file from the export once, however many pages show it. */
  keep(p: string, page: string | null = null) {
    if (this.saved.has(p)) return this.saved.get(p)!
    let r: any = null
    try { r = this.book.save(baseOf(p), this.read(p), page) } catch { this.book.note('file', baseOf(p)) }
    this.saved.set(p, r)
    return r
  }
}

/* ---------- what sits under what ---------- */
export interface Doc0 { path: string; dir: string; links: Set<string> }
/** The folders a page may keep its own pages in: with the id in the name, and without. */
export const foldersOf = (p: string) => { const n = p.replace(/(_all)?\.\w+$/, ''); return [...new Set([n, (dirOf(n) ? dirOf(n) + '/' : '') + bare(baseOf(n))])] }
/** Puts every page under the page that owns its folder. When all files share one folder, the links between them decide. */
export function nest(b: Book, docs: Map<string, Doc0>, itemAt: (p: string) => Item | undefined, make?: (dir: string) => Item) {
  const own = new Map<string, string[]>(), made = new Map<string, Item>()
  for (const d of docs.values()) for (const x of foldersOf(d.path)) { const l = own.get(x); if (l) { if (!l.includes(d.path)) l.push(d.path) } else own.set(x, [d.path]) }
  const above = (i: Item, k: Item) => { for (let x: Item | undefined = i, n = 0; x && n < 200; n++, x = x.up ? b.items.get(x.up) : undefined) if (x === k) return true; return false }
  const ofDir = (dir: string, self: string): Item | null => {
    for (let at = dir; at; at = dirOf(at)) {
      const l = (own.get(at) || []).filter((p) => p !== self)
      const p = l.length > 1 ? l.find((x) => docs.get(x)!.links.has(self)) || l[0] : l[0]
      const i = p ? itemAt(p) : null
      if (i) return i
      if (make) { let m = made.get(at); if (!m) { m = make(at); made.set(at, m); const u = ofDir(dirOf(at), ''); if (u && u !== m) m.up = u.key } return m }
    }
    return null
  }
  for (const d of docs.values()) {
    const it = itemAt(d.path)
    if (!it || it.up) continue
    let u = ofDir(d.dir, d.path)
    if (!u) { const q = [...docs.values()].find((x) => x.path !== d.path && x.links.has(d.path)); u = (q && itemAt(q.path)) || null }
    if (u && u.kind === 'page' && !above(u, it)) it.up = u.key
  }
}

/* ---------- icons and covers ---------- */
/** Notion's own icon drawings stay with Notion; ours stand in for them. */
const ICONS: Record<string, string> = {
  document: 'file-text', page: 'file-text', 'checkmark-square': 'circle-check', checkmark: 'check-check', 'checkmark-line': 'list-checks', calendar: 'calendar', 'calendar-day': 'calendar-days', 'calendar-week': 'calendar-days', 'calendar-month': 'calendar-days', book: 'book', 'book-closed': 'book', bookmark: 'bookmark', home: 'house', 'home-alternate': 'house', people: 'users',
  user: 'user', 'user-circle': 'user-round', 'user-group': 'users', group: 'users', target: 'target', 'priority-high': 'flag', 'priority-mid': 'flag', 'priority-low': 'flag', flag: 'flag', 'flag-swallowtail': 'flag', rocket: 'rocket', star: 'star', heart: 'heart', light: 'lightbulb', 'light-bulb': 'lightbulb', gear: 'settings', settings: 'settings', tools: 'wrench', wrench: 'wrench', hammer: 'hammer',
  briefcase: 'briefcase', archive: 'archive', folder: 'folder', inbox: 'inbox', mail: 'mail', envelope: 'mail', phone: 'phone', chat: 'message-circle', 'chat-bubble': 'message-circle', megaphone: 'megaphone', camera: 'camera', image: 'image', photo: 'image', video: 'video', 'video-camera': 'video', music: 'music', headphones: 'headphones', microphone: 'mic', globe: 'globe', map: 'map', 'map-pin': 'map-pin', location: 'map-pin',
  airplane: 'plane', car: 'car', train: 'train', bicycle: 'bike', cart: 'shopping-cart', 'shopping-cart': 'shopping-cart', 'shopping-bag': 'shopping-bag', tag: 'tag', 'price-tag': 'tag', cash: 'banknote', money: 'banknote', currency: 'coins', coins: 'coins', 'credit-card': 'credit-card', wallet: 'wallet', bank: 'landmark', chart: 'chart-column', 'chart-line': 'chart-line', graph: 'chart-line', 'pie-chart': 'chart-pie', table: 'table', list: 'list-checks', 'list-indent': 'list-todo', grid: 'layout-grid', kanban: 'kanban', board: 'kanban', timeline: 'columns-3',
  clock: 'clock', 'clock-alternate': 'clock', alarm: 'alarm-clock', hourglass: 'hourglass', timer: 'timer', bell: 'bell', lock: 'lock', key: 'key', shield: 'shield', code: 'code', terminal: 'terminal', bug: 'bug', database: 'database', cloud: 'cloud', computer: 'monitor', laptop: 'laptop', server: 'server', robot: 'bot', 'magic-wand': 'sparkles', magic: 'sparkles', science: 'flask-conical', beaker: 'flask-conical', atom: 'atom', 'graduate-cap': 'graduation-cap', 'graduation-cap': 'graduation-cap', education: 'graduation-cap', school: 'school',
  pencil: 'pencil', compose: 'notebook-pen', paint: 'palette', palette: 'palette', 'paint-palette': 'palette', brush: 'brush', gift: 'gift', cake: 'cake', trophy: 'trophy', medal: 'medal', award: 'award', crown: 'crown', fire: 'flame', flame: 'flame', sun: 'sun', moon: 'moon', snowflake: 'snowflake', leaf: 'leaf', tree: 'tree-pine', flower: 'flower', drop: 'droplet', dining: 'utensils', 'fork-knife': 'utensils', food: 'utensils', pizza: 'pizza', coffee: 'coffee', cup: 'coffee', dumbbell: 'dumbbell', gym: 'dumbbell', running: 'activity', health: 'heart-pulse', medicine: 'pill', bed: 'moon', movie: 'film', clapboard: 'film', film: 'film', games: 'gamepad-2', 'game-controller': 'gamepad-2', puzzle: 'puzzle',
  link: 'link', attachment: 'paperclip', paperclip: 'paperclip', pin: 'map-pin', search: 'search', 'magnifying-glass': 'search', filter: 'filter', refresh: 'refresh-cw', reload: 'refresh-cw', sync: 'refresh-cw', arrow: 'navigation', 'arrow-right': 'navigation', package: 'package', box: 'package', building: 'building', office: 'building-2', store: 'store', factory: 'building', handshake: 'handshake', 'thumbs-up': 'thumbs-up', eye: 'eye', info: 'info', 'info-alternate': 'info', question: 'circle-help', help: 'circle-help', warning: 'triangle-alert', alert: 'triangle-alert', plus: 'circle', cross: 'circle', checklist: 'list-checks', clipping: 'clipboard', clipboard: 'clipboard', news: 'newspaper', newspaper: 'newspaper', signature: 'pen-tool', passport: 'id-card', suitcase: 'briefcase', luggage: 'briefcase', beach: 'umbrella', mountains: 'mountain', compass: 'compass',
}
const COLOR: Record<string, Color> = { lightgray: 'gray', gray: 'gray', brown: 'brown', orange: 'orange', yellow: 'yellow', green: 'green', blue: 'blue', purple: 'purple', pink: 'pink', red: 'red' }
export function notionIcon(name: string, color?: string): Icon {
  const n = name.toLowerCase().replace(/_/g, '-').replace(/-(filled|outline|alternate|fill)$/, '')
  return { t: 'icon', v: ICONS[n] || ICONS[n.split('-')[0]] || 'file-text', c: COLOR[(color || '').toLowerCase()] || 'default' }
}
export function iconOf(src: string, save?: (src: string) => string | null): Icon | (() => Icon) {
  const m = /notion\.(?:so|com|site)\/icons\/([\w-]+?)_(lightgray|gray|brown|orange|yellow|green|blue|purple|pink|red)\.svg/i.exec(src)
  if (m) return notionIcon(m[1], m[2])
  if (/^https?:/.test(src)) return { t: 'img', v: src }
  return () => { const u = save?.(src); return u ? { t: 'img', v: u } : null }
}
/** Notion's plain colour covers become ours; its picture covers are kept as pictures on the page that uses them. */
export function coverOf(src: string, y: number | undefined, save?: (src: string) => string | null): Cover | (() => Cover) {
  const m = /page-cover\/(solid|gradients)_(\w+)\.\w+/.exec(src)
  if (m) { const g: Record<string, string> = { red: 'coral', yellow: 'gold', blue: 'sea', beige: 'sand', '2': 'rose', '3': 'dusk', '4': 'mint', '5': 'sea', '8': 'lilac', '10': 'coral', '11': 'night' }; return { t: 'grad', v: g[m[2]] || 'sand' } }
  const at = y != null && Number.isFinite(y) ? { y } : {}
  if (/^https?:/.test(src)) return { t: 'img', v: src, ...at }
  return () => { const u = save?.(src); return u ? { t: 'img', v: u, ...at } : null }
}
/** Brings a file over from an address, or keeps pointing at it when that is not possible. */
export async function fetchFile(b: Book, url: string, name: string, page: string | null, max: number): Promise<{ url: string; name: string; size: number; mime: string } | null> {
  try {
    const r = await safeFetch(url, { max, ms: 120000, headers: { accept: '*/*' } })
    if (r.status !== 200 || !r.body.length) return null
    return b.save(name, r.body, page)
  } catch { return null }
}
