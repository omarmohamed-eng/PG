// Calendars: any address that gives an .ics file, such as Google Calendar's secret address, Outlook and iCloud.
// Events that repeat become one row for each time, inside a window around today.
import ICAL from 'ical.js'
import { MAX_ROWS } from '../../shared/feeds.ts'
import { DAY, fromWall, isZone, toWall, wallDay, wallTime } from '../../shared/dates.ts'
import { decodeText } from '../../shared/csv.ts'
import { pause } from '../import/book.ts'
import { ask, FeedErr, human, plain, webUrl, type Ask, type Field, type Haul, type Rec, type Source } from './kit.ts'

/** Outlook writes zones by Windows' own names. */
const WIN: Record<string, string> = {
  'Arab Standard Time': 'Asia/Riyadh', 'Egypt Standard Time': 'Africa/Cairo', 'Arabian Standard Time': 'Asia/Dubai', 'Arabic Standard Time': 'Asia/Baghdad', 'Jordan Standard Time': 'Asia/Amman', 'Middle East Standard Time': 'Asia/Beirut', 'Syria Standard Time': 'Asia/Damascus',
  'Libya Standard Time': 'Africa/Tripoli', 'Morocco Standard Time': 'Africa/Casablanca', 'Sudan Standard Time': 'Africa/Khartoum', 'Turkey Standard Time': 'Europe/Istanbul', 'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Chisinau', 'India Standard Time': 'Asia/Kolkata', 'Pakistan Standard Time': 'Asia/Karachi', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles',
}
const CALL = /https:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com)\/[^\s<>"')\]]+/i

/** The .ics address behind the links people copy from Google Calendar's own pages. */
export function calUrl(raw: string): string {
  const u = webUrl(raw)
  if (u.hostname !== 'calendar.google.com' || u.pathname.endsWith('.ics')) return u.href
  let id = u.searchParams.get('src')
  const cid = u.searchParams.get('cid')
  if (!id && cid) id = cid.includes('@') ? cid : Buffer.from(cid, 'base64').toString('utf8')
  return id?.includes('@') ? `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics` : u.href
}

const F = (ar: boolean): Field[] => [
  { key: 'title', name: ['الميعاد', 'Event'], type: 'title' }, { key: 'when', name: ['الوقت', 'When'], type: 'date' }, { key: 'who', name: ['المدعوين', 'Guests'], type: 'multi', can: ['multi', 'person', 'text'] },
  { key: 'where', name: ['المكان', 'Where'], type: 'text', can: ['text', 'select'] }, { key: 'call', name: ['لينك المقابلة', 'Call link'], type: 'url' }, { key: 'by', name: ['صاحب الدعوة', 'Organizer'], type: 'select', can: ['select', 'person', 'text'], low: true },
  { key: 'about', name: ['التفاصيل', 'Details'], type: 'text', low: true }, { key: 'repeat', name: ['متكرر', 'Repeats'], type: 'checkbox', low: true }, { key: 'state', name: ['الرد', 'Answer'], type: 'select', off: true, opts: [{ name: ar ? 'مؤكد' : 'Confirmed', color: 'green' }, { name: ar ? 'مبدئي' : 'Tentative', color: 'yellow' }] },
  { key: 'cal', name: ['التقويم', 'Calendar'], type: 'select' }, { key: 'link', name: ['لينك الميعاد', 'Event link'], type: 'url', off: true },
]

/** The library hands the names of calendars over as they are written in the file, with a mark before each comma. */
const unmark = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c) => (/n/i.test(c) ? ' ' : c)).trim()
export async function readIcs(text: string, a: Pick<Ask, 'tz' | 'ar' | 'conf' | 'stopped'>, now = Date.now(), given = ''): Promise<{ name: string; rows: Rec[]; from: number; cut: boolean }> {
  const { tz } = a, from = now - (a.conf.back ?? 30) * DAY, to = now + (a.conf.ahead ?? 180) * DAY
  let jcal: any
  try { jcal = ICAL.parse(text) } catch { throw new FeedErr('cal_format') }
  const roots = (Array.isArray(jcal[0]) ? jcal : [jcal]) as any[]
  const wall = (t: ICAL.Time) => Date.UTC(t.year, t.month - 1, t.day, t.isDate ? 0 : t.hour, t.isDate ? 0 : t.minute, t.isDate ? 0 : t.second)
  /** The real moment. A zone's own current rules win over the copy inside the file, which is often years old. */
  const real = (t: ICAL.Time): number => {
    const w = wall(t), id = String(t.zone?.tzid || (t as any).timezone || '')
    if (id === 'UTC' || id === 'Z') return w
    if (t.isDate || !id || id === 'floating') return fromWall(w, tz)
    const z = WIN[id] || id.replace(/^\/[^/]+\/(?:[^/]+\/)?(?=[A-Z]\w+\/)/, '')
    if (isZone(z)) return fromWall(w, z)
    return t.zone?.component ? t.toUnixTime() * 1000 : fromWall(w, tz)
  }
  const rows: Rec[] = []
  let name = '', turns = 0, cut = false
  for (const root of roots) {
    const cal = new ICAL.Component(root), title = unmark(String(cal.getFirstPropertyValue('x-wr-calname') || '')) || given
    name ||= title
    const groups = new Map<string, { main: ICAL.Component | null; more: ICAL.Component[] }>()
    for (const e of cal.getAllSubcomponents('vevent')) {
      const uid = String(e.getFirstPropertyValue('uid') || Math.random()), g = groups.get(uid) || { main: null, more: [] }
      if (e.hasProperty('recurrence-id')) g.more.push(e)
      else if (!g.main || +(e.getFirstPropertyValue('sequence') || 0) >= +(g.main.getFirstPropertyValue('sequence') || 0)) g.main = e
      groups.set(uid, g)
    }
    const put = (e: ICAL.Component, s: ICAL.Time, end: ICAL.Time | null, key: string, repeat: boolean) => {
      const one = (k: string) => e.getFirstPropertyValue(k), txt = (k: string) => String(one(k) ?? '')
      if (/cancelled/i.test(txt('status'))) return
      const s0 = real(s), e0 = end ? real(end) : s0
      if (Math.max(e0, s0) < from || s0 > to) return
      if (rows.length >= MAX_ROWS) { cut = true; return }
      const day = s.isDate, a0 = day ? wallDay(wall(s)) : wallTime(toWall(s0, tz)), b0 = !end ? a0 : day ? wallDay(Math.max(wall(s), wall(end) - DAY)) : wallTime(toWall(e0, tz))
      const hide = /private|confidential/i.test(txt('class'))
      const man = (p: ICAL.Property) => { const m = String(p.getFirstValue() || '').replace(/^mailto:/i, ''), cn = String(p.getParameter('cn') || '').replace(/^"|"$/g, ''); return human(cn && cn !== m ? cn : '', m.includes('@') ? m : null) }
      const org = e.getFirstProperty('organizer'), about = plain(txt('description')), where = plain(txt('location'), 500)
      const call = String(one('x-google-conference') || CALL.exec(where + '\n' + about + '\n' + txt('url'))?.[0] || '')
      const made = one('created') as ICAL.Time | null, set = one('last-modified') as ICAL.Time | null
      rows.push({
        key: key.slice(0, 400), at: Math.max(e0, s0), ...(made?.toUnixTime ? { ct: made.toUnixTime() * 1000 } : {}), ...(set?.toUnixTime ? { et: set.toUnixTime() * 1000 } : {}),
        v: {
          title: hide ? (a.ar ? 'مشغول' : 'Busy') : plain(txt('summary'), 1000), when: { s: a0, ...(b0 > a0 ? { e: b0 } : {}) }, repeat, cal: title || null,
          ...(hide ? {} : {
            where: CALL.test(where) && where === call ? null : where, call, about, by: org ? man(org) : null, link: /^https?:/.test(txt('url')) ? txt('url') : null, state: /tentative/i.test(txt('status')) ? (a.ar ? 'مبدئي' : 'Tentative') : a.ar ? 'مؤكد' : 'Confirmed',
            who: e.getAllProperties('attendee').filter((p) => !/resource|room/i.test(String(p.getParameter('cutype') || ''))).map(man).filter(Boolean).slice(0, 60),
          }),
        },
      })
    }
    for (const [uid, g] of groups) {
      if (a.stopped?.()) throw new FeedErr('stopped')
      try {
        if (!g.main) { for (const e of g.more) { const v = new ICAL.Event(e, { exceptions: [] }); put(e, v.startDate, v.endDate, `${uid}/${v.recurrenceId}`, true) } continue }
        const ev = new ICAL.Event(g.main, { exceptions: g.more })
        if (!ev.startDate) continue
        if (!ev.isRecurring()) { put(g.main, ev.startDate, ev.endDate, uid, false); continue }
        const it = ev.iterator(), long = Math.max(0, real(ev.endDate) - real(ev.startDate)), odd = ev.exceptions as unknown as Record<string, ICAL.Event>, moved = Object.keys(odd).length > 0
        for (let n = 0; n < 20000; n++) {
          const o = it.next()
          if (!o) break
          if (++turns % 3000 === 0) await pause()
          if (turns > 400000) { cut = true; break }
          const t = real(o)
          if (t > to) break
          if (t + long < from && !(moved && (String(o) in odd || String(o.convertToZone(ICAL.Timezone.utcTimezone)) in odd))) continue
          const d = ev.getOccurrenceDetails(o)
          put(d.item.component, d.startDate, d.endDate, `${uid}/${o}`, true)
        }
        // A time moved into the window from beyond its end.
        for (const e of g.more) { const v = new ICAL.Event(e, { exceptions: [] }), k = `${uid}/${v.recurrenceId}`; if (real(v.recurrenceId) > to) put(e, v.startDate, v.endDate, k, true) }
      } catch (e) { if (e instanceof FeedErr) throw e /* one event written wrongly does not spoil the rest */ }
      if (++turns % 200 === 0) await pause()
    }
  }
  return { name, rows: rows.sort((x, y) => String((x.v.when as any).s).localeCompare(String((y.v.when as any).s))), from, cut }
}

const days = (v: any, d: number, max: number) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(0, Math.min(max, Math.round(+v))) : d)
export const calendar: Source = {
  clean: (c, k) => {
    const urls = [...new Set((Array.isArray(k.urls) ? k.urls : []).map((u) => String(u || '').trim()).filter(Boolean).map((u) => calUrl(u.slice(0, 3000))))].slice(0, 10)
    if (!urls.length) throw new FeedErr('feed_url')
    return { conf: { back: days(c.back, 30, 3650), ahead: Math.max(1, days(c.ahead, 180, 1095)) }, key: { urls } }
  },
  read: async (a): Promise<Haul> => {
    const all = await Promise.all((a.key.urls || []).map(async (u) => {
      const r = await ask(u, { headers: { accept: 'text/calendar, */*;q=.5' }, max: 15e6 }).catch((e: any) => { throw ['feed_none', 'feed_auth'].includes(e.code) ? new FeedErr('cal_private') : e })
      const t = decodeText(r.body).replace(/^\ufeff/, '').trimStart()
      if (!/^BEGIN:VCALENDAR/i.test(t)) throw new FeedErr('cal_format')
      return t
    }))
    const out: Rec[] = [], names: string[] = [], seen = new Set<string>()
    let from = 0, cut = false
    for (const t of all) {
      const r = await readIcs(t, a)
      from = r.from; cut ||= r.cut; if (r.name) names.push(r.name)
      // The same meeting in two people's calendars is one meeting.
      for (const x of r.rows) if (!seen.has(x.key)) { seen.add(x.key); out.push(x) }
    }
    const several = new Set(out.map((r) => r.v.cal)).size > 1
    return { title: all.length === 1 ? names[0] || '' : a.ar ? 'المواعيد' : 'Calendar', fields: F(a.ar).filter((f) => f.key !== 'cal' || all.length > 1 || several), rows: out.slice(0, MAX_ROWS), all: true, ordered: true, from, cut: cut || out.length > MAX_ROWS }
  },
}
