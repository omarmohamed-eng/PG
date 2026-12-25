// Zip files. Reading goes entry by entry from the disk, so a workspace export of several gigabytes never has to
// fit in memory. Writing streams out in the same way.
import fs from 'node:fs'
import path from 'node:path'
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'
import type { Writable } from 'node:stream'
import { DATA, newId } from './db.ts'

export const TMP = path.join(DATA, 'tmp')
fs.mkdirSync(TMP, { recursive: true })
/** What earlier runs left behind. */
for (const f of fs.readdirSync(TMP)) { const p = path.join(TMP, f); try { if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true }) } catch { /* already gone */ } }

export interface Entry { name: string; size: number; packed: number; method: number; at: number; time: number; file: ZipIn }
const MAX_ENTRY = 1.5e9

export class ZipIn {
  fd: number
  list: Entry[] = []
  temps: string[] = []
  inner: ZipIn[] = []
  constructor(file: string) {
    this.fd = fs.openSync(file, 'r')
    try { this.index(fs.fstatSync(this.fd).size) } catch (e) { fs.closeSync(this.fd); throw e }
  }
  private bytes(at: number, n: number): Buffer { const b = Buffer.alloc(n); let got = 0; while (got < n) { const k = fs.readSync(this.fd, b, got, n - got, at + got); if (!k) throw new Error('bad_zip'); got += k } return b }
  private index(size: number) {
    if (size < 22) throw new Error('bad_zip')
    const tail = this.bytes(Math.max(0, size - 66000), Math.min(size, 66000))
    let i = tail.length - 22
    while (i >= 0 && tail.readUInt32LE(i) !== 0x06054b50) i--
    if (i < 0) throw new Error('bad_zip')
    let n = tail.readUInt16LE(i + 10), len = tail.readUInt32LE(i + 12), at = tail.readUInt32LE(i + 16)
    // Exports over 4 GB, or with more than 65,535 files, keep the real numbers in a second record.
    if ((n === 0xffff || len === 0xffffffff || at === 0xffffffff) && i >= 20 && tail.readUInt32LE(i - 20) === 0x07064b50) {
      const e = this.bytes(Number(tail.readBigUInt64LE(i - 12)), 56)
      if (e.readUInt32LE(0) !== 0x06064b50) throw new Error('bad_zip')
      n = Number(e.readBigUInt64LE(32)); len = Number(e.readBigUInt64LE(40)); at = Number(e.readBigUInt64LE(48))
    }
    if (len > 5e8) throw new Error('bad_zip')
    const b = this.bytes(at, len)
    for (let o = 0, k = 0; k < n && o + 46 <= b.length; k++) {
      if (b.readUInt32LE(o) !== 0x02014b50) throw new Error('bad_zip')
      const flags = b.readUInt16LE(o + 8), nl = b.readUInt16LE(o + 28), xl = b.readUInt16LE(o + 30), cl = b.readUInt16LE(o + 32)
      let packed = b.readUInt32LE(o + 20), full = b.readUInt32LE(o + 24), pos = b.readUInt32LE(o + 42)
      const raw = b.subarray(o + 46, o + 46 + nl), extra = b.subarray(o + 46 + nl, o + 46 + nl + xl)
      let name = ''
      for (let x = 0; x + 4 <= extra.length;) {
        const id = extra.readUInt16LE(x), l = extra.readUInt16LE(x + 2)
        if (id === 1) { let q = x + 4; if (full === 0xffffffff) { full = Number(extra.readBigUInt64LE(q)); q += 8 } if (packed === 0xffffffff) { packed = Number(extra.readBigUInt64LE(q)); q += 8 } if (pos === 0xffffffff) pos = Number(extra.readBigUInt64LE(q)) }
        // Some programs put the readable name here and leave a broken one in the usual place.
        if (id === 0x7075 && l > 5) name = extra.subarray(x + 9, x + 4 + l).toString('utf8')
        x += 4 + l
      }
      if (!name) name = flags & 0x800 ? raw.toString('utf8') : decodeName(raw)
      const d = b.readUInt16LE(o + 14), t = b.readUInt16LE(o + 12)
      if (flags & 1) throw new Error('zip_locked')
      if (!name.endsWith('/')) this.list.push({ name: name.replace(/\\/g, '/').replace(/^\/+/, ''), size: full, packed, method: b.readUInt16LE(o + 10), at: pos, time: Date.UTC(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2), file: this })
      o += 46 + nl + xl + cl
    }
  }
  read(e: Entry): Buffer {
    if (e.file !== this) return e.file.read(e)
    if (e.size > MAX_ENTRY || e.packed > MAX_ENTRY) throw new Error('too_big')
    const h = this.bytes(e.at, 30)
    if (h.readUInt32LE(0) !== 0x04034b50) throw new Error('bad_zip')
    const body = this.bytes(e.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), e.packed)
    if (e.method === 0) return body
    if (e.method === 8) return inflateRawSync(body, { maxOutputLength: Math.max(1024, e.size + 1024) })
    throw new Error('bad_zip')
  }
  /** Everything inside, with zips inside the zip opened too: Notion cuts big exports into parts. */
  all(depth = 0): Entry[] {
    const out: Entry[] = []
    for (const e of this.list) {
      if (/^__MACOSX\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(e.name)) continue
      if (depth < 2 && /\.zip$/i.test(e.name) && (/(^|\/)(ExportBlock|Export)-|Part-\d+\.zip$/i.test(e.name) || this.list.length < 4)) {
        const p = path.join(TMP, newId() + '.zip')
        fs.writeFileSync(p, this.read(e))
        this.temps.push(p)
        try { const z = new ZipIn(p); this.inner.push(z); out.push(...z.all(depth + 1)) } catch { out.push(e) }
      } else out.push(e)
    }
    return out
  }
  close() { for (const z of this.inner) z.close(); try { fs.closeSync(this.fd) } catch { /* closed already */ } for (const t of this.temps) fs.rmSync(t, { force: true }); this.inner = []; this.temps = [] }
}
function decodeName(b: Buffer): string { try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1256').decode(b) } }

/** Writes a zip as it is made. File contents are packed one at a time. */
export class ZipOut {
  out: Writable
  at = 0
  recs: Buffer[] = []
  names = new Set<string>()
  constructor(out: Writable) { this.out = out }
  private async put(b: Buffer) { this.at += b.length; if (!this.out.write(b)) await new Promise<void>((ok, no) => { const done = () => { this.out.off('close', fail); ok() }; const fail = () => { this.out.off('drain', done); no(new Error('closed')) }; this.out.once('drain', done); this.out.once('close', fail) }) }
  async add(name: string, data: Buffer | string, o: { time?: number; store?: boolean } = {}) {
    if (this.names.has(name)) return
    this.names.add(name)
    const b = typeof data === 'string' ? Buffer.from(data) : data
    const store = o.store || /\.(png|jpe?g|gif|webp|avif|heic|mp4|mov|webm|m4v|mp3|m4a|ogg|zip|docx|xlsx|pptx|pdf)$/i.test(name)
    const body = store ? b : deflateRawSync(b, { level: 6 })
    const nm = Buffer.from(name), d = new Date(o.time || Date.now()), crc = crc32(b) >>> 0
    const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), day = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()
    const core = Buffer.alloc(26)
    core.writeUInt16LE(45, 0); core.writeUInt16LE(0x800, 2); core.writeUInt16LE(store ? 0 : 8, 4); core.writeUInt16LE(time, 6); core.writeUInt16LE(day, 8); core.writeUInt32LE(crc, 10); core.writeUInt32LE(body.length, 14); core.writeUInt32LE(b.length, 18); core.writeUInt16LE(nm.length, 22)
    const at = this.at
    const far = at > 0xfffffffe
    const x = far ? Buffer.alloc(12) : Buffer.alloc(0)
    if (far) { x.writeUInt16LE(1, 0); x.writeUInt16LE(8, 2); x.writeBigUInt64LE(BigInt(at), 4) }
    const head = Buffer.alloc(4); head.writeUInt32LE(0x04034b50)
    await this.put(Buffer.concat([head, core, nm])); await this.put(body)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(45, 4); core.copy(c, 6, 0, 24); c.writeUInt16LE(x.length, 30); c.writeUInt32LE(far ? 0xffffffff : at, 42)
    this.recs.push(c, nm, x)
  }
  async end() {
    const at = this.at, dir = Buffer.concat(this.recs), n = this.names.size
    await this.put(dir)
    const big = n > 65534 || at > 0xfffffffe || dir.length > 0xfffffffe
    if (big) {
      const e = Buffer.alloc(76)
      e.writeUInt32LE(0x06064b50, 0); e.writeBigUInt64LE(44n, 4); e.writeUInt16LE(45, 12); e.writeUInt16LE(45, 14); e.writeBigUInt64LE(BigInt(n), 24); e.writeBigUInt64LE(BigInt(n), 32); e.writeBigUInt64LE(BigInt(dir.length), 40); e.writeBigUInt64LE(BigInt(at), 48)
      e.writeUInt32LE(0x07064b50, 56); e.writeBigUInt64LE(BigInt(at + dir.length), 64); e.writeUInt32LE(1, 72)
      await this.put(e)
    }
    const e = Buffer.alloc(22)
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Math.min(n, 0xffff), 8); e.writeUInt16LE(Math.min(n, 0xffff), 10); e.writeUInt32LE(big ? 0xffffffff : dir.length, 12); e.writeUInt32LE(big ? 0xffffffff : at, 16)
    await this.put(e)
  }
}
/** A name that is safe for a file on any computer. */
export const safeName = (s: string, max = 80) => { const t = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, ''); return ([...t].slice(0, max).join('').trim() || 'Untitled') }
