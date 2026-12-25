// Reading a place out of coordinates or a map link.
import type { PlaceVal } from './types.ts'

export function readPlace(t: string): PlaceVal | null {
  const m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(t) || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(t) || /[?&](?:q|ll|query|center|mlat|daddr)=(-?\d+\.\d+)(?:,|%2C|&mlon=)\+?(-?\d+\.\d+)/i.exec(t) || /\/search\/(-?\d+\.\d+),\+?(-?\d+\.\d+)/.exec(t) || /^\s*(-?\d+(?:\.\d+)?)\s*[,،]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(t)
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return null
  const n = /\/place\/([^/@?]+)/.exec(t)
  let name = ''
  try { name = n ? decodeURIComponent(n[1].replace(/\+/g, ' ')) : '' } catch { /* a broken link still has its coordinates */ }
  return { name: name || `${(+m[1]).toFixed(5)}, ${(+m[2]).toFixed(5)}`, lat: +m[1], lon: +m[2] }
}
/** Short map links hide the place until they are opened. */
export const shortLink = (t: string) => /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\/\S+$/.test(t.trim())
