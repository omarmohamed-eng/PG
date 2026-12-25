// The same operations as plain web addresses, for n8n, scripts and other systems. One table drives the routes, the
// guide people read in the app, and the machine-readable description.
import type { Request, Response } from 'express'
import { limit } from '../rpc.ts'
import { takeUpload } from '../files.ts'
import { users, wss } from '../store.ts'
import { callerOf } from './keys.ts'
import { explain, runOp } from './run.ts'
import { opBy, type Schema } from './tools.ts'
import { fileOut, find, say, type Api } from './shape.ts'

export interface Route { m: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; op?: string; ar: string; en: string; /** Path pieces and their names in the operation. */ as?: Record<string, string>; fix?: any; body?: any; ok?: number; own?: (c: Api, req: Request) => any; out?: any }
const ROW = { title: 'رمضان: حملة الأسبوع الأول', properties: { Status: 'In progress', Due: '2027-02-10', Owner: 'sara@example.com' } }
export const ROUTES: Route[] = [
  { m: 'GET', path: '/v1/me', ar: 'صاحب المفتاح ومساحة العمل', en: 'Who the key belongs to, and its workspace', own: (c) => { const u = users.get(c.uid)!, w = wss.get(c.ws)!; return { person: { id: u.id, name: u.name, email: u.email }, workspace: { id: w.id, name: w.name, time_zone: c.env.tz }, can_write: c.scope === 'write' } } },
  { m: 'GET', path: '/v1/search', op: 'search', ar: 'بحث في الصفحات والجداول والصفوف', en: 'Search pages, databases and rows' },
  { m: 'GET', path: '/v1/pages', op: 'list_pages', ar: 'الصفحات اللي جوه صفحة أو فريق', en: 'Pages inside a page or team' },
  { m: 'POST', path: '/v1/pages', op: 'create_page', ok: 201, ar: 'صفحة جديدة', en: 'Create a page', body: { title: 'محضر اجتماع الأحد', in: 'التسويق', content: '## القرارات\n\n- [ ] نراجع الميزانية\n- [ ] نبعت التقرير' } },
  { m: 'GET', path: '/v1/pages/:id', op: 'fetch', ar: 'قراءة صفحة أو صف، والنص بصيغة Markdown', en: 'Read a page or row, with its text as Markdown' },
  { m: 'PATCH', path: '/v1/pages/:id', op: 'update_page', ar: 'تعديل العنوان أو النص أو الخانات', en: 'Change the title, text or values', body: { append: 'سطر جديد في آخر الصفحة', properties: { Status: 'Done' } } },
  { m: 'DELETE', path: '/v1/pages/:id', op: 'move_to_trash', ar: 'نقل للمهملات', en: 'Move to the trash' },
  { m: 'POST', path: '/v1/pages/:id/move', op: 'move_page', ar: 'نقل لصفحة أو فريق تاني', en: 'Move to another page or team', body: { to: 'التسويق' } },
  { m: 'GET', path: '/v1/pages/:id/comments', op: 'list_comments', as: { id: 'page' }, ar: 'تعليقات الصفحة', en: 'Comments of a page' },
  { m: 'POST', path: '/v1/pages/:id/comments', op: 'add_comment', as: { id: 'page' }, ok: 201, ar: 'تعليق جديد أو رد', en: 'Add a comment or an answer', body: { text: '@سارة أحمد ممكن تراجعي الأرقام؟' } },
  { m: 'POST', path: '/v1/databases', op: 'create_database', ok: 201, ar: 'جدول جديد بأعمدته', en: 'Create a database with its columns', body: { title: 'المهام', columns: [{ name: 'الحالة', type: 'status' }, { name: 'الموعد', type: 'date' }, { name: 'المسؤول', type: 'person' }] } },
  { m: 'GET', path: '/v1/databases/:id', op: 'get_database', ar: 'أعمدة الجدول وطرق عرضه', en: 'Columns and views of a database' },
  { m: 'PATCH', path: '/v1/databases/:id', op: 'update_database', ar: 'تعديل الأعمدة وطرق العرض', en: 'Change columns and views', body: { add_columns: [{ name: 'الأولوية', type: 'select', options: ['عالية', 'عادية'] }] } },
  { m: 'GET', path: '/v1/databases/:id/rows', op: 'query_database', ar: 'صفوف الجدول', en: 'Rows of a database' },
  { m: 'POST', path: '/v1/databases/:id/query', op: 'query_database', ar: 'صفوف بفلتر وترتيب، أو مجاميع بالتجميع', en: 'Rows with filters and sorting, or totals by group', body: { filter: [{ property: 'Status', op: 'equals', value: 'Done' }, { property: 'Due', op: 'this_week' }], sort: '-Due', limit: 50 } },
  { m: 'POST', path: '/v1/databases/:id/rows', op: 'add_rows', as: { id: 'database' }, ok: 201, ar: 'إضافة صف أو أكتر (لحد 100)', en: 'Add one row or more (up to 100)', body: { rows: [ROW], create_options: true } },
  { m: 'PATCH', path: '/v1/rows', op: 'update_rows', ar: 'تعديل صفوف كتير مرة واحدة (لحد 200)', en: 'Change many rows at once (up to 200)', body: { rows: [{ id: 'ROW_ID', properties: { Status: 'Done' } }] } },
  { m: 'GET', path: '/v1/people', op: 'list_people', ar: 'ناس مساحة العمل', en: 'People of the workspace' },
  { m: 'POST', path: '/v1/files', ok: 201, ar: 'رفع ملف: محتوى الملف في الطلب، والاسم في ?name=', en: 'Upload a file: its bytes as the body, its name in ?name=', own: (c, req) => upload(c, req) },
]
async function upload(c: Api, req: Request) {
  if (c.scope !== 'write') return say('read_only', 'This key can only read.', 403)
  if (!req.query.name) return say('need_name', 'Give the file a name: POST /v1/files?name=report.pdf')
  limit('up:' + c.uid, 2000, 3600000)
  const page = req.query.page ? find(c, req.query.page, 'page', 'content').id : null
  const f: any = await takeUpload(req, c.uid, c.ws, page)
  return { name: f.name, url: c.origin + f.url, size: f.size, download: fileOut(c, f.url), note: 'Use "url" in a files column, or in page text as ![](url).' }
}
/** What came in the address, made into the kinds the operation expects: ?limit=5 is a number. */
function fromQuery(q: any, s?: Schema): any {
  const out: any = {}
  for (const k in q) {
    const v = q[k], t = s?.properties?.[k]?.type
    out[k] = t === 'integer' ? (/^-?\d+$/.test(String(v)) ? +v : v) : t === 'boolean' ? (v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : v) : t === 'array' ? [v].flat().flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean) : typeof v === 'string' && /^\s*[[{]/.test(v) ? (() => { try { return JSON.parse(v) } catch { return say('bad_input', `?${k}= holds JSON that cannot be read.`) } })() : v
  }
  return out
}
export function restRoutes(app: any, originOf: (r: any) => string, body: any) {
  const open = (_q: Request, res: Response, next: () => void) => { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS'); next() }
  const fail = (res: Response, e: any) => { const x = explain(e); if (x.status === 401) res.setHeader('WWW-Authenticate', 'Bearer'); if (x.status === 429) res.setHeader('Retry-After', '60'); res.status(x.status).json({ error: x.code, message: x.text }) }
  app.options(/^\/v1\//, open, (_q: Request, res: Response) => { res.setHeader('Access-Control-Max-Age', '86400'); res.status(204).end() })
  app.get('/v1/openapi.json', open, (req: Request, res: Response) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.json(openapi(originOf(req))) })
  for (const r of ROUTES) app[r.m.toLowerCase()](r.path, open, ...(r.path === '/v1/files' ? [] : [body]), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const c = callerOf(req, originOf(req), false)
      if ('bad' in c) return say(c.bad, c.text, c.status)
      if (r.own) return void res.status(r.ok || 200).json(await r.own(c, req))
      const op = opBy(r.op!)!, a: any = { ...fromQuery(req.query, op.input), ...(req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}), ...r.fix }
      if (r.op === 'move_to_trash') a.ids = [req.params.id]; else for (const k in req.params) a[r.as?.[k] || k] = req.params[k]
      if (r.op === 'search' && a.query === undefined) a.query = ''
      const out = await runOp(op, c, a)
      res.status(r.ok || 200).json(out)
    } catch (e) { fail(res, e) }
  })
  app.use('/v1', open, (_q: Request, res: Response) => res.status(404).json({ error: 'not_found', message: 'There is no such address. See /v1/openapi.json.' }))
  app.use('/v1', (e: any, _q: Request, res: Response, _n: any) => { res.status(e.status || 400).json({ error: e.type === 'entity.too.large' ? 'too_big' : 'bad_json', message: e.type === 'entity.too.large' ? 'The request is too big.' : 'The body is not valid JSON.' }) })
}
export function openapi(origin: string): any {
  const paths: any = {}
  for (const r of ROUTES) {
    const op = r.op ? opBy(r.op)! : null, ids = [...r.path.matchAll(/:(\w+)/g)].map((m) => m[1]), named = new Set(ids.map((k) => r.as?.[k] || k))
    const p = r.path.replace(/:(\w+)/g, '{$1}'), props = Object.entries(op?.input.properties || {}).filter(([k]) => !named.has(k) && !(r.op === 'move_to_trash')), need = (op?.input.required || []).filter((k) => !named.has(k))
    const q = r.m === 'GET' ? props.map(([k, s]) => ({ name: k, in: 'query', required: need.includes(k), ...(s.description ? { description: s.description } : {}), schema: s.type ? { type: s.type, ...(s.enum ? { enum: s.enum } : {}), ...(s.items ? { items: { type: 'string' } } : {}) } : { type: 'string' } })) : []
    ;(paths[p] ||= {})[r.m.toLowerCase()] = {
      operationId: (r.op || p.split('/').pop()) + (r.m === 'POST' && r.op === 'query_database' ? '_post' : ''), summary: r.en, 'x-summary-ar': r.ar, ...(op ? { description: op.desc } : {}),
      parameters: [...ids.map((k) => ({ name: k, in: 'path', required: true, schema: { type: 'string' } })), ...q, ...(r.path === '/v1/files' ? [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }] : [])],
      ...(r.m === 'POST' || r.m === 'PATCH' ? { requestBody: { required: true, content: r.path === '/v1/files' ? { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } : { 'application/json': { schema: { type: 'object', properties: Object.fromEntries(props), ...(need.length ? { required: need } : {}) }, ...(r.body ? { example: r.body } : {}) } } } } : {}),
      responses: { [String(r.ok || 200)]: { description: 'Done', content: { 'application/json': { schema: { type: 'object' } } } }, default: { description: 'A refusal, with a sentence that says why', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } } } } } },
    }
  }
  return { openapi: '3.1.0', info: { title: 'DigiTell Docs', version: '1', description: 'Pages and databases of the team. Send an access key in the header Authorization: Bearer <key>. Up to 300 calls a minute for each key.' }, servers: [{ url: origin }], security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } }, paths }
}
