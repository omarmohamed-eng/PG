// Calls to the server.
import { errText, L } from './i18n.ts'
import { SITE } from './sitecfg.ts'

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
export const call = <T = any>(method: string, args: any = {}): Promise<T> => post(SITE && !method.startsWith('form.') ? `/api/w/${encodeURIComponent(SITE.slug)}/${method}` : '/api/m/' + method, args).catch((e) => { if (SITE && e?.code === 'site_locked') location.reload(); throw e })

export interface Up { id: string; url: string; name: string; size: number; mime: string }
/** Sends a file's bytes as they are, saying how much has gone. */
export function send(url: string, f: Blob, o: { on?: (sent: number) => void; hold?: (x: XMLHttpRequest) => void } = {}): Promise<any> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open('POST', url)
    x.setRequestHeader('content-type', 'application/octet-stream')
    x.upload.onprogress = (e) => o.on?.(e.loaded)
    x.onload = () => { let j: any = null; try { j = JSON.parse(x.responseText) } catch { /* an error page from in front of the app */ } if (x.status < 300 && j) ok(j); else no(new ApiError(j?.error || (x.status === 413 ? 'file_too_big' : 'server'), x.status)) }
    x.onerror = () => no(new ApiError('offline', 0))
    x.onabort = () => no(new ApiError('stopped', 0))
    o.hold?.(x)
    x.send(f)
  })
}
export const upload = (f: File | Blob, o: { page?: string | null; ws: string; name?: string; on?: (p: number) => void }): Promise<Up> =>
  send(`/api/upload?ws=${o.ws}&name=${encodeURIComponent(o.name || (f as File).name || 'file')}${o.page ? '&page=' + o.page : ''}`, f, { on: (n) => o.on?.(n / (f.size || 1)) })
export function pickFiles(accept = '', multiple = false, folder = false): Promise<File[]> {
  return new Promise((ok) => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept; i.multiple = multiple; i.webkitdirectory = folder
    // It stays in the page while the person chooses; a loose one can be thrown away by the browser first.
    i.style.display = 'none'
    document.body.append(i)
    const end = (l: File[]) => { i.remove(); ok(l) }
    i.onchange = () => end([...(i.files || [])])
    i.oncancel = () => end([])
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
/** Copies what is still being made or fetched. The copy is asked for at once, because some browsers refuse one that comes later than the press. */
export async function copySoon(p: Promise<{ md: string; html: string }>): Promise<boolean> {
  if ('ClipboardItem' in window && navigator.clipboard) try {
    const as = (k: 'md' | 'html', type: string) => p.then((x) => new Blob([x[k]], { type }))
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': as('md', 'text/plain'), 'text/html': as('html', 'text/html') })])
    return true
  } catch { /* the plain way, below */ }
  const x = await p
  return copyText(x.md, x.html)
}
export const copied = () => L('اتنسخ', 'Copied')
