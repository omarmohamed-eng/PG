// Reads what meeting apps save: WebVTT and SRT with their times and names, or plain text.
export interface Said { at: number; s: string; who?: string }
const clock = (h: string | undefined, m: string, s: string) => (+(h || 0)) * 3600 + +m * 60 + +s
/** Joins a new piece to the one before it when the same person is still talking, so the text reads as speech and not as captions. */
export function addSaid(list: Said[], x: Said, max = 420): void {
  const l = list[list.length - 1]
  if (l && (l.who || '') === (x.who || '') && l.s.length < max && (x.at < 0 || l.at < 0 || x.at - l.at < 75)) l.s += (/\s$/.test(l.s) ? '' : ' ') + x.s
  else list.push(x.who ? x : { at: x.at, s: x.s })
}
export function readTranscript(src: string): Said[] {
  const t = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), out: Said[] = []
  if (/\d\s*-->\s*\d/.test(t)) {
    for (const part of t.split(/\n\s*\n/)) {
      const ls = part.split('\n'), i = ls.findIndex((l) => l.includes('-->'))
      if (i < 0) continue
      const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d+\s*-->/.exec(ls[i])
      let s = ls.slice(i + 1).join(' '), who = /^\s*<v(?:\.[\w.]+)?\s+([^>]+)>/.exec(s)?.[1].trim() || ''
      s = s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      const w = who ? null : /^([^:.!?؟]{2,48}):\s+(?=\S)/.exec(s)
      if (w) { who = w[1].trim(); s = s.slice(w[0].length) }
      if (s) addSaid(out, { at: m ? clock(m[1], m[2], m[3]) : -1, s, ...(who ? { who } : {}) })
    }
    return out
  }
  // Zoom's closed captions: "[Name] 10:02:11" and the words on the next line.
  if (/^\[[^\]\n]{2,60}\] \d{1,2}:\d{2}:\d{2}$/m.test(t)) {
    let first = -1, who = '', at = -1
    for (const l of t.split('\n')) {
      const m = /^\[([^\]]{2,60})\] (\d{1,2}):(\d{2}):(\d{2})$/.exec(l.trim())
      if (m) { who = m[1]; at = clock(m[2], m[3], m[4]); if (first < 0) first = at; at -= first } else if (l.trim()) addSaid(out, { at, s: l.trim(), who })
    }
    return out
  }
  return t.split(/\n+/).map((s) => s.trim()).filter(Boolean).map((s) => ({ at: -1, s }))
}
export const clockOf = (n: number) => { const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = Math.floor(n % 60), p = (x: number) => String(x).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}` }
/** The transcript as the assistant reads it. */
export const saidText = (l: Said[]) => l.map((x) => `${x.at >= 0 ? `[${clockOf(x.at)}] ` : ''}${x.who ? x.who + ': ' : ''}${x.s}`).join('\n')
