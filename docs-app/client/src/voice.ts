// Speaking instead of typing. The browser does the listening: Chrome and Edge send the sound to their own maker's service.
import { L, lang } from './i18n.ts'
import { toast } from './store.ts'

const Rec: any = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition
export const canHear = !!Rec
export const VOICES: [string, string][] = [['ar-EG', 'العربي (مصر)'], ['ar-SA', 'العربي (السعودية)'], ['en-US', 'English'], ['hi-IN', 'हिन्दी'], ['ur-PK', 'اردو'], ['fil-PH', 'Filipino']]
export interface Ear { stop: () => void; pause: () => void; on: () => void }
/**
 * Listens until it is stopped. `heard` gets each finished sentence; `now` gets the words being said, before they are certain.
 * Browsers stop by themselves after a silence, so listening is started again until somebody ends it.
 */
export function listen(o: { heard: (s: string) => void; now?: (s: string) => void; end?: (why?: string) => void; voice?: string }): Ear {
  let live = true, held = false, tries = 0, r: any = null, last = 0
  const start = () => {
    r = new Rec()
    r.lang = o.voice || (lang === 'en' ? 'en-US' : 'ar-EG')
    r.continuous = true; r.interimResults = true
    r.onresult = (e: any) => {
      tries = 0
      let now = ''
      for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) { if (t) o.heard(t); now = '' } else now += (now ? ' ' : '') + t }
      o.now?.(now)
    }
    r.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { done('mic'); return }
      if (e.error === 'audio-capture') { done('none'); return }
      if (e.error === 'network' && ++tries > 3) done('net')
    }
    r.onend = () => { o.now?.(''); if (!live || held) return; const soon = Date.now() - last < 800; last = Date.now(); setTimeout(() => { if (live && !held) try { start() } catch { done('none') } }, soon ? 900 : 60) }
    r.start()
  }
  const done = (why?: string) => {
    if (!live) return
    live = false
    try { r?.stop() } catch { /* already stopped */ }
    if (why) toast(why === 'mic' ? L('المتصفح مانع الميكروفون. اسمح له من علامة القفل جنب العنوان.', 'The browser blocks the microphone. Allow it from the lock beside the address.') : why === 'none' ? L('مش لاقيين ميكروفون.', 'No microphone was found.') : L('خدمة تحويل الكلام لكتابة مش بترد.', 'The speech service is not answering.'), { bad: true })
    o.end?.(why)
  }
  start()
  return { stop: () => done(), pause: () => { held = true; try { r?.stop() } catch { /* already stopped */ } }, on: () => { if (held) { held = false; start() } } }
}
