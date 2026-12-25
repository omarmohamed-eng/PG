// Uploaded files: kept on disk by id, handed out only to people who can see where they are used.
import type { Request, Response } from 'express'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { all, FILES, get, newId, run } from './db.ts'
import { can, Deny, levelFor, roleIn, WEB } from './access.ts'
import { chain, pages, type PRec } from './store.ts'
import { fileLinkOk } from './api/shape.ts'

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

/** The mark a visitor's browser keeps after giving a published page's password. It stops working when the password changes. */
export const passMark = (p: PRec) => createHash('sha256').update(`site:${p.id}:${p.pub?.pass}`).digest('hex').slice(0, 40)
export const unlocked = (cookie: string | undefined, p: PRec) => !p.pub?.pass || !!cookie?.includes(`dsite_${p.id}=${passMark(p)}`)
/** On a published page this visitor can read, or on a page anyone with the link can open. */
export function isPublic(id: string, cookie?: string): boolean {
  if (can(levelFor(null, id, { link: true }), 'view')) return true
  return chain(id).some((p) => p.pub?.on && can(levelFor(WEB + p.id, id), 'view') && unlocked(cookie, p))
}
/** The pages a file is used on, looked up again after ten minutes. */
const usedOn = new Map<string, { at: number; ids: string[] }>()
function publicFile(f: any, cookie?: string): boolean {
  if (f.open || (f.page && pages.has(f.page) && isPublic(f.page, cookie))) return true
  let u = usedOn.get(f.id)
  if (!u || Date.now() - u.at > 600000 || !u.ids.some((id) => isPublic(id, cookie))) {
    if (u && Date.now() - u.at < 3000) return false
    const like = `%/f/${f.id}/%`
    u = { at: Date.now(), ids: [...all('SELECT id FROM docs WHERE json LIKE ? LIMIT 50', like), ...all('SELECT id FROM pages WHERE cover LIKE ? OR icon LIKE ? OR props LIKE ? OR img LIKE ? LIMIT 50', like, like, like, like)].map((d) => d.id) }
    usedOn.set(f.id, u)
    if (usedOn.size > 5000) usedOn.delete(usedOn.keys().next().value!)
  }
  return u.ids.some((id) => pages.has(id) && isPublic(id, cookie))
}
function mayFile(f: any, uid: string | null, cookie?: string): boolean {
  const role = f && uid ? roleIn(uid, f.ws) : null
  return !!f && ((!!role && role !== 'guest') || (!!uid && f.by === uid) || (!!uid && !!f.page && can(levelFor(uid, f.page, { link: true }), 'view')) || !!role || publicFile(f, cookie))
}
/** A file as this person may open it, for putting into something they take with them. */
export function fileFor(url: string, uid: string | null): { id: string; name: string; mime: string; size: number; path: string } | null {
  const id = /^\/f\/([0-9a-z]+)/.exec(url || '')?.[1]
  const f = id ? get('SELECT * FROM files WHERE id=?', id) : null
  return f && mayFile(f, uid) && fs.existsSync(fileAt(f.id)) ? { id: f.id, name: f.name, mime: f.mime, size: f.size, path: fileAt(f.id) } : null
}
/** The same file again under a new id, for a copy that lives somewhere else. Files never change, so both can share the space on disk. */
export function cloneFile(id: string, o: { ws: string; page: string | null; uid: string | null; as: string | null }): string | null {
  const f = fileFor(`/f/${id}/`, o.as)
  if (!f) return null
  const n = newId(), to = fileAt(n)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  try { fs.linkSync(f.path, to) } catch { fs.copyFileSync(f.path, to) }
  record(n, o.ws, o.page, f.name, f.size, o.uid, get('SELECT sha FROM files WHERE id=?', id)?.sha || '')
  return n
}
export function sendFile(req: Request, res: Response, uid: string | null) {
  const f = get('SELECT * FROM files WHERE id=?', String(req.params.id))
  if (!f || !(mayFile(f, uid, req.headers.cookie) || fileLinkOk(f.id, req.query.k)) || !fs.existsSync(fileAt(f.id))) throw new Deny('not_found', 404)
  deliver(req, res, f)
}
/** A picture that belongs to this workspace, from its address. */
export function pictureOf(url: string | undefined, ws: string) {
  const id = /^\/f\/([0-9a-z]+)\//.exec(url || '')?.[1], f = id ? get('SELECT * FROM files WHERE id=? AND ws=?', id, ws) : null
  return f && /^image\//.test(f.mime) && fs.existsSync(fileAt(f.id)) ? f : null
}
/** Sends a file somebody was allowed to have. */
export function deliver(req: Request, res: Response, f: any) {
  const show = /^(image|video|audio)\//.test(f.mime) || f.mime === 'application/pdf' || f.mime === 'text/plain'
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // A picture file can carry scripts; shown on its own it gets no rights at all.
  res.setHeader('Content-Security-Policy', f.mime === 'application/pdf' ? "default-src 'self'; object-src 'self'; plugin-types application/pdf" : "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox")
  res.setHeader('Content-Type', f.mime.startsWith('text/') ? f.mime + '; charset=utf-8' : f.mime)
  res.setHeader('Content-Disposition', `${show && !('dl' in req.query) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
  res.sendFile(fileAt(f.id), { cacheControl: false, headers: {}, dotfiles: 'allow' })
}
