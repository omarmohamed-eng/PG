import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { boot, invited, nap, Person } from './kit.ts'

let app: Awaited<ReturnType<typeof boot>>, boss: Person, mate: Person, key = '', ro = '', team = ''
before(async () => {
  app = await boot(4371)
  boss = new Person(app.base)
  await boss.post('/api/setup', { name: 'عمر محمد', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' })
  const b = await boss.start()
  team = b.spaces[0]?.id || (await boss.call('space.set', { ws: boss.ws, name: 'التسويق', kind: 'open' })).id
  mate = await invited(boss, 'Sara')
  key = (await boss.call('token.new', { ws: boss.ws, name: 'n8n', scope: 'write' })).token
  ro = (await boss.call('token.new', { ws: boss.ws, name: 'reader', scope: 'read' })).token
})
after(() => app.done())
const api = async (m: string, path: string, body?: any, k = key) => {
  const r = await fetch(app.base + '/v1' + path, { method: m, headers: { authorization: 'Bearer ' + k, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: r.status, j: (await r.json()) as any, h: r.headers }
}
const ok = async (m: string, path: string, body?: any, k = key) => { const r = await api(m, path, body, k); assert.ok(r.status < 300, `${m} ${path}: ${r.status} ${JSON.stringify(r.j)}`); return r.j }
const no = async (code: string, m: string, path: string, body?: any, k = key) => { const r = await api(m, path, body, k); assert.equal(r.j.error, code, JSON.stringify(r.j)); return r }

test('a key opens only what its owner can open', async () => {
  assert.equal((await no('sign_in', 'GET', '/me', undefined, '')).status, 401)
  assert.equal((await no('invalid_token', 'GET', '/me', undefined, 'dtd_wrong')).status, 401)
  const me = await ok('GET', '/me')
  assert.equal(me.person.name, 'عمر محمد')
  assert.equal(me.can_write, true)
  assert.equal((await no('read_only', 'POST', '/pages', { title: 'x' }, ro)).status, 403)
  const hers = await mate.call('page.create', { ws: mate.ws, title: 'سر سارة' })
  assert.equal((await no('not_found', 'GET', '/pages/' + hers.id)).status, 404)
  assert.equal((await ok('GET', '/search?query=' + encodeURIComponent('سر سارة'))).results.length, 0)
  await boss.call('ws.set', { id: boss.ws, settings: { noApi: true } })
  assert.equal((await no('api_off', 'GET', '/me')).status, 403)
  await boss.call('ws.set', { id: boss.ws, settings: { noApi: false } })
  assert.equal((await ok('GET', '/openapi.json', undefined, '')).openapi, '3.1.0')
  assert.equal((await no('not_found', 'GET', '/nothing')).status, 404)
})
test('pages: written, read, changed in place', async () => {
  const p = await ok('POST', '/pages', { title: 'محضر', in: team, icon: '📌', content: '## القرارات\n\n- [ ] نراجع **الميزانية**\n- [x] نبعت التقرير\n\n<callout icon="⚠️" color="yellow_bg">\nالموعد قرب\n</callout>\n\nالسطر الأخير' })
  assert.equal(p.type, 'page')
  assert.equal(p.parent.type, 'team')
  const g = await ok('GET', '/pages/' + p.id)
  assert.match(g.text, /- \[ \] نراجع \*\*الميزانية\*\*\n- \[x\] نبعت التقرير/)
  assert.match(g.text, /<callout icon="⚠️" color="yellow_background">/)
  const sub = await boss.call('page.create', { parent: p.id, title: 'صفحة جوه' })
  await ok('PATCH', '/pages/' + p.id, { edits: [{ find: 'السطر الأخير', replace: 'السطر الأخير اتعدل' }], append: '### زيادة' })
  const t = (await ok('GET', '/pages/' + p.id)).text
  assert.match(t, /السطر الأخير اتعدل/); assert.match(t, /### زيادة/); assert.ok(t.includes(`/p/${sub.id}`))
  await no('not_in_page', 'PATCH', '/pages/' + p.id, { edits: [{ find: 'مش موجود خالص', replace: 'x' }] })
  await no('found_twice', 'PATCH', '/pages/' + p.id, { edits: [{ find: 'ال', replace: 'x' }] })
  // Writing the whole page again never bins a sub-page.
  const w = await ok('PATCH', '/pages/' + p.id, { content: '# من الأول' })
  assert.match(w.note, /1 sub-page/)
  const z = (await ok('GET', '/pages/' + p.id)).text
  assert.ok(z.startsWith('# من الأول') && z.includes(`/p/${sub.id}`))
  await ok('DELETE', '/pages/' + sub.id)
  assert.equal((await ok('GET', '/pages/' + sub.id)).metadata.in_trash, true)
  await boss.call('page.set', { id: p.id, opt: { lock: true } })
  assert.equal((await no('locked', 'PATCH', '/pages/' + p.id, { append: 'x' })).status, 403)
})
test('a change beside a comment leaves the comment, the ids and the held blocks where they were', async () => {
  const { readDoc, writeDoc } = await import('../server/docs.ts')
  const { B, N } = await import('../shared/schema.ts')
  const p = await ok('POST', '/pages', { title: 'بتعليق', in: team })
  writeDoc(p.id, { type: 'doc', content: [B('p', 'أول سطر هنا وفيه كلمة مهمة جداً'), N('button', { label: 'اعمل مهمة', acts: [{ k: 'x' }] }), B('toggle', 'أكتر', [B('p', 'جوه'), B('p', 'تاني')])] }, boss.id)
  const old = readDoc(p.id).content!
  const at = 'أول سطر هنا وفيه '.length
  const t = await boss.call('thread.add', { page: p.id, body: ['ليه؟'], block: old[0].attrs!.id, from: at, to: at + 'كلمة مهمة'.length, quote: 'كلمة مهمة' })
  await ok('PATCH', '/pages/' + p.id, { edits: [{ find: 'أول سطر', replace: 'السطر **الأول**' }, { find: 'تاني', replace: 'تاني خالص' }] })
  const now = readDoc(p.id).content!
  assert.deepEqual(now.map((b) => b.attrs!.id), old.map((b) => b.attrs!.id))
  const cm = now[0].content![0].content!.filter((x) => x.marks?.some((m) => m.type === 'cm' && m.attrs!.id === t.id)).map((x) => x.text).join('')
  assert.equal(cm, 'كلمة مهمة')
  assert.equal(now[1].attrs!.acts[0].k, 'x')
  const kids = (b: any) => b.content[1].content
  assert.deepEqual([kids(now[2])[0].attrs.id, kids(now[2])[1].attrs.id], [kids(old[2])[0].attrs.id, kids(old[2])[1].attrs.id])
  // Writing the whole text again, as an assistant does, keeps them too.
  const text = (await ok('GET', '/pages/' + p.id)).text
  await ok('PATCH', '/pages/' + p.id, { content: text.replace('جوه', 'جوه شوية') + '\n\nآخر سطر' })
  const last = readDoc(p.id).content!
  assert.deepEqual(last.slice(0, 3).map((b) => b.attrs!.id), old.map((b) => b.attrs!.id))
  assert.ok(JSON.stringify(last[0]).includes(t.id))
  assert.equal(last.length, 4)
  await no('no_change', 'PATCH', '/pages/' + p.id, { edits: [{ find: 'اعمل مهمة', replace: 'اعمل حاجة' }] })
})
test('comments and people', async () => {
  const p = await ok('POST', '/pages', { title: 'للنقاش', in: team, content: 'نص' })
  const t = await ok('POST', `/pages/${p.id}/comments`, { text: 'يا @Sara ممكن تراجعي؟' })
  await ok('POST', `/pages/${p.id}/comments`, { text: 'تمام', thread: t.thread })
  const l = await ok('GET', `/pages/${p.id}/comments`)
  assert.deepEqual(l.threads[0].comments.map((x: any) => x.text), ['يا @Sara ممكن تراجعي؟', 'تمام'])
  await nap(50)
  assert.ok((await mate.call('notif.list', { ws: mate.ws })).list.some((n: any) => n.kind === 'mention' && n.page === p.id))
  assert.deepEqual((await ok('GET', '/people?query=sara')).people.map((u: any) => u.email), ['sara@example.com'])
})
let tasks = '', clients = ''
test('databases: made, filled by name, asked with filters', async () => {
  const cl = await ok('POST', '/databases', { title: 'العملاء', in: team, columns: [{ name: 'المدينة', type: 'select', options: ['الرياض', 'جدة'] }], rows: [{ title: 'ينبع', properties: { المدينة: 'جدة' } }, { title: 'راحة', properties: { المدينة: 'الرياض' } }] })
  clients = cl.id
  assert.equal(cl.rows, 2)
  const d = await ok('POST', '/databases', { title: 'المهام', in: team, title_column: 'المهمة', columns: [
    { name: 'الحالة', type: 'status', options: [{ name: 'لسه', group: 'to_do' }, { name: 'شغال', group: 'in_progress' }, { name: 'خلص', group: 'done' }] }, { name: 'الموعد', type: 'date' }, { name: 'المسؤول', type: 'person' },
    { name: 'الوسوم', type: 'multi_select', options: ['أ', 'ب'] }, { name: 'السعر', type: 'number', format: 'sar' }, { name: 'العدد', type: 'number' }, { name: 'الإجمالي', type: 'formula', formula: 'prop("السعر") * prop("العدد")' }, { name: 'العميل', type: 'relation', database: clients, two_way: 'مهامه' }, { name: 'اتدفع', type: 'checkbox' },
  ], views: [{ type: 'board', name: 'بالحالة', group_by: 'الحالة' }, { type: 'table', name: 'اللي خلص', filter: { property: 'الحالة', op: 'equals', value: 'خلص' } }] })
  tasks = d.id
  assert.deepEqual(d.columns.map((x: any) => x.type), ['title', 'status', 'date', 'person', 'multi_select', 'number', 'number', 'formula', 'relation', 'checkbox'])
  assert.deepEqual(d.views.map((v: any) => v.type), ['table', 'board', 'table'])
  await no('no_such_option', 'POST', `/databases/${tasks}/rows`, { rows: [{ title: 'x', properties: { الحالة: 'غريبة' } }] })
  await no('no_such_column', 'POST', `/databases/${tasks}/rows`, { rows: [{ title: 'x', properties: { لون: 1 } }] })
  await no('fills_itself', 'POST', `/databases/${tasks}/rows`, { rows: [{ title: 'x', properties: { الإجمالي: 1 } }] })
  await no('bad_date', 'POST', `/databases/${tasks}/rows`, { rows: [{ title: 'x', properties: { الموعد: '31/12/2027' } }] })
  assert.equal((await ok('GET', `/databases/${tasks}/rows`)).total, 0)
  const r = await ok('POST', `/databases/${tasks}/rows`, { create_options: true, rows: [
    { title: 'تصميم', properties: { الحالة: 'شغال', الموعد: '2027-01-10T09:00:00Z', المسؤول: 'Sara', الوسوم: ['أ', 'جديد'], السعر: 100, العدد: '3', العميل: 'راحة' }, content: 'تفاصيل **التصميم**' },
    { title: 'كتابة', properties: { الحالة: 'خلص', الموعد: '2027-01-12/2027-01-14', المسؤول: ['me', 'sara@example.com'], السعر: 50.5, العدد: 2, اتدفع: true } },
    { title: 'نشر', properties: { الوسوم: 'أ, ب' } },
  ] })
  assert.equal(r.added, 3)
  const all = await ok('GET', `/databases/${tasks}/rows`)
  const [a, b, c] = all.rows
  assert.equal(a.properties['الموعد'], '2027-01-10T12:00')
  assert.equal(a.properties['الإجمالي'], 300)
  assert.deepEqual(a.properties['الوسوم'], ['أ', 'جديد'])
  assert.deepEqual(a.properties['العميل'].map((x: any) => x.title), ['راحة'])
  assert.deepEqual(b.properties['المسؤول'].map((x: any) => x.name).sort(), ['Sara', 'عمر محمد'])
  assert.equal(b.properties['الموعد'], '2027-01-12/2027-01-14')
  assert.equal(c.properties['الحالة'], 'لسه')
  const q = async (body: any) => (await ok('POST', `/databases/${tasks}/query`, body)).rows.map((x: any) => x.title)
  assert.deepEqual(await q({ filter: { property: 'الحالة', op: 'equals', value: 'done' } }), ['كتابة'])
  assert.deepEqual(await q({ filter: [{ property: 'المسؤول', op: 'contains', value: 'me' }] }), ['كتابة'])
  assert.deepEqual(await q({ filter: { or: [{ property: 'السعر', op: '>', value: 60 }, { property: 'الوسوم', op: 'any_of', value: ['ب'] }] } }), ['تصميم', 'نشر'])
  assert.deepEqual(await q({ filter: { property: 'الموعد', op: 'between', value: ['2027-01-11', '2027-01-20'] } }), ['كتابة'])
  assert.deepEqual(await q({ filter: { property: 'الموعد', op: 'is_empty' } }), ['نشر'])
  assert.deepEqual(await q({ sort: '-السعر', limit: 2 }), ['تصميم', 'كتابة'])
  assert.deepEqual(await q({ view: 'اللي خلص' }), ['كتابة'])
  assert.deepEqual(await q({ search: 'جديد' }), ['تصميم'])
  await no('bad_filter', 'POST', `/databases/${tasks}/query`, { filter: { property: 'السعر', op: 'starts_with', value: 1 } })
  const g = await ok('POST', `/databases/${tasks}/query`, { group_by: 'الحالة', calculate: [{ property: 'الإجمالي', fn: 'sum' }] })
  assert.deepEqual(g.groups.map((x: any) => [x.name, x.count, x['sum(الإجمالي)']]), [['لسه', 1, 0], ['شغال', 1, 300], ['خلص', 1, 101]])
  const one = await ok('GET', `/databases/${tasks}/rows?limit=1&columns=${encodeURIComponent('السعر')}`)
  assert.deepEqual([one.rows.length, one.next_cursor, Object.keys(one.rows[0].properties)], [1, '1', ['السعر']])
})
test('rows and columns change without losing the rest', async () => {
  const [a, b] = (await ok('GET', `/databases/${tasks}/rows`)).rows
  await ok('PATCH', '/rows', { rows: [{ id: a.id, properties: { الوسوم: { add: ['ب'], remove: ['جديد'] }, الموعد: null } }, { id: b.id, title: 'كتابة النص', properties: { الحالة: 'شغال' } }] })
  const now = (await ok('GET', `/databases/${tasks}/rows`)).rows
  assert.deepEqual([now[0].properties['الوسوم'], now[0].properties['الموعد'], now[0].properties['السعر'], now[1].title], [['أ', 'ب'], null, 100, 'كتابة النص'])
  // One wrong row: nothing changes.
  const bad = await no('need_number', 'PATCH', '/rows', { rows: [{ id: a.id, properties: { السعر: 7 } }, { id: b.id, properties: { السعر: 'كتير' } }] })
  assert.match(bad.j.message, /^Row 2: /)
  assert.equal((await ok('GET', `/databases/${tasks}/rows`)).rows[0].properties['السعر'], 100)
  const p = await ok('PATCH', '/pages/' + a.id, { properties: { اتدفع: true }, append: 'سطر' })
  assert.equal(p.properties['اتدفع'], true)
  assert.match((await ok('GET', '/pages/' + a.id)).text, /تفاصيل \*\*التصميم\*\*\n\nسطر/)
  const d = await ok('PATCH', '/databases/' + tasks, { add_columns: [{ name: 'ملاحظة' }], change_columns: [{ name: 'السعر', new_name: 'التكلفة' }], remove_columns: ['العدد'] })
  assert.deepEqual(d.columns.map((x: any) => x.name).filter((n: string) => /ملاحظة|التكلفة|العدد|السعر/.test(n)), ['التكلفة', 'ملاحظة'])
  assert.equal((await ok('GET', '/databases/' + clients)).columns.some((x: any) => x.name === 'مهامه'), true)
  await no('no_such_column', 'PATCH', '/databases/' + tasks, { remove_columns: ['مفيش'] })
  await no('bad_formula', 'PATCH', '/databases/' + tasks, { add_columns: [{ name: 'غلط', type: 'formula', formula: 'prop("التكلفة") +' }] })
})
test('columns that are hidden or fixed for somebody stay so for their key', async () => {
  const d = await boss.call('db.open', { id: tasks }), cost = d.db.props.find((x: any) => x.name === 'التكلفة'), paid = d.db.props.find((x: any) => x.name === 'اتدفع')
  await boss.call('prop.set', { db: tasks, id: cost.id, patch: { access: { view: [boss.id], edit: [boss.id] } } })
  await boss.call('prop.set', { db: tasks, id: paid.id, patch: { access: { edit: [boss.id] } } })
  await boss.call('share.set', { id: tasks, kind: 'space', sid: team, level: 'content' })
  const k = (await mate.call('token.new', { ws: mate.ws, name: 'hers', scope: 'write' })).token
  const seen = await ok('GET', '/databases/' + tasks, undefined, k)
  assert.equal(seen.columns.some((x: any) => x.name === 'التكلفة'), false)
  const [r] = (await ok('GET', `/databases/${tasks}/rows`, undefined, k)).rows
  assert.equal('التكلفة' in r.properties, false)
  await no('no_such_column', 'PATCH', '/rows', { rows: [{ id: r.id, properties: { التكلفة: 1 } }] }, k)
  await no('fixed_column', 'PATCH', '/rows', { rows: [{ id: r.id, properties: { اتدفع: false } }] }, k)
})
test('files go up, and open for an hour with their link', async () => {
  const r = await fetch(app.base + '/v1/files?name=' + encodeURIComponent('صورة.png'), { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
  const f: any = await r.json()
  assert.equal(r.status, 201, JSON.stringify(f))
  assert.equal((await fetch(f.url)).status, 404)
  assert.equal((await fetch(f.download)).status, 200)
  assert.equal((await fetch(f.download.replace(/\?k=\d+/, '?k=99999999999'))).status, 404)
  const p = await ok('POST', '/pages', { title: 'بصورة', content: `![شكل](${f.download})` })
  const t = (await ok('GET', '/pages/' + p.id)).text
  const link = /\((http[^)]+)\)/.exec(t)![1]
  assert.equal((await fetch(link)).status, 200)
})

/* ---------- ChatGPT and Claude ---------- */
const rpc = async (k: string, body: any, h: any = {}) => { const r = await fetch(app.base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(k ? { authorization: 'Bearer ' + k } : {}), ...h }, body: JSON.stringify(body) }); const t = await r.text(); return { status: r.status, j: t ? JSON.parse(t) : null, h: r.headers } }
const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} }
const modern = (k: string, method: string, params: any = {}, h: any = {}) => rpc(k, { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } }, { 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...(params.name ? { 'mcp-name': params.name } : {}), ...h })
test('assistants: the older handshake and the newer one', async () => {
  const i = await rpc(key, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
  assert.equal(i.j.result.protocolVersion, '2025-06-18')
  assert.equal((await rpc(key, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202)
  const l = await rpc(key, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
  assert.equal(l.j.result.tools.length, 16)
  assert.ok(l.j.result.tools.every((t: any) => t.description.length < 2000 && t.inputSchema.type === 'object'))
  assert.equal((await rpc(ro, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).j.result.tools.every((t: any) => t.annotations.readOnlyHint), true)
  assert.deepEqual((await rpc(key, { jsonrpc: '2.0', id: 1, method: 'ping' })).j.result, {})
  assert.equal((await rpc(key, { jsonrpc: '2.0', id: 1, method: 'nope' })).j.error.code, -32601)
  const d = await modern(key, 'server/discover')
  assert.deepEqual([d.j.result.resultType, d.j.result.supportedVersions[0], !!d.j.result._meta['io.modelcontextprotocol/serverInfo'].name], ['complete', '2026-07-28', true])
  assert.equal((await modern(key, 'tools/list')).j.result.cacheScope, 'private')
  assert.equal((await modern(key, 'nope')).status, 404)
  const m = await modern(key, 'tools/list', {}, { 'mcp-method': 'tools/call' })
  assert.deepEqual([m.status, m.j.error.code], [400, -32020])
  const v = await rpc(key, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } }, { 'mcp-protocol-version': '2099-01-01', 'mcp-method': 'tools/list' })
  assert.deepEqual([v.status, v.j.error.code, v.j.error.data.requested], [400, -32022, '2099-01-01'])
  assert.equal((await rpc(key, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await rpc(key, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://claude.ai' })).h.get('access-control-allow-origin'), 'https://claude.ai')
  assert.equal((await fetch(app.base + '/mcp', { headers: { authorization: 'Bearer ' + key } })).status, 405)
  assert.equal((await fetch(app.base + '/mcp', { headers: { accept: 'text/html' }, redirect: 'manual' })).status, 302)
  const junk = await fetch(app.base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: '{nope' })
  assert.deepEqual([junk.status, ((await junk.json()) as any).error.code], [400, -32700])
})
test('assistants: tools answer, and mistakes come back as sentences', async () => {
  const use = async (name: string, args: any, k = key) => { const r = await modern(k, 'tools/call', { name, arguments: args }); const t = r.j.result?.content[0].text; return r.j.result?.isError ? { err: t } : JSON.parse(t) }
  const s = await use('search', { query: 'العملاء' })
  assert.deepEqual(Object.keys(s.results[0]).slice(0, 3), ['id', 'title', 'url'])
  const f = await use('fetch', { id: s.results[0].url })
  assert.match(f.text, /Columns: .*المدينة \(select: الرياض, جدة\)/)
  assert.match((await use('add_rows', { database: clients, rows: [{ title: 'x', properties: { المدينة: 'دبي' } }] })).err, /has no option "دبي"\. Options: "الرياض", "جدة"/)
  assert.match((await use('add_rows', { database: clients })).err, /rows is missing/)
  assert.match((await use('query_database', { id: clients, colour: 1 })).err, /colour is not known here/)
  assert.deepEqual((await use('query_database', { id: tasks, columns: ['المسؤول'] })).rows[0].properties, { المسؤول: ['Sara'] })
  assert.equal((await modern(key, 'tools/call', { name: 'nope', arguments: {} })).j.error.code, -32602)
  const w = await modern(ro, 'tools/call', { name: 'create_page', arguments: { title: 'x' } })
  assert.equal(w.status, 403)
  assert.match(w.h.get('www-authenticate')!, /insufficient_scope.*scope="read write"/)
  assert.ok((await use('list_pages', {})).teams.length)
  // What a program did carries its name in the activity log.
  const log = await boss.call('audit.list', { ws: boss.ws, n: 200 })
  assert.ok(log.some((x: any) => x.via === 'n8n' && x.kind === 'page.new'))
})
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url')
const form = async (path: string, b: any) => { const r = await fetch(app.base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(b) }); return { status: r.status, j: (await r.json()) as any } }
test('a program connects by signing in', async () => {
  const w = await rpc('', { jsonrpc: '2.0', id: 1, method: 'tools/list' })
  assert.equal(w.status, 401)
  const doc = /resource_metadata="([^"]+)"/.exec(w.h.get('www-authenticate')!)![1]
  const res: any = await (await fetch(doc)).json()
  assert.equal(res.resource, app.base + '/mcp')
  const as: any = await (await fetch(res.authorization_servers[0] + '/.well-known/oauth-authorization-server')).json()
  assert.deepEqual([as.issuer, as.code_challenge_methods_supported, as.token_endpoint_auth_methods_supported, as.client_id_metadata_document_supported], [app.base, ['S256'], ['none'], true])
  const back = 'https://claude.ai/api/mcp/auth_callback'
  const reg = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [back] }) })).json() as any
  assert.equal(reg.token_endpoint_auth_method, 'none')
  assert.equal((await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/x'] }) })).json() as any).error, 'invalid_redirect_uri')
  const verifier = randomBytes(32).toString('base64url')
  const ask = { client_id: reg.client_id, redirect_uri: back, response_type: 'code', code_challenge: s256(verifier), code_challenge_method: 'S256', scope: 'read write offline_access', state: 'st', resource: res.resource }
  await assert.rejects(boss.call('oauth.ask', { ...ask, redirect_uri: 'https://evil.example/cb' }), /oauth_bad_redirect/)
  await assert.rejects(boss.call('oauth.ask', { ...ask, client_id: 'nobody' }), /oauth_no_client/)
  assert.match((await boss.call('oauth.ask', { ...ask, code_challenge: undefined })).to, /error=invalid_request/)
  const seen = await boss.call('oauth.ask', ask)
  assert.deepEqual([seen.name, seen.host, seen.local, seen.scope, seen.wss.length], ['Claude', 'claude.ai', false, 'write', 1])
  assert.match((await boss.call('oauth.allow', { ask, ws: boss.ws, ok: false })).to, /error=access_denied.*state=st/)
  const to = new URL((await boss.call('oauth.allow', { ask, ws: boss.ws, scope: 'write', ok: true })).to)
  assert.deepEqual([to.origin + to.pathname, to.searchParams.get('state'), to.searchParams.get('iss')], [back, 'st', app.base])
  const code = to.searchParams.get('code')!
  assert.equal((await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: reg.client_id, redirect_uri: back, code_verifier: 'x'.repeat(43) })).j.error, 'invalid_grant')
  const t = await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: reg.client_id, redirect_uri: back, code_verifier: verifier, resource: res.resource })
  assert.deepEqual([t.status, t.j.token_type, t.j.expires_in, t.j.scope], [200, 'Bearer', 3600, 'read write'])
  assert.equal((await modern(t.j.access_token, 'tools/list')).j.result.tools.length, 16)
  const r1 = await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: t.j.refresh_token, client_id: reg.client_id })
  assert.equal(r1.status, 200)
  assert.notEqual(r1.j.refresh_token, t.j.refresh_token)
  assert.equal((await modern(r1.j.access_token, 'tools/list')).status, 200)
  // A lost answer may be asked for again within minutes; another program may not use the key.
  assert.equal((await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: t.j.refresh_token, client_id: reg.client_id })).status, 200)
  assert.equal((await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: r1.j.refresh_token, client_id: 'other' })).j.error, 'invalid_grant')
  const [mine] = await boss.call('app.list', { ws: boss.ws })
  assert.deepEqual([mine.name, mine.scope], ['Claude', 'write'])
  // The code coming back a second time closes everything it had opened.
  assert.equal((await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: reg.client_id, redirect_uri: back, code_verifier: verifier })).j.error, 'invalid_grant')
  assert.equal((await modern(r1.j.access_token, 'tools/list')).status, 401)
  assert.equal((await boss.call('app.list', { ws: boss.ws })).length, 0)
})
test('a program that describes itself on its own site, and one on the person\'s computer', async () => {
  let shown: any = {}
  const site = createServer((_q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(shown)) }).listen(4372)
  await new Promise((r) => site.once('listening', r))
  try {
    const id = 'http://127.0.0.1:4372/client.json', v = randomBytes(32).toString('base64url')
    shown = { client_id: id, client_name: 'Claude Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'], logo_uri: 'https://a.co/l.png' }
    const ask = { client_id: id, redirect_uri: 'http://localhost:53211/callback', response_type: 'code', code_challenge: s256(v), code_challenge_method: 'S256' }
    const s = await boss.call('oauth.ask', ask)
    assert.deepEqual([s.name, s.local, s.host], ['Claude Code', true, 'localhost:53211'])
    await assert.rejects(boss.call('oauth.ask', { ...ask, redirect_uri: 'http://localhost:53211/other' }), /oauth_bad_redirect/)
    const code = new URL((await boss.call('oauth.allow', { ask, ws: boss.ws, scope: 'read', ok: true })).to).searchParams.get('code')!
    const t = await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: id, redirect_uri: ask.redirect_uri, code_verifier: v })
    assert.equal(t.j.scope, 'read')
    assert.equal((await modern(t.j.access_token, 'tools/list')).j.result.tools.some((x: any) => x.name === 'create_page'), false)
    const [c] = await boss.call('app.list', { ws: boss.ws })
    await boss.call('app.drop', { id: c.id })
    assert.equal((await modern(t.j.access_token, 'tools/list')).status, 401)
    // A description that claims to be somebody else is not believed.
    shown = { ...shown, client_id: 'https://claude.ai/other' }
    await assert.rejects(boss.call('oauth.ask', { ...ask, client_id: 'http://127.0.0.1:4372/fake.json' }), /oauth_no_client/)
  } finally { site.close() }
})
