// Uploaded files: kept on disk by id, handed out only to people who can see where they are used.
import type { Request, Response } from 'express'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { all, FILES, get, newId, run } from './db.ts'
import { can, Deny, levelFor, roleIn } from './access.ts'
import { chain, pages } from './store.ts'

const MAX = +(process.env.MAX_FILE_MB || 512) * 1024 * 1024
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', heic: 'image/heic',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', aac: 'audio/aac', pdf: 'application/pdf',
  txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', json: 'application/json', html: 'text/html', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
export const mimeOf = (name: string) => MIME[name.toLowerCase().split('.').pop() || ''] || 'application/octet-stream'
const fileAt = (id: string) => path.join(FILES, id.slice(0, 2), id)
export const cleanName = (n: string) => String(n || 'file').replace(/[\\/\u0000-\u001f]/g, '_').slice(-200) || 'file'
export const fileUrl = (id: string, name: string) => `/f/${id}/${encodeURIComponent(name)}`

export async function takeUpload(req: Request, uid: string | null, ws: string, page: string | null, max = MAX) {
  const name = cleanName(String(req.query.name || 'file'))
  const id = newId()
  const to = fileAt(id)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  const h = createHash('sha256')
  let size = 0
  try {
    await pipeline(req, new Transform({ transform(b, _e, cb) { size += b.length; if (size > max) cb(new Deny('file_too_big', 413)); else { h.update(b); cb(null, b) } } }), fs.createWriteStream(to))
  } catch (e) { fs.rmSync(to, { force: true }); throw e }
  return record(id, ws, page, name, size, uid, h.digest('hex'))
}
export function saveFile(ws: string, page: string | null, name: string, data: Uint8Array, uid: string | null) {
  const id = newId()
  const to = fileAt(id)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(to, data)
  return record(id, ws, page, cleanName(name), data.length, uid, createHash('sha256').update(data).digest('hex'))
}
function record(id: string, ws: string, page: string | null, name: string, size: number, uid: string | null, sha: string) {
  const mime = mimeOf(name)
  run('INSERT INTO files(id,ws,page,name,mime,size,by,ct,sha) VALUES(?,?,?,?,?,?,?,?,?)', id, ws, page, name, mime, size, uid, Date.now(), sha)
  return { id, url: fileUrl(id, name), name, size, mime }
}
export const readFile = (url: string): { data: Buffer; name: string; mime: string } | null => {
  const id = /^\/f\/([0-9a-z]+)/.exec(url)?.[1]
  const f = id ? get('SELECT * FROM files WHERE id=?', id) : null
  if (!f || !fs.existsSync(fileAt(f.id))) return null
  return { data: fs.readFileSync(fileAt(f.id)), name: f.name, mime: f.mime }
}
export const filePath = (id: string) => fileAt(id)

/** On a published page, or a page anyone with the link can open. */
export function isPublic(id: string): boolean {
  if (can(levelFor(null, id, { link: true }), 'view')) return true
  return chain(id).some((p) => p.pub?.on && !p.trashed && !(p.pub.until && p.pub.until < Date.now()))
}
const openCache = new Map<string, number>()
function publicFile(f: any): boolean {
  if (f.open || (f.page && pages.has(f.page) && isPublic(f.page))) return true
  const at = openCache.get(f.id)
  if (at && Date.now() - at < 600000) return true
  const like = `%/f/${f.id}/%`
  const used = [...all('SELECT id FROM docs WHERE json LIKE ? LIMIT 50', like), ...all('SELECT id FROM pages WHERE cover LIKE ? OR icon LIKE ? OR props LIKE ? OR img LIKE ? LIMIT 50', like, like, like, like)]
  if (used.some((d) => pages.has(d.id) && isPublic(d.id))) { openCache.set(f.id, Date.now()); return true }
  return false
}
function mayFile(f: any, uid: string | null): boolean {
  const role = f && uid ? roleIn(uid, f.ws) : null
  return !!f && ((!!role && role !== 'guest') || (!!uid && f.by === uid) || (!!uid && !!f.page && can(levelFor(uid, f.page, { link: true }), 'view')) || !!role || publicFile(f))
}
/** A file as this person may open it, for putting into something they take with them. */
export function fileFor(url: string, uid: string | null): { id: string; name: string; mime: string; size: number; path: string } | null {
  const id = /^\/f\/([0-9a-z]+)/.exec(url || '')?.[1]
  const f = id ? get('SELECT * FROM files WHERE id=?', id) : null
  return f && mayFile(f, uid) && fs.existsSync(fileAt(f.id)) ? { id: f.id, name: f.name, mime: f.mime, size: f.size, path: fileAt(f.id) } : null
}
export function sendFile(req: Request, res: Response, uid: string | null) {
  const f = get('SELECT * FROM files WHERE id=?', String(req.params.id))
  if (!mayFile(f, uid) || !fs.existsSync(fileAt(f.id))) throw new Deny('not_found', 404)
  const show = /^(image|video|audio)\//.test(f.mime) || f.mime === 'application/pdf' || f.mime === 'text/plain'
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // A picture file can carry scripts; shown on its own it gets no rights at all.
  res.setHeader('Content-Security-Policy', f.mime === 'application/pdf' ? "default-src 'self'; object-src 'self'; plugin-types application/pdf" : "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox")
  res.setHeader('Content-Type', f.mime.startsWith('text/') ? f.mime + '; charset=utf-8' : f.mime)
  res.setHeader('Content-Disposition', `${show && !('dl' in req.query) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
  res.sendFile(fileAt(f.id), { cacheControl: false, headers: {}, dotfiles: 'allow' })
}
