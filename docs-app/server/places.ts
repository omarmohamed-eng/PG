// Finding a place by name, by a map link, or by a point on the map. Names come from OpenStreetMap, which asks for no more than one search a second,
// so searches wait in line and answers are kept.
import type { PlaceVal } from '../shared/types.ts'
import { readPlace, shortLink } from '../shared/place.ts'
import { fold } from '../shared/engine.ts'
import { Deny } from './access.ts'
import { def, limit, safeFetch, str } from './rpc.ts'

const GEO = (process.env.GEO_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '')
const kept = new Map<string, PlaceVal[]>()
let line: Promise<any> = Promise.resolve(), last = 0
const turn = <T>(f: () => Promise<T>): Promise<T> => {
  const r = line.then(async () => { const w = last + 1100 - Date.now(); if (w > 0) await new Promise((ok) => setTimeout(ok, w)); last = Date.now(); return f() })
  line = r.catch(() => {})
  return r
}
const read = (o: any): PlaceVal | null => {
  if (!o || !Number.isFinite(+o.lat) || !Number.isFinite(+o.lon)) return null
  const full = String(o.display_name || ''), name = String(o.name || full.split(/[,،]/)[0] || '').trim()
  return { name: name.slice(0, 300), addr: full.slice(0, 500), lat: +o.lat, lon: +o.lon }
}
async function ask(path: string): Promise<any> {
  let r
  try { r = await turn(() => safeFetch(GEO + path, { headers: { 'user-agent': 'internal-docs/1.0', accept: 'application/json' }, max: 2e6, ms: 9000 })) } catch { throw new Deny('places_down', 502) }
  if (r.status !== 200) throw new Deny('places_down', 502)
  try { return JSON.parse(r.body.toString('utf8')) } catch { throw new Deny('places_down', 502) }
}
def({
  'place.find': async (c, a): Promise<PlaceVal[]> => {
    limit('pl:' + c.uid, 80, 600000)
    const lang = a.lang === 'en' ? 'en' : 'ar'
    if (a.lat != null) {
      const lat = +a.lat, lon = +a.lon
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return []
      const k = `${lang}|${lat.toFixed(5)},${lon.toFixed(5)}`
      if (!kept.has(k)) kept.set(k, [read(await ask(`/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lon}&accept-language=${lang}`))].filter((q): q is PlaceVal => !!q).map((q) => ({ ...q, lat, lon })))
      return kept.get(k)!
    }
    const q = str(a.q, 1000).trim()
    if (!q) return []
    const own = readPlace(q)
    if (own) return [own]
    if (shortLink(q)) {
      const r = await safeFetch(q, { max: 3e6, ms: 9000 }).catch(() => null), p = r && (readPlace(decodeURIComponent(r.url)) || readPlace(r.body.toString('utf8').slice(0, 2e6)))
      return p ? [p] : []
    }
    if (q.length > 200 || /^https?:/.test(q)) return []
    const k = lang + '|' + fold(q)
    if (!kept.has(k)) {
      const l = await ask(`/search?format=jsonv2&limit=8&accept-language=${lang}&q=${encodeURIComponent(q)}`)
      if (kept.size > 5000) kept.clear()
      kept.set(k, (Array.isArray(l) ? l : []).map(read).filter((x): x is PlaceVal => !!x))
    }
    return kept.get(k)!
  },
})
