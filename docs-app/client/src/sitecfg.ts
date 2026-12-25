// Set when the address is a published page rather than the app. The server writes it into the page.
import type { Icon } from '../../shared/types.ts'

export interface SiteCfg {
  slug: string; root: string
  /** What comes before every address: /s/name, or nothing when the site has a host of its own. */
  base: string
  /** Where the app itself lives. */
  app: string
  title: string; icon: Icon; lang: 'ar' | 'en'; theme: 'auto' | 'light' | 'dark'; look: 'dt' | 'classic'; acc?: string
  search: boolean; crumbs: boolean; dup: boolean; ga?: string; nav: { id: string; title: string; icon: Icon; kind?: string }[]
  /** The first page, already fetched. */
  open?: any
  locked?: boolean; gone?: boolean; none?: boolean
  /** Who "me" is in the samples of a ready-made template. */
  me?: string
}
export const SITE: SiteCfg | null = (() => { try { return JSON.parse(document.getElementById('site')?.textContent || 'null') } catch { return null } })()
const asked = new URLSearchParams(location.search)
/** One page by itself, shown small inside one of our own windows, in the look of that window. */
export const EMBED = asked.get('embed') === '1' ? { mode: asked.get('mode') || 'light', look: asked.get('look') || 'dt', acc: asked.get('acc') || 'auto' } : null
/** Page texts that came with an answer, waiting to be shown. */
export const texts = new Map<string, string>()
if (SITE?.open?.doc) texts.set(SITE.open.page.id, SITE.open.doc)
