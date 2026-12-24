// Calls to the server.
import { errText, L } from './i18n.ts'

export class ApiError extends Error { code: string; status: number; constructor(code: string, status: number) { super(errText(code)); this.code = code; this.status = status } }
async function read(r: Response) {
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(j?.error || 'server', r.status)
  return j
}
export async function post(url: string, body: any = {}): Promise<any> {
  let r: Response
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }) } catch { throw new ApiError('offline', 0) }
  return read(r)
}
export const getJson = async (url: string) => { try { return await read(await fetch(url, { credentials: 'same-origin' })) } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError('offline', 0) } }
export const call = <T = any>(method: string, args: any = {}): Promise<T> => post('/api/m/' + method, args)

export interface Up { id: string; url: string; name: string; size: number; mime: string }
export function upload(f: File | Blob, o: { page?: string | null; ws: string; name?: string; on?: (p: number) => void }): Promise<Up> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    const name = o.name || (f as File).name || 'file'
    x.open('POST', `/api/upload?ws=${o.ws}&name=${encodeURIComponent(name)}${o.page ? '&page=' + o.page : ''}`)
    x.setRequestHeader('content-type', 'application/octet-stream')
    x.upload.onprogress = (e) => { if (e.lengthComputable) o.on?.(e.loaded / e.total) }
    x.onload = () => { try { const j = JSON.parse(x.responseText); if (x.status < 300) ok(j); else no(new ApiError(j.error || 'server', x.status)) } catch { no(new ApiError(x.status === 413 ? 'file_too_big' : 'server', x.status)) } }
    x.onerror = () => no(new ApiError('offline', 0))
    x.send(f)
  })
}
export function pickFiles(accept = '', multiple = false): Promise<File[]> {
  return new Promise((ok) => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept; i.multiple = multiple
    i.onchange = () => ok([...(i.files || [])])
    i.oncancel = () => ok([])
    i.click()
  })
}
export async function copyText(t: string, html?: string): Promise<boolean> {
  try {
    if (html && 'ClipboardItem' in window) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
    else await navigator.clipboard.writeText(t)
    return true
  } catch {
    const a = document.createElement('textarea')
    a.value = t; a.style.cssText = 'position:fixed;opacity:0'
    document.body.append(a); a.select()
    const ok = document.execCommand('copy')
    a.remove()
    return ok
  }
}
export const copied = () => L('اتنسخ', 'Copied')
