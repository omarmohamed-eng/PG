// Addresses of other sites as something that can be shown inside a page.
import { embedKind, extKind } from '../../../shared/html2blocks.ts'

export const isUrl = (s: string) => /^(https?:\/\/|www\.)[^\s]+$/i.test(s.trim())
export const fullUrl = (s: string) => (/^https?:/i.test(s.trim()) ? s.trim() : 'https://' + s.trim())
export const NAMES: Record<string, string> = { youtube: 'YouTube', vimeo: 'Vimeo', loom: 'Loom', figma: 'Figma', gdrive: 'Google Drive', gmaps: 'Google Maps', spotify: 'Spotify', soundcloud: 'SoundCloud', miro: 'Miro', codepen: 'CodePen', typeform: 'Typeform', airtable: 'Airtable', canva: 'Canva', x: 'X', instagram: 'Instagram', tiktok: 'TikTok', looker: 'Looker Studio' }
export interface Em { src: string; kind: string; r?: number; h?: number }
export function embedOf(url: string): Em {
  const kind = embedKind(url)
  const u = (() => { try { return new URL(url) } catch { return null } })()
  if (!u) return { src: url, kind }
  const id = (re: RegExp) => re.exec(url)?.[1]
  switch (kind) {
    case 'youtube': { const v = u.searchParams.get('v') || id(/(?:youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{6,})/); const l = u.searchParams.get('list'); const t = /(\d+)/.exec(u.searchParams.get('t') || u.searchParams.get('start') || '')?.[1]; if (v || l) return { kind, r: /shorts\//.test(url) ? 9 / 16 : 16 / 9, src: v ? `https://www.youtube-nocookie.com/embed/${v}${t ? '?start=' + t : ''}` : `https://www.youtube-nocookie.com/embed/videoseries?list=${l}` }; break }
    case 'vimeo': { const v = id(/vimeo\.com\/(?:video\/)?(\d+)/); if (v) return { kind, r: 16 / 9, src: `https://player.vimeo.com/video/${v}` }; break }
    case 'loom': { const v = id(/loom\.com\/(?:share|embed)\/(\w+)/); if (v) return { kind, r: 16 / 9, src: `https://www.loom.com/embed/${v}` }; break }
    case 'figma': return { kind, r: 16 / 10, src: /\/embed/.test(url) ? url : `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}` }
    case 'gdrive': { const f = id(/drive\.google\.com\/file\/d\/([\w-]+)/); if (f) return { kind, r: 4 / 3, src: `https://drive.google.com/file/d/${f}/preview` }; const d = /docs\.google\.com\/(document|spreadsheets|presentation|forms)\/d\/(e\/)?([\w-]+)/.exec(url); if (d) return { kind, r: d[1] === 'presentation' ? 16 / 9.6 : undefined, h: d[1] === 'presentation' ? undefined : 560, src: d[1] === 'forms' ? `https://docs.google.com/forms/d/${d[2] || ''}${d[3]}/viewform?embedded=true` : d[2] ? url : d[1] === 'presentation' ? `https://docs.google.com/presentation/d/${d[3]}/embed` : `https://docs.google.com/${d[1]}/d/${d[3]}/preview` }; break }
    case 'gmaps': { const q = u.searchParams.get('q') || decodeURIComponent(id(/\/place\/([^/@]+)/) || '') || id(/@(-?[\d.]+,-?[\d.]+)/); if (/\/embed/.test(url)) return { kind, h: 380, src: url }; if (q) return { kind, h: 380, src: `https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed` }; break }
    case 'spotify': return { kind, h: /\/(track|episode)\//.test(url) ? 152 : 352, src: url.replace(/open\.spotify\.com\/(?:intl-\w+\/)?(?!embed)/, 'open.spotify.com/embed/') }
    case 'soundcloud': return { kind, h: 166, src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}` }
    case 'miro': { const b = id(/miro\.com\/app\/board\/([^/?]+)/); if (b) return { kind, r: 16 / 10, src: `https://miro.com/app/live-embed/${b}/` }; break }
    case 'codepen': return { kind, h: 420, src: url.replace(/\/pen\//, '/embed/') }
    case 'typeform': return { kind, h: 520, src: url }
    case 'airtable': return { kind, h: 520, src: /\/embed\//.test(url) ? url : url.replace(/airtable\.com\//, 'airtable.com/embed/') }
    case 'canva': return { kind, r: 16 / 9, src: url.replace(/\/(view|watch|edit).*$/, '/view?embed') }
    case 'looker': return { kind, r: 4 / 3, src: url.replace(/\/reporting\//, '/embed/reporting/') }
    case 'tiktok': { const v = id(/\/video\/(\d+)/); if (v) return { kind, h: 740, src: `https://www.tiktok.com/embed/v2/${v}` }; break }
    case 'instagram': return { kind, h: 640, src: url.split('?')[0].replace(/\/$/, '') + '/embed' }
    case 'x': { const v = id(/status\/(\d+)/); if (v) return { kind, h: 520, src: `https://platform.twitter.com/embed/Tweet.html?id=${v}` }; break }
  }
  return { src: url, kind }
}
/** A direct link to a picture, video, sound or PDF. */
export const mediaOf = (url: string) => { const k = extKind(url); return k === 'file' ? null : k }
