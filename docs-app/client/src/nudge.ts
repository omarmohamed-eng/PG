// A new line in the inbox, made known: a notification from the device while the app is out of sight, and a soft sound.
import { call } from './api.ts'
import { lang, rtl } from './i18n.ts'
import { noteText } from './inbox.tsx'
import { go, openPage } from './route.ts'
import { bump, S } from './store.ts'

export function nudge(n: any) {
  const p = S.me?.prefs || {}
  if (p.sound) ding()
  if (!p.desk || !('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return
  try {
    const x = new Notification(noteText(n), { body: [n.title, n.data.text].filter(Boolean).join('\n').slice(0, 240), icon: '/icon-192.png', tag: n.id, lang, dir: rtl() ? 'rtl' : 'ltr', silent: !!p.sound })
    x.onclick = () => {
      window.focus()
      x.close()
      call('notif.set', { ws: S.ws.id, ids: [n.id], read: true }).then((r) => { S.unread = r.unread; bump('inbox') }).catch(() => {})
      if (n.page) openPage(n.page, null, { block: n.data.block, thread: n.data.thread }); else go('/inbox')
    }
  } catch { /* Phones take these from installed apps only. */ }
}

let out: AudioContext | null = null
function play() {
  out ||= new AudioContext()
  if (out.state === 'suspended') out.resume().catch(() => {})
  const now = out.currentTime + 0.02
  for (const [i, hz] of [587, 880].entries()) {
    const o = out.createOscillator(), g = out.createGain(), t = now + i * 0.11
    o.frequency.value = hz
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.32)
    o.connect(g).connect(out.destination)
    o.start(t); o.stop(t + 0.34)
  }
}
/** Two soft notes. With the app open in several tabs, only one of them plays. */
export function ding() {
  if (!navigator.locks) { play(); return }
  navigator.locks.request('ding', { ifAvailable: true }, (l) => { if (!l) return; play(); return new Promise<void>((r) => setTimeout(r, 900)) })
}
