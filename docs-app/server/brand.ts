// The company's own logo and first look. People meet the main workspace's before they sign in; every other workspace's is for its own people.
import type { Request, Response } from 'express'
import { brandOf, homeSet, sideSet, type Brand, type HomeSet, type SideSet } from '../shared/custom.ts'
import { Deny, roleIn } from './access.ts'
import { mainWs } from './auth.ts'
import { deliver, pictureOf } from './files.ts'
import { wss, type Ws } from './store.ts'

/** What an admin sent, with a logo only when it is a picture of this workspace. Nothing left means nothing to keep. */
export function cleanBrand(ws: string, x: unknown): Brand | null {
  const { logo, ...b } = brandOf(x), l = logo && pictureOf(logo, ws) ? { logo } : {}
  return Object.keys({ ...b, ...l }).length ? { ...b, ...l } : null
}
/** The first page and side list of people who have not arranged their own. */
export function cleanFirst(x: any): { home?: HomeSet; side?: SideSet } | null {
  return x?.home || x?.side ? { ...(x.home ? { home: homeSet(x.home) } : {}), ...(x.side ? { side: sideSet(x.side) } : {}) } : null
}
/** What the sign-in page shows. */
export function brandOut(w: Ws | undefined) {
  if (!w?.settings.brand) return null
  const { logo, ...b } = w.settings.brand, f = logo && pictureOf(logo, w.id)
  return { name: w.name, ...b, ...(f ? { logo: `/brand/${w.id}?v=${f.id}` } : {}) }
}
export function sendLogo(req: Request, res: Response, uid: string | null) {
  const w = wss.get(String(req.params.ws)), f = w && (w === mainWs() || (uid && roleIn(uid, w.id))) ? pictureOf(w.settings.brand?.logo, w.id) : null
  if (!f) throw new Deny('not_found', 404)
  deliver(req, res, f)
}
