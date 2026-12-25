// Files a person gives the assistant. Pictures are made a sensible size, documents are turned into text.
import fs from 'node:fs'
import sharp from 'sharp'
import mammoth from 'mammoth'
import { Deny } from '../access.ts'
import { fileFor, readFile, saveFile } from '../files.ts'
import { treeOf } from '../import/html.ts'
import { readXlsx } from '../import/xlsx.ts'
import { htmlToDoc } from '../../shared/html2blocks.ts'
import { toMd } from '../../shared/render.ts'
import type { AiPart } from '../../shared/ai.ts'
import type { BlockIn } from './client.ts'

/** In the database a picture or PDF is only named. Its bytes are put in when a question is sent. */
export type Kept = BlockIn | { type: 'image' | 'document'; source: { type: 'ours'; file: string; mime: string }; title?: string }

const PIC = 2000, PIC_MB = 3.5e6, PDF_MB = 20e6, TEXT = 400_000
const TEXTS = /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|html?|log|ics|vcf|srt|vtt|sql|js|ts|tsx|jsx|py|java|kt|go|rb|php|c|h|cpp|cs|css|scss|sh|toml|ini)$/i
const tidy = (s: string) => (s.length > TEXT ? s.slice(0, TEXT) + `\n\n[The rest of the file is left out: it has ${s.length} characters.]` : s)

export async function takeFile(url: string, uid: string, ws: string): Promise<{ part: Extract<AiPart, { k: 'file' }>; block: Kept }> {
  const f = fileFor(url, uid)
  if (!f) throw new Deny('not_found', 404)
  const part = { k: 'file' as const, url, name: f.name, mime: f.mime, size: f.size }
  const text = (s: string): Kept => ({ type: 'document', title: f.name.slice(0, 200), source: { type: 'text', media_type: 'text/plain', data: tidy(s) || '(empty file)' } })
  const low = f.name.toLowerCase()
  if (f.mime.startsWith('image/') && !low.endsWith('.svg')) {
    const m = await sharp(f.path).metadata().catch(() => { throw new Deny('ai_file', 400) })
    if (['jpeg', 'png', 'webp', 'gif'].includes(m.format || '') && f.size <= PIC_MB && Math.max(m.width || 0, m.height || 0) <= PIC) return { part, block: { type: 'image', source: { type: 'ours', file: f.id, mime: 'image/' + m.format } } }
    const out = await sharp(f.path).rotate().resize({ width: PIC, height: PIC, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 84 }).toBuffer()
    const made = saveFile(ws, null, f.name.replace(/\.\w+$/, '') + '.jpg', out, uid)
    return { part, block: { type: 'image', source: { type: 'ours', file: made.id, mime: 'image/jpeg' } } }
  }
  if (low.endsWith('.pdf')) {
    if (f.size > PDF_MB) throw new Deny('ai_file_big', 413)
    return { part, block: { type: 'document', title: f.name.slice(0, 200), source: { type: 'ours', file: f.id, mime: 'application/pdf' } } }
  }
  try {
    if (low.endsWith('.docx')) { const { value } = await mammoth.convertToHtml({ path: f.path }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) }); return { part, block: text(toMd(htmlToDoc(treeOf(value).kids).content || [])) } }
    if (/\.xls[xm]$/.test(low)) return { part, block: text(readXlsx(f.path).map((s) => `# ${s.name}\n${[s.head, ...s.rows].map((r) => r.map((x) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(',')).join('\n')}`).join('\n\n')) }
  } catch { throw new Deny('ai_file', 400) }
  if (TEXTS.test(low) || f.mime.startsWith('text/')) {
    if (f.size > 30e6) throw new Deny('ai_file_big', 413)
    const s = fs.readFileSync(f.path, 'utf8')
    if (s.includes('\0')) throw new Deny('ai_file', 400)
    return { part, block: text(s) }
  }
  throw new Deny('ai_file', 400)
}
/** The block as Claude gets it. A file that is gone is said to be gone, so the conversation can go on. */
export function whole(b: Kept): BlockIn {
  const s = (b as any).source
  if (s?.type !== 'ours') return b as BlockIn
  const f = readFile(`/f/${s.file}/`)
  if (!f) return { type: 'text', text: '[A file that was here has been removed.]' }
  return { ...(b as any), source: { type: 'base64', media_type: s.mime, data: f.data.toString('base64') } }
}
