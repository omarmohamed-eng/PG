// Small checks on what people write to the assistant.
import { Deny } from '../access.ts'
export function chatText(v: any, max = 100_000): string {
  if (v == null) return ''
  if (typeof v !== 'string') throw new Deny('need_text', 400)
  if (v.length > max) throw new Deny('too_long', 400)
  return v.replace(/\r\n?/g, '\n').trim()
}
