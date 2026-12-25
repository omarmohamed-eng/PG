// Writes a calendar that Google Calendar, Outlook and phones can follow (RFC 5545).
import { DAY, startOfDay, wallDay } from './dates.ts'

export interface CalEvent {
  id: string
  title: string
  /** Whole days are days on the wall, the last one included. Anything else is a real moment. */
  s: number
  e: number
  day: boolean
  text?: string
  url?: string
  place?: string
  at?: [number, number]
  /** When it last changed. */
  et: number
}
const bytes = (c: string) => { const n = c.codePointAt(0)!; return n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4 }
/** No line may be longer than 75 bytes, and no letter may be cut in two. */
export function fold(line: string): string {
  let out = '', n = 0
  for (const c of line) { const b = bytes(c); if (n + b > 75) { out += '\r\n '; n = 1 } out += c; n += b }
  return out
}
const words = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')
const moment = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''), day = (ms: number) => wallDay(ms).replace(/-/g, '')

/** "host" makes the names of the events ours alone, and stays the same so that a changed event replaces the earlier one. */
export function writeIcs(c: { name: string; about?: string; host: string; events: CalEvent[] }): string {
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiTell//Docs//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'NAME:' + words(c.name), 'X-WR-CALNAME:' + words(c.name)]
  if (c.about) l.push('DESCRIPTION:' + words(c.about), 'X-WR-CALDESC:' + words(c.about))
  l.push('REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H')
  for (const e of c.events) {
    l.push('BEGIN:VEVENT', `UID:${e.id}@${c.host}`, 'DTSTAMP:' + moment(e.et), 'LAST-MODIFIED:' + moment(e.et))
    // The end of a whole day is the start of the next one.
    if (e.day) l.push('DTSTART;VALUE=DATE:' + day(e.s), 'DTEND;VALUE=DATE:' + day(startOfDay(e.e) + DAY), 'TRANSP:TRANSPARENT')
    else l.push('DTSTART:' + moment(e.s), 'DTEND:' + moment(e.e))
    l.push('SUMMARY:' + words(e.title))
    if (e.text) l.push('DESCRIPTION:' + words(e.text))
    if (e.place) l.push('LOCATION:' + words(e.place))
    if (e.at) l.push(`GEO:${e.at[0]};${e.at[1]}`)
    if (e.url) l.push('URL:' + e.url)
    l.push('END:VEVENT')
  }
  l.push('END:VCALENDAR')
  return l.map(fold).join('\r\n') + '\r\n'
}
