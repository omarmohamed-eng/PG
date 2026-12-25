// Every ready-made template is built for real, in both languages, and looked over for anything that points at nothing.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { boot, invited, Person, refused } from './kit.ts'

const app = await boot(4361)
const { B, docText, walkDoc } = await import('../shared/schema.ts')
const { CONDS, kindOf } = await import('../shared/engine.ts')
const { compile } = await import('../shared/formula.ts')
const { readDoc, writeDoc } = await import('../server/docs.ts')
const { pages, dbs, views, below, kids, wss } = await import('../server/store.ts')
const { openDb } = await import('../server/data.ts')
const { TPLS } = await import('../server/templates/index.ts')
const { CATS } = await import('../server/templates/kit.ts')
after(() => app.done())
const me = new Person(app.base)
await me.post('/api/setup', { name: 'Dana Reyes', email: 'dana@example.com', password: 'password1', ws: 'Test' })
await me.start()
const pal = await invited(me, 'Sami')
const said: string[] = [], warn = console.warn
console.warn = (...a: any[]) => { if (a[0] === 'template') said.push(a.join(' ')); else warn(...a) }

const leaves = (g: any): any[] => (!g ? [] : g.items ? g.items.flatMap(leaves) : [g])
/** What in a database or its views points at something that is not there. */
function faults(db: any): string[] {
  const out: string[] = [], has = (id: any) => db.props.find((p: any) => p.id === id), need = (id: any, at: string) => { if (id && !has(id)) out.push(`${at}: no column ${id}`) }
  const rule = (f: any, at: string) => {
    const p = has(f.p)
    if (!p) { out.push(`${at}: no column ${f.p}`); return }
    const kinds = p.type === 'formula' || p.type === 'rollup' ? Object.values(CONDS).flat() : CONDS[kindOf(p)]
    if (!kinds.includes(f.c)) out.push(`${at}: ${p.type} has no rule "${f.c}"`)
    if (p.opts && Array.isArray(f.v)) for (const v of f.v) if (!p.opts.some((o: any) => o.id === v) && !/^g:(todo|doing|done)$/.test(v)) out.push(`${at}: no option ${v} in ${p.name}`)
  }
  const acts = (l: any[], at: string) => { for (const a of l || []) { const far = a.db ? dbs.get(a.db) : db; if (!far) { out.push(`${at}: step to a missing database`); continue } for (const v of a.vals || (a.p ? [a] : [])) if (!far.props.some((p: any) => p.id === v.p)) out.push(`${at}: step sets a missing column ${v.p}`) } }
  for (const p of db.props) {
    if (p.type === 'formula') { try { compile(p.formula.src) } catch (e: any) { out.push(`${p.name}: ${e.message}`) } }
    if (p.type === 'relation') { const far = dbs.get(p.relation.db); if (!far) out.push(`${p.name}: joined to nothing`); else if (p.relation.back && !far.props.some((x: any) => x.id === p.relation.back)) out.push(`${p.name}: no way back`) }
    if (p.type === 'rollup') { const far = dbs.get(has(p.rollup.rel)?.relation?.db); if (!far?.props.some((x: any) => x.id === p.rollup.prop)) out.push(`${p.name}: sums up nothing`) }
    if (p.type === 'button') acts(p.button.actions, p.name)
  }
  for (const v of [...views.values()].filter((x: any) => x.db === db.id)) {
    const c: any = v.cfg, at = `${v.name || v.type}`
    for (const f of [...leaves(c.filter), ...(c.quick || []), ...(c.colors || []).map((x: any) => x.f)]) rule(f, at)
    for (const s of c.sorts || []) need(s.p, at)
    for (const id of [...(c.order || []), ...(c.hidden || []), ...(c.shown || []), ...Object.keys(c.widths || {}), ...Object.keys(c.calc || {})]) need(id, at)
    for (const id of [c.group?.p, c.sub?.p, c.dateProp, c.endProp, c.place, c.groupCalc?.p, c.chart?.x?.p, c.chart?.y?.p, c.chart?.split?.p]) need(id, at)
    for (const q of c.form?.qs || []) { need(q.p, at + ' form'); for (const f of leaves(q.when)) rule(f, at + ' form') }
    for (const r of c.dash?.rows || []) for (const i of r.items) if (!views.has(i.view)) out.push(`${at}: shows a missing view`)
  }
  return out
}

for (const lang of ['ar', 'en'] as const) test(`every template builds whole in ${lang}`, async () => {
  for (const t of TPLS) {
    const p = await me.call('tpl.use', { key: t.key, lang, to: { ws: me.ws } }), at = `${t.key} ${lang}`
    assert.equal(p.title, t.name[lang === 'ar' ? 0 : 1], at)
    assert.ok(p.icon && p.cover, at + ' has a face')
    const all = [p.id, ...below(p.id)].map((id: any) => pages.get(typeof id === 'string' ? id : id.id)!), bad: string[] = []
    for (const x of all) {
      if (x.kind === 'db') {
        const d = dbs.get(x.id)!
        bad.push(...faults(d).map((f) => `${x.title} › ${f}`))
        const seen = JSON.stringify(openDb(x.id, me.id))
        if (/"k":"err"/.test(seen)) bad.push(`${x.title}: a formula gives an error`)
      } else walkDoc(readDoc(x.id), (n: any) => {
        if (n.type === 'db' && !dbs.has(n.attrs.db)) bad.push('shows a missing database')
        if (n.type === 'page' && !pages.has(n.attrs.pid)) bad.push('links to a missing page')
        if (n.type === 'button') for (const a of n.attrs.acts) { const far = a.db && dbs.get(a.db); if (a.db && !far) bad.push('a button adds to a missing database'); for (const v of a.vals || []) if (!far?.props.some((q: any) => q.id === v.p)) bad.push('a button fills a missing column ' + v.p) }
      })
      // Words of the other language would mean a line was not translated.
      if (lang === 'en' && /[\u0600-\u06ff]/.test(x.title + docText(readDoc(x.id)))) bad.push(`${x.title}: Arabic left in the English one`)
    }
    if (lang === 'en') for (const x of all) if (x.kind === 'db' && /[\u0600-\u06ff]/.test(JSON.stringify([dbs.get(x.id)!.props, [...views.values()].filter((v: any) => v.db === x.id)]))) bad.push(`${x.title}: Arabic left in its columns or views`)
    assert.deepEqual(bad, [], at)
  }
  assert.deepEqual(said, [], 'nothing was lost on the way')
})

test('the check itself notices what is wrong', async () => {
  const p = await me.call('tpl.use', { key: 'okr', lang: 'en', to: { ws: me.ws } }), d = structuredClone(dbs.get(kids(p.id).find((x: any) => x.title === 'Key results')!.id)!)
  assert.deepEqual(faults(d), [])
  d.props = d.props.filter((x: any) => x.id !== 'feel').map((x: any) => (x.type === 'formula' ? { ...x, formula: { src: 'round(' } } : x))
  assert.ok(faults(d).length >= 2)
})

test('the list says what is inside, and every category is used', async () => {
  const l = await me.call('tpl.list', { ws: me.ws })
  assert.equal(l.list.length, 20)
  assert.deepEqual([...new Set(l.list.map((t: any) => t.cat))].sort(), Object.keys(CATS).sort())
  for (const t of l.list) { assert.equal(t.has.length, 4, t.key); assert.ok(t.n.tables >= 1, t.key) }
})

test('without samples the tables come empty, but steps that are part of the template stay', async () => {
  const crm = await me.call('tpl.use', { key: 'crm', lang: 'en', samples: false, to: { ws: me.ws } })
  const tables = kids(crm.id).filter((x: any) => x.kind === 'db')
  assert.equal(tables.length, 3)
  for (const x of tables) assert.equal(kids(x.id).length, 0, x.title)
  const start = await me.call('tpl.use', { key: 'newhire', lang: 'en', samples: false, to: { ws: me.ws } })
  assert.equal(kids(kids(start.id).find((x: any) => x.title === 'Steps')!.id).length, 10)
})

test('a template can fill an empty page, and never one with something in it', async () => {
  const home = await me.call('page.create', { ws: me.ws, title: 'Home' })
  const a = await me.call('page.create', { parent: home.id, title: '' })
  const p = await me.call('tpl.use', { key: 'okr', lang: 'en', into: a.id })
  assert.ok(!pages.has(a.id) || pages.get(a.id)!.trashed, 'the empty page is gone')
  assert.equal(p.parent, home.id)
  let link = ''
  walkDoc(readDoc(home.id), (n: any) => { if (n.type === 'page') link += n.attrs.pid + ' ' })
  assert.equal(link.trim(), p.id, 'its place in the page above points at the new one')
  await refused(() => me.call('tpl.use', { key: 'okr', lang: 'en', into: p.id }), 'not_empty')
  const theirs = await pal.call('page.create', { ws: me.ws, title: '' })
  await refused(() => me.call('tpl.use', { key: 'okr', lang: 'en', into: theirs.id }))
})

test('the people in the samples are the reader, or nobody', async () => {
  const p = await me.call('tpl.use', { key: 'projects', lang: 'en', to: { ws: me.ws } })
  const seen = new Set<string>()
  for (const x of kids(p.id).filter((q: any) => q.kind === 'db')) { const who = dbs.get(x.id)!.props.filter((q: any) => q.type === 'person').map((q: any) => q.id); for (const r of kids(x.id)) for (const w of who) for (const u of (r.props?.[w] as string[]) || []) seen.add(u) }
  assert.deepEqual([...seen], [me.id])
})

test('its rules come along and work', async () => {
  const p = await me.call('tpl.use', { key: 'bugs', lang: 'en', to: { ws: me.ws } }), db = kids(p.id).find((x: any) => x.kind === 'db')!
  const l = await me.call('auto.list', { db: db.id })
  assert.equal((l.list || l).length, 1)
})

test('a page to look through is shared with nobody by name, and made again only when it changes', async () => {
  const a = await me.call('tpl.show', { key: 'crm', lang: 'en' }), b = await pal.call('tpl.show', { key: 'crm', lang: 'en' })
  assert.equal(a.id, b.id)
  const r = await fetch(`${app.base}/s/${a.id}`), html = await r.text()
  assert.equal(r.status, 200)
  assert.ok(html.includes('Sales pipeline'))
  assert.ok(!html.includes('dana@example.com'))
  assert.ok(!JSON.stringify(await me.call('boot')).includes(a.id), 'it is not in anyone\'s list of pages')
  assert.ok([...wss.values()].filter((w: any) => w.id.startsWith('tplshelf')).length >= 1)
  assert.ok(!JSON.stringify(await me.call('boot')).includes('tplshelf'), 'nor is its workspace')
})

test('the team keeps a page as its own template', async () => {
  const src = await me.call('page.create', { ws: me.ws, title: 'Launch checklist', icon: { t: 'emoji', v: '🚀' } })
  writeDoc(src.id, { type: 'doc', content: [B('todo', 'Tell the team')] }, me.id); pages.get(src.id)!.empty = false
  await refused(() => me.call('tpl.use', { page: src.id, to: { ws: me.ws } }), 'not_found')
  await refused(() => pal.call('tpl.keep', { id: src.id }))
  await me.call('tpl.keep', { id: src.id, text: 'For any launch' })
  assert.equal((await me.call('tpl.list', { ws: me.ws })).team.find((x: any) => x.id === src.id).text, 'For any launch')
  assert.ok(!(await pal.call('tpl.list', { ws: me.ws })).team.length, 'a private page is not offered to others')
  await me.call('share.set', { id: src.id, kind: 'user', sid: pal.id, level: 'view' })
  const his = (await pal.call('tpl.list', { ws: me.ws })).team
  assert.equal(his.length, 1); assert.equal(his[0].may, false)
  const copy = await pal.call('tpl.use', { page: src.id, to: { ws: me.ws } })
  assert.equal(copy.title, 'Launch checklist')
  assert.ok(docText(readDoc(copy.id)).includes('Tell the team'))
  assert.ok(!pages.get(copy.id)!.opt.template, 'a copy is a plain page')
  await me.call('tpl.keep', { id: src.id, on: false })
  assert.equal((await me.call('tpl.list', { ws: me.ws })).team.length, 0)
})
