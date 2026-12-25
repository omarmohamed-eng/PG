// Keys to other programs are kept sealed, so a copy of the data file alone gives none of them away.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA } from './db.ts'

let key: Buffer | null = null
function own(): Buffer {
  if (key) return key
  if (process.env.SEAL_KEY) return (key = createHash('sha256').update(process.env.SEAL_KEY).digest())
  const f = path.join(DATA, 'seal.key')
  if (!fs.existsSync(f)) fs.writeFileSync(f, randomBytes(32), { mode: 0o600 })
  return (key = createHash('sha256').update(fs.readFileSync(f)).digest())
}
export function seal(v: unknown): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', own(), iv)
  const body = Buffer.concat([c.update(JSON.stringify(v), 'utf8'), c.final()])
  return 's1.' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}
/** Gives nothing when the seal was made with another key, so the person is asked for theirs again. */
export function unseal<T>(s: string | null | undefined): T | null {
  if (!s?.startsWith('s1.')) return null
  try {
    const b = Buffer.from(s.slice(3), 'base64url'), d = createDecipheriv('aes-256-gcm', own(), b.subarray(0, 12))
    d.setAuthTag(b.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')) as T
  } catch { return null }
}
/** A long word that only this server can work out from "s". */
export const sign = (s: string) => createHmac('sha256', own()).update(s).digest('base64url')
