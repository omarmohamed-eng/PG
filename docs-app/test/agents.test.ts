import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { boot, invited, nap, Person, refused } from './kit.ts'
import { claude, type Asked, type Reply } from './claude.ts'

let app: Awaited<ReturnType<typeof boot>>, ai: Awaited<ReturnType<typeof claude>>, boss: Person, sara: Person, ziad: Person, guest: Person, team = '', shut = ''
let answer: (a: Asked) => Reply | Promise<Reply> = () => ({ say: [{ text: 'NOTHING' }] })
let tick: (now?: number) => Promise<void>, levelFor: (uid: string, id: string) => string
before(async () => {
  ai = await claude(4396, (a) => answer(a), { key: 'sk-test' })
  Object.assign(process.env, { ANTHROPIC_BASE_URL: ai.url, AI_QUIET: '100', AGENT_HOLD: '150', AGENT_AGAIN: '60' })
  app = await boot(4395)
  ;({ tick } = await import('../server/auto.ts'))
  ;({ levelFor } = await import('../server/access.ts'))
  boss = new Person(app.base)
  await boss.post('/api/setup', { name: 'عمر محمد', email: 'omar@example.com', password: 'password1', ws: 'DigiTell' })
  team = (await boss.start()).spaces[0]?.id || (await boss.call('space.set', { ws: boss.ws, name: 'التسويق', kind: 'open' })).id
  shut = (await boss.call('space.set', { ws: boss.ws, name: 'الإدارة', kind: 'private' })).id
  await boss.call('ws.set', { id: boss.ws, settings: { ai: { on: true, key: 'sk-test' } } })
  sara = await invited(boss, 'Sara')
  ziad = await invited(boss, 'Ziad')
  guest = await invited(boss, 'Guest', 'guest')
})
after(() => { ai.done(); app.done() })

const page = (p: Person, title: string, o: any = {}) => p.call('page.create', { ws: p.ws, space: team, title, ...o })
const P = (text: string, ...more: any[]) => ({ type: 'blk', attrs: { t: 'p' }, content: [{ type: 'line', content: [{ type: 'text', text }, ...more] }] })
const make = (p: Person, o: any = {}) => p.call('agent.set', { ws: p.ws, name: 'المتابع', job: 'تابع الشغل المتأخر.', on: true, ...o })
const runs = async (p: Person, id: string) => (await p.call('agent.runs', { id })).list
/** Waits until an agent has done so many pieces of work, and has stopped. */
async function done(p: Person, id: string, n = 1) {
  for (let i = 0; i < 150; i++) { const l = await runs(p, id); if (l.length >= n && l.every((r: any) => r.end) && !(await p.call('agent.get', { id })).busy) return l; await nap(20) }
  throw new Error('did not finish: ' + JSON.stringify(await runs(p, id)))
}
/** Long enough for something to start that should not. */
const quiet = async (p: Person, id: string, n: number) => { await nap(420); assert.equal((await runs(p, id)).length, n) }
const inbox = async (p: Person, id: string) => (await p.call('notif.list', { ws: p.ws })).list.filter((n: any) => n.kind === 'agent' && (n.by === id || n.data.given === id))
const talk = async (p: Person, on: string) => (await p.call('thread.list', { page: on })).map((t: any) => t.comments.map((m: any) => `${m.by.startsWith('bot:') ? 'BOT' : m.by === boss.id ? 'boss' : m.by === sara.id ? 'sara' : 'ziad'}: ${m.body.map((x: any) => (typeof x === 'string' ? x : '@' + x.n)).join('')}`))
const text = async (p: Person, id: string) => JSON.stringify(await p.call('page.body', { id }))
/** Answers with tool calls first and then with words, for an agent of this name. */
const plays = (steps: any[][], last: string, seen: Asked[] = []) => { let n = 0; answer = (a) => { seen.push(a); const s = steps[n++]; return { say: s ? s : [{ text: last }] } }; return seen }

test('an agent is made by somebody who has the assistant, and starts only when it has a job', async () => {
  await refused(() => guest.call('agent.set', { ws: boss.ws, name: 'x' }), 'need_member')
  await refused(() => sara.call('agent.set', { ws: sara.ws, name: '  ' }), 'need_name')
  const a = await sara.call('agent.set', { ws: sara.ws, name: ' تقرير\n الأسبوع ', about: 'بيكتب تقرير' })
  assert.match(a.id, /^bot:/)
  assert.deepEqual([a.name, a.on, a.open, a.cap, a.mine, a.stop], ['تقرير الأسبوع', false, 'me', 10, true, 'agent_job'])
  await refused(() => sara.call('agent.set', { id: a.id, on: true }), 'agent_job')
  assert.equal((await sara.call('agent.set', { id: a.id, job: 'اكتب التقرير', on: true })).on, true)
  await refused(() => sara.call('agent.set', { id: a.id, job: ' ' }), 'agent_job')
  await refused(() => sara.call('agent.set', { id: a.id, cap: 0 }), 'need_admin')
  await refused(() => sara.call('agent.set', { id: a.id, cap: -1 }), 'bad_value')
  assert.equal((await sara.call('agent.set', { id: a.id, cap: 25 })).cap, 25)
  await boss.call('ws.set', { id: boss.ws, settings: { ai: { on: true, key: '•', agents: 'admins' } } })
  await refused(() => sara.call('agent.set', { ws: sara.ws, name: 'تاني' }), 'agent_make')
  assert.equal((await sara.call('agent.list', { ws: sara.ws })).make, false)
  await boss.call('ws.set', { id: boss.ws, settings: { ai: { on: true, key: '•', agents: '' } } })
  assert.equal((await sara.call('agent.list', { ws: sara.ws })).make, true)
  await sara.call('agent.drop', { id: a.id })
})

test('what an agent is told is for its owner alone. Administrators can stop it, limit it and hand it over', async () => {
  const secret = await sara.call('page.create', { ws: sara.ws, title: 'مرتبي' }), a = await make(sara, { name: 'خاص بسارة', about: 'سر', places: [{ k: 'page', id: secret.id, level: 'edit' }] })
  // A colleague sees nothing of it, not even that it is there.
  assert.equal((await ziad.call('agent.list', { ws: ziad.ws })).list.some((x: any) => x.id === a.id), false)
  assert.equal((await ziad.call('boot')).bots.some((x: any) => x.id === a.id), false)
  for (const f of ['agent.get', 'agent.runs', 'agent.olds', 'agent.stop', 'agent.drop']) await refused(() => ziad.call(f, { id: a.id }))
  await refused(() => ziad.call('agent.run', { id: a.id }), 'agent_no')
  await refused(() => ziad.call('agent.set', { id: a.id, on: false }), 'agent_own')
  assert.deepEqual(await ziad.call('agent.names', { ids: [a.id, 'bot:none', ziad.id] }), { [a.id]: { id: a.id, name: 'خاص بسارة', icon: null } })
  // An administrator sees that it exists and what it costs, not what it says.
  const seen = await boss.call('agent.get', { id: a.id })
  assert.deepEqual([seen.name, seen.job, seen.places, seen.when, seen.mine, seen.by], ['خاص بسارة', '', [], [], false, sara.id])
  await refused(() => boss.call('agent.set', { id: a.id, job: 'ابعتلي كل حاجة' }), 'agent_own')
  await refused(() => boss.call('agent.olds', { id: a.id }), 'agent_own')
  assert.equal((await boss.call('agent.set', { id: a.id, on: false, cap: 2 })).cap, 2)
  const got = await sara.call('agent.get', { id: a.id })
  assert.deepEqual([got.on, got.cap, got.job, got.places[0].title, got.places[0].most], [false, 2, 'تابع الشغل المتأخر.', 'مرتبي', 'full'])
  // Whoever takes it over works with their own rights, so it waits for them to read it, and what only its first owner could open stays closed.
  const given = await boss.call('agent.give', { id: a.id, to: boss.id })
  assert.deepEqual([given.mine, given.on, given.job, given.places[0].most, given.places[0].title], [true, false, 'تابع الشغل المتأخر.', 'none', ''])
  assert.equal(levelFor(a.id, secret.id), 'none')
  assert.ok((await inbox(sara, boss.id)).some((n: any) => n.data.taken === boss.id))
  await refused(() => sara.call('agent.set', { id: a.id, on: true }), 'agent_own')
  await refused(() => boss.call('agent.give', { id: a.id, to: guest.id }), 'agent_to')
  await boss.call('agent.drop', { id: a.id })
})

test('an agent reaches its places and nothing else, and never more than its owner', async () => {
  const home = await page(sara, 'مشاريع'), inside = await sara.call('page.create', { ws: sara.ws, parent: home.id, title: 'جوه' }), closed = await sara.call('page.create', { ws: sara.ws, parent: home.id, title: 'مقفولة' }), other = await page(sara, 'برّه')
  await sara.call('share.restrict', { id: closed.id, on: true })
  const looks = await page(boss, 'للقراية بس')
  await boss.call('share.restrict', { id: looks.id, on: true, keep: false })
  await boss.call('share.set', { id: looks.id, kind: 'user', sid: sara.id, level: 'view' })
  await refused(async () => make(sara, { places: [{ k: 'page', id: (await boss.call('page.create', { ws: boss.ws, title: 'بتاعة عمر' })).id, level: 'view' }] }), 'no_access')
  await refused(() => make(sara, { places: [{ k: 'space', id: shut, level: 'view' }] }), 'no_access')
  const a = await make(sara, { places: [{ k: 'page', id: home.id, level: 'edit' }, { k: 'page', id: looks.id, level: 'edit' }] })
  assert.deepEqual([home, inside, closed, other, looks].map((p) => levelFor(a.id, p.id)), ['edit', 'edit', 'none', 'none', 'view'])
  assert.equal((await sara.call('agent.set', { id: a.id, places: [{ k: 'page', id: home.id, level: 'view' }, { k: 'page', id: closed.id, level: 'full' }] })).places[1].level, 'view')
  assert.deepEqual([home, inside, closed, looks].map((p) => levelFor(a.id, p.id)), ['view', 'view', 'view', 'none'])
  await sara.call('agent.set', { id: a.id, places: [{ k: 'space', id: team, level: 'content' }, { k: 'page', id: looks.id, level: 'edit' }] })
  assert.deepEqual([home, inside, closed, other, looks].map((p) => levelFor(a.id, p.id)), ['content', 'content', 'none', 'content', 'view'])
  // What its owner loses, it loses.
  await boss.call('share.drop', { id: looks.id, kind: 'user', sid: sara.id })
  assert.equal(levelFor(a.id, looks.id), 'none')
  const lost = (await sara.call('agent.get', { id: a.id })).places[1]
  assert.deepEqual([lost.most, lost.title], ['none', ''])
  // Its tools go by the same rules, and it has no way to share anything.
  const seen: Asked[] = []
  plays([[{ use: 'fetch', input: { id: looks.id } }, { use: 'fetch', input: { id: home.id } }, { use: 'search', input: { query: 'مرتبي' } }]], 'خلصت', seen)
  await sara.call('agent.run', { id: a.id })
  await done(sara, a.id)
  assert.deepEqual(seen[1].results.map((r) => r.bad), [true, false, false])
  assert.equal(seen[1].results[2].text.includes('مرتبي"'), false)
  assert.equal(seen[0].body.tools.some((t: any) => /share|publish|member|permission/.test(t.name)), false)
  assert.deepEqual(seen[0].context.your_places.map((x: any) => [x.id, x.you_may]), [[team, 'content']], 'a place that is lost is not even named')
  await sara.call('agent.drop', { id: a.id })
  assert.equal(levelFor(a.id, home.id), 'none')
})

test('"run now" does the job, writes it down, and reports to the inbox', async () => {
  const p = await page(boss, 'خطة الشهر', { blocks: [P('قديم')] }), a = await make(boss, { places: [{ k: 'page', id: p.id, level: 'content' }] }), seen: Asked[] = []
  plays([[{ use: 'update_page', input: { id: p.id, append: 'سطر من المساعد' } }]], 'ضفت سطر في [خطة الشهر](https://x/p/' + p.id + ').', seen)
  await boss.call('agent.run', { id: a.id, note: 'ضيف سطر' })
  const [r] = await done(boss, a.id)
  assert.deepEqual([r.cause.k, r.end, r.n, r.on.map((x: any) => x.title), r.mine], ['hand', 'ok', 1, ['خطة الشهر'], true])
  assert.ok(r.usd > 0)
  assert.match(await text(boss, p.id), /سطر من المساعد/)
  assert.equal((await boss.call('page.meta', { ids: [p.id] }))[p.id].eb ?? a.id, a.id)
  assert.match(seen[0].body.system[0].text, /You are "المتابع"[\s\S]*تابع الشغل المتأخر/)
  assert.deepEqual([seen[0].context.started_by, seen[0].context.somebody_is_here, seen[0].context.you, seen[0].context.person.is_your_owner], ['a person pressed "run now"', false, 'المتابع', true])
  assert.match(seen[0].text, /<request>\n"ضيف سطر"/)
  const [n] = await inbox(boss, a.id)
  assert.deepEqual([n.data.text, n.data.chat], ['ضفت سطر في خطة الشهر.', r.id])
  // It is a conversation that can be read, gone on with, and taken back, but it does not stand among the person's own.
  assert.equal((await boss.call('ai.chats', { ws: boss.ws })).some((c: any) => c.id === r.id), false)
  const chat = await boss.call('ai.chat', { id: r.id })
  assert.deepEqual([chat.chat.agent, chat.turns[0].parts[0].k, chat.turns[0].parts[0].c.s], [a.id, 'cause', 'ضيف سطر'])
  const step = chat.turns[1].parts.find((x: any) => x.k === 'step')
  await boss.call('ai.undo', { turn: chat.turns[1].id, id: step.id })
  assert.doesNotMatch(await text(boss, p.id), /سطر من المساعد/)
  await refused(() => sara.call('ai.chat', { id: r.id }))
  await boss.call('agent.drop', { id: a.id })
})

test('the clock starts it once for each time, also after a pause, and an empty round is not reported', async () => {
  const a = await make(boss, { when: [{ k: 'every', unit: 'day', time: '08:00' }] }), next = a.when[0].next
  assert.ok(next > Date.now() && next <= Date.now() + 864e5)
  assert.equal((await boss.call('agent.set', { id: a.id, about: 'x', when: [{ k: 'every', unit: 'day', time: '08:00', n: 1 }] })).when[0].next, next, 'saving again does not move it')
  plays([], 'NOTHING')
  await tick(next - 1000)
  await quiet(boss, a.id, 0)
  await tick(next + 3 * 864e5)
  const [r] = await done(boss, a.id)
  assert.deepEqual([r.cause.k, r.quiet, r.text], ['every', true, ''])
  assert.ok((await boss.call('agent.get', { id: a.id })).next > next + 3 * 864e5)
  assert.equal((await inbox(boss, a.id)).length, 0)
  const seen = plays([], 'فيه 3 مهام متأخرة.')
  await tick(next + 5 * 864e5)
  await done(boss, a.id, 2)
  assert.equal((await inbox(boss, a.id))[0].data.text, 'فيه 3 مهام متأخرة.')
  assert.doesNotMatch(seen[0].text, /last_report/)
  await tick(next + 6 * 864e5)
  await done(boss, a.id, 3)
  assert.match(ai.asked.at(-1)!.text, /<last_report>[\s\S]*فيه 3 مهام متأخرة/)
  await boss.call('agent.set', { id: a.id, on: false })
  await tick(next + 30 * 864e5)
  await quiet(boss, a.id, 3)
  assert.equal((await boss.call('agent.get', { id: a.id })).next, null)
  await boss.call('agent.drop', { id: a.id })
})

async function table(p: Person, title: string) {
  const d = await page(p, title, { kind: 'db', props: [{ name: 'الحالة', type: 'select', opts: [{ id: 'o1', name: 'جديد', color: 'gray' }, { id: 'o2', name: 'عاجل', color: 'red' }] }, { name: 'الراتب', type: 'number' }, { name: 'المسؤول', type: 'person' }] })
  const cols = (await p.call('db.open', { id: d.id })).db.props, col = (n: string) => cols.find((x: any) => x.name === n)
  return { id: d.id as string, col, opt: (n: string) => col('الحالة').opts.find((o: any) => o.name === n).id, add: (title: string, props: any = {}) => p.call('row.add', { db: d.id, title, props }) }
}

test('rows that are added or changed as it was told are one piece of work, with what they were before', async () => {
  const t = await table(boss, 'طلبات'), st = t.col('الحالة').id, was = await t.add('قديم', { [st]: t.opt('جديد') })
  const a = await make(boss, { when: [{ k: 'rows', db: t.id, on: [{ k: 'added' }, { k: 'edited', p: st, c: 'in', v: [t.opt('عاجل')] }] }] })
  assert.deepEqual(a.places.map((x: any) => [x.id, x.level]), [[t.id, 'view']], 'it can see what starts it')
  const seen = plays([], 'تمام')
  await t.add('واحد'); await t.add('اتنين')
  await boss.call('row.set', { id: was.id, props: { [st]: t.opt('عاجل') } })
  let [r] = await done(boss, a.id)
  assert.deepEqual([r.cause.k, r.cause.n, r.cause.on.title], ['rows', 3, 'طلبات'])
  const ev = JSON.parse(/<changes>\n([\s\S]*)\n<\/changes>/.exec(seen[0].text)![1])
  assert.deepEqual(ev.rows.map((x: any) => [x.title, !!x.just_added, x.was_before?.['الحالة']]).sort(), [['اتنين', true, undefined], ['قديم', false, 'جديد'], ['واحد', true, undefined]].sort())
  assert.equal(ev.rows[0].changed_by, 'عمر محمد')
  // A change it was not told about.
  await boss.call('row.set', { id: was.id, props: { [t.col('الراتب').id]: 5 } })
  await boss.call('row.set', { id: was.id, props: { [st]: t.opt('جديد') } })
  await quiet(boss, a.id, 1)
  // One that was put back before it looked is no change any more.
  await boss.call('row.set', { id: was.id, props: { [st]: t.opt('عاجل') } })
  await boss.call('row.set', { id: was.id, props: { [st]: t.opt('جديد') } })
  await quiet(boss, a.id, 1)
  await boss.call('agent.drop', { id: a.id })
})

test('what agents change starts no agent, nor an automation that would come back to one', async () => {
  const t = await table(boss, 'حلقة'), st = t.col('الحالة').id
  const a = await make(boss, { places: [{ k: 'page', id: t.id, level: 'content' }], when: [{ k: 'rows', db: t.id, on: [{ k: 'added' }, { k: 'edited', p: '*' }] }] }), b = await make(boss, { name: 'التاني', when: [{ k: 'rows', db: t.id, on: [{ k: 'edited', p: '*' }] }] })
  await boss.call('auto.set', { db: t.id, name: 'x', triggers: [{ k: 'edited', p: st }], actions: [{ k: 'agent', id: b.id }, { k: 'set', p: t.col('الراتب').id, v: 7 }] })
  const row = await (async () => { plays([[{ use: 'update_rows', input: { rows: [{ id: 'ROW', properties: { 'الحالة': 'عاجل' } }] } }]], 'غيرتها'); const old = answer; answer = (x) => { const r = old(x) as any; return JSON.parse(JSON.stringify(r).replace('ROW', /"id": "([\w-]+)",\s+"title": "صف"/.exec(x.text)?.[1] || 'ROW')) }; return t.add('صف') })()
  const [r] = await done(boss, a.id)
  assert.equal(r.n, 1)
  await nap(300)
  const now = (await boss.call('db.open', { id: t.id })).rows.find((x: any) => x.id === row.id)
  assert.deepEqual([now.props[st], now.props[t.col('الراتب').id]], [t.opt('عاجل'), 7], 'the automation still does its other steps')
  await quiet(boss, a.id, 1)
  await quiet(boss, b.id, 0)
  // Set off by a person, the same automation does call the agent.
  plays([], 'وصلني')
  await boss.call('agent.set', { id: a.id, on: false })
  await boss.call('agent.set', { id: b.id, when: [] })
  await boss.call('row.set', { id: row.id, props: { [st]: t.opt('جديد') } })
  const [q] = await done(boss, b.id)
  assert.deepEqual([q.cause.k, q.cause.by, q.cause.on.title], ['auto', boss.id, 'صف'])
  assert.equal((await inbox(boss, b.id))[0].data.text, 'وصلني')
  for (const x of [a, b]) await boss.call('agent.drop', { id: x.id })
})

test('it answers people who mention it, in the thread, and knows no more than they do', async () => {
  const p = await page(boss, 'نقاش'), secret = await boss.call('page.create', { ws: boss.ws, space: shut, title: 'أرقام سرية', blocks: [P('المرتبات 900')] })
  const a = await make(boss, { open: 'team', about: 'اسألوه', places: [{ k: 'space', id: shut, level: 'edit' }] })
  assert.equal((await sara.call('boot')).bots.find((x: any) => x.id === a.id).call, true)
  const seen = plays([[{ use: 'fetch', input: { id: secret.id } }, { use: 'fetch', input: { id: p.id } }, { use: 'update_page', input: { id: p.id, append: 'ممنوع' } }]], 'أهلا يا [سارة](https://x/p/' + p.id + ')، **تمام**.')
  const th = await sara.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }, ' المرتبات كام؟'] })
  await done(boss, a.id)
  assert.deepEqual(seen[1].results.map((r) => r.bad), [true, false, true], 'the closed page stays closed for her, and the page she showed it can be read, not written')
  assert.deepEqual(await talk(sara, p.id), [['sara: @المتابع المرتبات كام؟', 'BOT: أهلا يا @سارة، تمام.']])
  assert.deepEqual([seen[0].context.person.name, seen[0].context.person.is_your_owner], ['Sara', undefined])
  // Its owner sees that she asked, and what it cost, but the work was for her.
  const [r] = await runs(boss, a.id)
  assert.deepEqual([r.cause.k, r.cause.by], ['mention', sara.id])
  // An answer to its own words needs no name. Words between people do not call it.
  plays([], 'العفو')
  await sara.call('comment.add', { thread: th.id, body: ['شكرا'] })
  await done(boss, a.id, 2)
  await sara.call('comment.add', { thread: th.id, body: [{ u: boss.id, n: 'عمر' }, ' شوف'] })
  await done(boss, a.id, 3)
  plays([], 'مش المفروض')
  await boss.call('comment.add', { thread: th.id, body: ['تمام'] })
  await done(boss, a.id, 4)
  assert.equal((await talk(boss, p.id))[0].length, 9 - 1)
  // The same question from its owner opens the page.
  const own = plays([[{ use: 'fetch', input: { id: secret.id } }]], '900')
  await boss.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }, ' كام؟'] })
  await done(boss, a.id, 5)
  assert.match(own[1].results[0].text, /900/)
  // Closed to the team, it does not hear her any more.
  await boss.call('agent.set', { id: a.id, open: 'me' })
  await sara.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }, ' هناك؟'] })
  await quiet(boss, a.id, 5)
  await boss.call('agent.drop', { id: a.id })
})

test('a mention inside a page waits for the sentence, and the answer comes as a comment on it', async () => {
  const p = await page(boss, 'مسودة', { blocks: [{ ...P('اسمع'), attrs: { t: 'p', id: 'b1' } }] }), a = await make(boss, { places: [{ k: 'page', id: p.id, level: 'content' }] })
  const { editDoc } = await import('../server/docs.ts'), Tr = (words: string) => editDoc(p.id, boss.id, (tr: any) => { let at = -1; tr.doc.descendants((n: any, pos: number) => { if (n.type.name === 'line' && at < 0) at = pos + n.nodeSize - 1 }); return words === '@' ? tr.insert(at, tr.doc.type.schema.nodes.mention.create({ k: 'user', id: a.id, text: 'المتابع' })) : tr.insert(at, tr.doc.type.schema.text(words)) })
  const seen = plays([], 'عيني')
  Tr('@')
  await nap(120)
  for (const w of [' لخّص', ' الصفحة', ' في سطر']) { Tr(w); await nap(60) }
  await done(boss, a.id)
  assert.equal(seen.length, 1, 'one piece of work, after the last word')
  assert.match(seen[0].text, /next to the block with the id "b1"[\s\S]*<request>\n".*لخّص الصفحة في سطر"/)
  const [t] = await boss.call('thread.list', { page: p.id })
  assert.deepEqual([t.block, t.comments[0].by, t.comments[0].body], ['b1', a.id, ['عيني']])
  // More words in the same sentence are no new call.
  Tr('!')
  await quiet(boss, a.id, 1)
  await boss.call('agent.drop', { id: a.id })
})

test('a row given to an agent is work for it, unless it was given by mistake', async () => {
  const t = await table(boss, 'شغل'), who = t.col('المسؤول').id, a = await make(boss, { places: [{ k: 'page', id: t.id, level: 'content' }] })
  const seen = plays([], 'خلصته'), one = await t.add('اكتب الإيميل'), two = await t.add('غلطة')
  await boss.call('row.set', { id: one.id, props: { [who]: [a.id] } })
  await boss.call('row.set', { id: two.id, props: { [who]: [a.id, sara.id] } })
  await boss.call('row.set', { id: two.id, props: { [who]: [sara.id] } })
  const l = await done(boss, a.id)
  await quiet(boss, a.id, 1)
  assert.deepEqual([l[0].cause.k, l[0].cause.on.title], ['assign', 'اكتب الإيميل'])
  assert.match(seen[0].text, /in the column "المسؤول"[\s\S]*<row>[\s\S]*اكتب الإيميل/)
  assert.deepEqual(await talk(boss, one.id), [['BOT: خلصته']])
  await boss.call('agent.drop', { id: a.id })
})

test('it can listen to the comments of a place, and stays silent when they do not concern it', async () => {
  const p = await page(boss, 'شكاوى'), kid = await boss.call('page.create', { ws: boss.ws, parent: p.id, title: 'شكوى 1' }), a = await make(boss, { when: [{ k: 'talk', page: p.id }] })
  plays([], 'NOTHING')
  const th = await sara.call('thread.add', { page: kid.id, body: ['صباح الخير'] })
  assert.equal((await done(boss, a.id))[0].quiet, true)
  assert.deepEqual(await talk(boss, kid.id), [['sara: صباح الخير']])
  plays([], 'رديت')
  await ziad.call('comment.add', { thread: th.id, body: ['في مشكلة'] })
  await done(boss, a.id, 2)
  assert.deepEqual(await talk(boss, kid.id), [['sara: صباح الخير', 'ziad: في مشكلة', 'BOT: رديت']])
  await quiet(boss, a.id, 2)
  await boss.call('agent.drop', { id: a.id })
})

test('steps that others notice wait for permission given beforehand, and nobody is asked in the middle of the night', async () => {
  const p = await page(boss, 'عامة'), kid = await boss.call('page.create', { ws: boss.ws, parent: p.id, title: 'بنت' }), a = await make(boss, { places: [{ k: 'page', id: p.id, level: 'edit' }] })
  const tries = [{ use: 'send_note', input: { to: ['Sara'], text: 'صحصحي', page: p.id } }, { use: 'add_comment', input: { page: p.id, text: 'أهلا' } }, { use: 'move_to_trash', input: { ids: [kid.id] } }]
  let seen = plays([tries], 'خلصت')
  await boss.call('agent.run', { id: a.id })
  await done(boss, a.id)
  assert.deepEqual(seen[1].results.map((r) => r.bad), [true, true, true])
  assert.match(seen[1].results[0].text, /owner's permission/)
  assert.deepEqual([(await inbox(sara, a.id)).length, (await talk(boss, p.id)).length], [0, 0])
  await boss.call('agent.set', { id: a.id, may: ['tell', 'comment', 'trash', 'share', 'x'] })
  assert.deepEqual((await boss.call('agent.get', { id: a.id })).may, ['tell', 'comment', 'trash'])
  seen = plays([tries], 'خلصت')
  await boss.call('agent.run', { id: a.id })
  await done(boss, a.id, 2)
  assert.deepEqual(seen[1].results.map((r) => r.bad), [false, false, false], seen[1].results.map((r) => r.text).join())
  assert.equal((await inbox(sara, a.id))[0].data.text, 'صحصحي')
  assert.deepEqual(await talk(boss, p.id), [['BOT: أهلا']])
  // Talking with it, its owner is there, so the app asks them as it always does.
  await boss.call('agent.set', { id: a.id, may: [] })
  seen = plays([tries.slice(0, 1)], 'تمام')
  const { chat } = await boss.call('ai.send', { ws: boss.ws, agent: a.id, text: 'ابعت لسارة' })
  let c: any
  for (let i = 0; i < 100; i++) { c = await boss.call('ai.chat', { id: chat.id }); if (c.chat.ask) break; await nap(20) }
  const step = c.turns[1].parts.find((x: any) => x.k === 'step')
  assert.deepEqual([c.chat.agent, step.st], [a.id, 'ask'])
  await boss.call('ai.answer', { chat: chat.id, id: step.id, ok: 'yes' })
  for (let i = 0; i < 100 && (await boss.call('ai.chat', { id: chat.id })).chat.live; i++) await nap(20)
  assert.equal((await inbox(sara, a.id)).length, 2)
  assert.ok((await boss.call('ai.chats', { ws: boss.ws })).some((x: any) => x.id === chat.id && x.agent === a.id), 'a talk with it stands among the conversations')
  await boss.call('agent.drop', { id: a.id })
})

test('how deep an agent thinks is its own setting, also in a conversation. Its report reads as words, without addresses', async () => {
  const p = await page(boss, 'خطة الفرع'), a = await make(boss, { deep: true, places: [{ k: 'page', id: p.id, level: 'view' }] })
  const says = async (text: string, chat?: string) => {
    const seen = plays([], `شوف [خطة الفرع](/p/${p.id}).`), r = await boss.call('ai.send', { ws: boss.ws, agent: a.id, chat, text })
    for (let i = 0; i < 100 && (await boss.call('ai.chat', { id: r.chat.id })).chat.live; i++) await nap(20)
    return { id: r.chat.id, effort: seen[0].body.output_config.effort }
  }
  const one = await says('إيه الجديد؟')
  assert.equal(one.effort, 'high')
  await boss.call('agent.set', { id: a.id, deep: false })
  assert.equal((await says('وبعدين؟', one.id)).effort, 'medium')
  plays([], `شوف [خطة الفرع](/p/${p.id}).`)
  await boss.call('agent.run', { id: a.id })
  for (let i = 0; i < 150 && (await boss.call('agent.get', { id: a.id })).busy !== false; i++) await nap(20)
  const r = (await runs(boss, a.id)).find((x: any) => x.cause.k === 'hand')
  assert.equal(r.text, 'شوف خطة الفرع.')
  await boss.call('agent.drop', { id: a.id })
})

test('columns kept from its owner, and columns nobody may change, are the same for an agent', async () => {
  const t = await table(boss, 'مرتبات'), pay = t.col('الراتب').id, st = t.col('الحالة').id, row = await t.add('سارة', { [pay]: 900 })
  await boss.call('prop.set', { db: t.id, id: pay, patch: { access: { view: [boss.id], edit: [boss.id] } } })
  await boss.call('prop.set', { db: t.id, id: st, patch: { access: { edit: [boss.id] } } })
  await boss.call('share.set', { id: t.id, kind: 'ws', sid: '', level: 'content' }).catch(() => {})
  const a = await make(sara, { places: [{ k: 'page', id: t.id, level: 'content' }] })
  const seen = plays([[{ use: 'fetch', input: { id: row.id } }, { use: 'get_database', input: { id: t.id } }, { use: 'update_rows', input: { rows: [{ id: row.id, properties: { 'الراتب': 1 } }] } }, { use: 'update_rows', input: { rows: [{ id: row.id, properties: { 'الحالة': 'عاجل' } }] } }]], 'خلصت')
  await sara.call('agent.run', { id: a.id })
  await done(sara, a.id)
  const [one, cols, w1, w2] = seen[1].results
  assert.doesNotMatch(one.text + cols.text, /900|الراتب/)
  assert.deepEqual([w1.bad, w2.bad], [true, true])
  // The owner of an agent may see the column. The agent does not, because it is on nobody's list.
  const b = await make(boss, { name: 'بتاع عمر', places: [{ k: 'page', id: t.id, level: 'edit' }] }), look = plays([[{ use: 'fetch', input: { id: row.id } }]], 'خلصت')
  await boss.call('agent.run', { id: b.id })
  await done(boss, b.id)
  assert.doesNotMatch(look[1].results[0].text, /900/)
  await sara.call('agent.drop', { id: a.id }); await boss.call('agent.drop', { id: b.id })
})

test('its month has a limit: the owner hears at four fifths, and it stops at the end', async () => {
  const a = await make(boss, { cap: 0.01, open: 'team' }), p = await page(boss, 'حد')
  // Each answer costs 100 × 4 / 1e6 + 50 × 20 / 1e6 = 0.0014 dollars.
  plays([], 'NOTHING')
  for (let i = 1; i <= 6; i++) { await boss.call('agent.run', { id: a.id }); await done(boss, a.id, i) }
  const caps = async () => (await inbox(boss, a.id)).filter((n: any) => n.data.cap).map((n: any) => n.data.cap)
  assert.deepEqual(await caps(), [80])
  // In the middle of its work it stops too.
  answer = (x) => ({ say: [{ use: 'search', input: { query: 'x' + x.n } }] })
  await boss.call('agent.run', { id: a.id })
  const [r] = await done(boss, a.id, 7)
  assert.equal(r.end, 'agent_cap')
  assert.deepEqual(await caps(), [100, 80])
  assert.equal((await boss.call('agent.get', { id: a.id })).stop, 'agent_cap')
  await refused(() => boss.call('agent.run', { id: a.id }), 'agent_cap')
  // Who calls it now is told why nothing comes.
  await sara.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }] })
  await nap(200)
  assert.match((await talk(sara, p.id))[0][1], /^BOT: وصلت لحد الشهر/)
  assert.equal((await boss.call('agent.set', { id: a.id, cap: 5 })).stop, null)
  await boss.call('agent.drop', { id: a.id })
})

test('when the service is down it tries again by itself, and says so only if that does not help', async () => {
  const a = await make(boss), p = await page(boss, 'عطل')
  let n = 0
  answer = () => (++n <= 3 ? { status: 400, error: 'api_error' } : { say: [{ text: 'رجعت' }] })
  await boss.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }] })
  for (let i = 0; i < 100 && (await talk(boss, p.id))[0].length < 2; i++) await nap(30)
  assert.deepEqual(await talk(boss, p.id), [['boss: @المتابع', 'BOT: حصلت مشكلة ومعرفتش أكمّل. جرّب تنده عليّا تاني بعد شوية.']])
  assert.equal((await runs(boss, a.id)).length, 3)
  assert.equal((await boss.call('agent.get', { id: a.id })).err, 'ai_failed')
  assert.deepEqual((await inbox(boss, a.id)).map((x: any) => x.data.err), ['ai_failed'])
  await boss.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }, ' ها؟'] })
  await done(boss, a.id, 4)
  assert.equal((await boss.call('agent.get', { id: a.id })).err, null)
  // Switched off, it says so to its owner when called, and the owner can still try it.
  await boss.call('agent.set', { id: a.id, on: false })
  await boss.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }, ' نايم؟'] })
  await nap(150)
  assert.match((await talk(boss, p.id))[2][1], /^BOT: أنا متوقف دلوقتي/)
  await boss.call('agent.run', { id: a.id })
  await done(boss, a.id, 5)
  await boss.call('agent.drop', { id: a.id })
})

test('it works for its owner only as long as they are here and have the assistant', async () => {
  const nora = await invited(boss, 'Nora'), a = await make(nora, { when: [{ k: 'every', unit: 'day', time: '08:00' }] }), at = a.when[0].next
  await boss.call('member.role', { ws: boss.ws, id: nora.id, role: null })
  plays([], 'مش المفروض')
  await tick(at + 1000)
  await nap(200)
  const seen = await boss.call('agent.get', { id: a.id })
  assert.deepEqual([seen.stop, (await runs(boss, a.id)).length], ['agent_owner', 0])
  assert.equal(levelFor(a.id, (await page(boss, 'أي')).id), 'none')
  // An administrator can take it over, and it comes back to life with their rights.
  await boss.call('agent.give', { id: a.id, to: boss.id })
  assert.equal((await boss.call('agent.set', { id: a.id, on: true })).stop, null)
  await boss.call('agent.drop', { id: a.id })
})

test('earlier instructions come back, a deleted agent too, and history keeps its name', async () => {
  const p = await boss.call('page.create', { ws: boss.ws, space: shut, title: 'تاريخ' }), a = await make(boss, { job: 'أول', places: [{ k: 'page', id: p.id, level: 'comment' }] })
  await boss.call('agent.set', { id: a.id, job: 'تاني' })
  await boss.call('agent.set', { id: a.id, job: 'تالت' })
  const olds = await boss.call('agent.olds', { id: a.id })
  assert.deepEqual(olds.map((x: any) => x.job), ['أول'], 'changes made together are one version')
  const back = await boss.call('agent.back', { id: a.id, old: olds[0].id })
  assert.deepEqual([back.job, back.on], ['أول', true])
  assert.deepEqual((await boss.call('agent.olds', { id: a.id })).map((x: any) => x.job), ['تالت', 'أول'])
  plays([], 'أنا هنا')
  await boss.call('thread.add', { page: p.id, body: [{ u: a.id, n: 'المتابع' }] })
  await done(boss, a.id)
  await boss.call('agent.drop', { id: a.id })
  assert.equal((await boss.call('boot')).bots.some((x: any) => x.id === a.id), false)
  assert.equal((await boss.call('agent.names', { ids: [a.id] }))[a.id].name, 'المتابع')
  await refused(() => boss.call('agent.get', { id: a.id }), 'agent_gone')
  await refused(() => boss.call('agent.run', { id: a.id }), 'agent_gone')
  assert.deepEqual([(await boss.call('agent.keep', { id: a.id })).on, (await runs(boss, a.id)).length], [false, 1])
  assert.deepEqual((await boss.call('agent.here', { page: p.id })).map((x: any) => [x.id, x.level]), [[a.id, 'comment']])
  await boss.call('share.set', { id: p.id, kind: 'user', sid: sara.id, level: 'edit' })
  assert.deepEqual(await sara.call('agent.here', { page: p.id }), [], 'somebody else\'s agent is told only to those who look after the page')
  await boss.call('agent.drop', { id: a.id })
})

test('a sentence becomes settings, made only of places and columns that person can see', async () => {
  const t = await table(boss, 'طلبات العملاء'), hidden = await boss.call('page.create', { ws: boss.ws, space: shut, title: 'خزنة الإدارة' })
  let sent: Asked | null = null
  answer = (a) => { sent = a; return { json: { name: 'فرز الطلبات', icon: '📥', about: 'بيفرز', job: 'افرز كل طلب', when: [{ kind: 'added', unit: '', time: '', weekdays: [], day: 0, database: t.id, column: '', value: '' }, { kind: 'changed', unit: '', time: '', weekdays: [], day: 0, database: t.id, column: 'الحالة', value: 'عاجل' }, { kind: 'every', unit: 'week', time: '8:00', weekdays: [0, 4], day: 0, database: '', column: '', value: '' }, { kind: 'added', unit: '', time: '', weekdays: [], day: 0, database: hidden.id, column: '', value: '' }], places: [{ id: t.id, level: 'content' }, { id: hidden.id, level: 'edit' }, { id: 'made-up', level: 'view' }], may: ['tell'], missing: '' } } }
  const d = await sara.call('agent.draft', { ws: sara.ws, text: 'فرّز الطلبات الجديدة' })
  assert.deepEqual(d.places, [{ k: 'page', id: t.id, level: 'content' }])
  assert.deepEqual(d.when, [{ k: 'rows', db: t.id, any: 'any', on: [{ k: 'added' }, { k: 'edited', p: t.col('الحالة').id, c: 'in', v: ['o2'] }] }, { k: 'every', unit: 'week', n: 1, days: [0, 4], time: '09:00' }])
  assert.deepEqual([d.name, d.icon, d.may], ['فرز الطلبات', { t: 'emoji', v: '📥' }, ['tell']])
  const told = JSON.stringify(sent!.body.messages)
  assert.ok(told.includes('طلبات العملاء') && !told.includes('خزنة الإدارة'))
  const a = await sara.call('agent.set', { ws: sara.ws, ...d, on: true })
  assert.deepEqual([a.on, a.when.length, a.places[0].title], [true, 2, 'طلبات العملاء'])
  await sara.call('agent.drop', { id: a.id })
  await refused(() => guest.call('agent.draft', { ws: boss.ws, text: 'x' }))
})

test('work that waits is not lost when the app starts again', async () => {
  const { agentBoot } = await import('../server/ai/agents.ts'), db = await import('../server/db.ts'), a = await make(boss)
  db.run('UPDATE agents SET wait=? WHERE id=?', JSON.stringify({ list: [{ c: { k: 'hand', by: boss.id, on: null, s: 'كمّل' }, at: 1 }], rows: {}, at: 0, since: 0 }), a.id)
  db.run('INSERT INTO ai_chats(id,ws,user,title,model,setup,ct,et,agent,cause) VALUES(?,?,?,?,?,?,?,?,?,?)', 'cut-off', boss.ws, boss.id, 'x', 'claude-opus-5-6', 'x', 1, 1, a.id, JSON.stringify({ k: 'every' }))
  const seen = plays([], 'كملت')
  agentBoot()
  await done(boss, a.id, 2)
  assert.match(seen[0].text, /كمّل/)
  assert.equal((await runs(boss, a.id)).find((r: any) => r.id === 'cut-off').end, 'ai_lost')
  await boss.call('agent.drop', { id: a.id })
})
