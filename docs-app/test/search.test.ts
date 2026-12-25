import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { boot, invited, nap, Person } from './kit.ts'
import { B } from '../shared/schema.ts'
import { fold } from '../shared/engine.ts'
import { slips, stem } from '../shared/seek.ts'

let app: Awaited<ReturnType<typeof boot>>, me: Person, dana: Person
const made: Record<string, string> = {}
const page = async (title: string, text = '', o: any = {}) => { const p = await me.call('page.create', { ws: me.ws, title, blocks: text ? [B('p', text)] : undefined, ...o }); made[title] = p.id; return p.id as string }
const list = async (q: string, o: any = {}, who = me): Promise<any[]> => (await who.call('search', { ws: me.ws, q, ...o })).list
const names = async (q: string, o: any = {}, who = me) => (await list(q, o, who)).map((x) => x.title)
before(async () => {
  app = await boot(4405)
  me = new Person(app.base)
  await me.post('/api/setup', { name: 'Omar', email: 'omar@example.com', password: 'password1', ws: 'Team', lang: 'ar' })
  await me.start()
  dana = await invited(me, 'Dana')
  const space = (await me.call('boot')).spaces[0].id
  await page('دليل كتابة الرسايل', 'راجعوا الحملات مع العملاء قبل الإرسال.', { space }); await page('رسايل الترحيب', 'أول رسالة توصل.', { space }); await page('تقرير ٢٠٢٧', 'أرقام السنة.', { space })
  await page('خطة إطلاق التطبيق', 'المواعيد والمسؤولين.', { space }); await page('ميزانية المرتبات', 'أرقام سرية.')
  await nap(50)
})
after(() => app.done())

test('a word with and without its article is one word', () => {
  const f = (s: string) => stem(fold(s))
  assert.deepEqual(['الرسايل', 'والرسايل', 'بالرسايل', 'للرسايل', 'وللرسايل', 'فالرسايل', 'كالرسايل', 'رسايل'].map(f), Array(8).fill('رسايل'))
  // Too little would be left, or it is no article.
  assert.deepEqual(['ال', 'الم', 'لا', 'لله', 'alarm', '2027'].map(f), ['ال', 'الم', 'لا', 'لله', 'alarm', '2027'])
  // These begin with the same letters by themselves. What is left of them would be another word, and a very common one.
  for (const w of ['والدة', 'والدي', 'والدين', 'عالمي', 'عالمية', 'الآن', 'والله', 'اللي', 'الذي']) assert.equal(f(w), fold(w))
})
test('how many slips lie between two words', () => {
  assert.deepEqual([slips('حملات', 'حملات'), slips('حملت', 'حملات'), slips('حمالت', 'حملات'), slips('budgte', 'budget'), slips('خطة', 'رسايل') > 2], [0, 1, 1, 1, true])
  // Somebody may still be typing.
  assert.equal(slips('اجتمعا', 'اجتماعات', true), 1)
})
test('Arabic is found with and without the article, in titles and text', async () => {
  for (const q of ['رسايل', 'الرسايل', 'للرسايل']) assert.deepEqual((await names(q)).sort(), ['دليل كتابة الرسايل', 'رسايل الترحيب'].sort(), q)
  for (const q of ['حملات', 'عملاء', 'للعملاء', 'بالحملات']) assert.deepEqual(await names(q), ['دليل كتابة الرسايل'], q)
  assert.equal((await names('الرسايل', { titles: true, plain: true })).length, 2)
  assert.equal((await names('رسايل'))[0], 'رسايل الترحيب', 'a title that begins with it comes first')
})
test('the few words around a match mark it with its article', async () => {
  const x = (await list('حملات'))[0]
  assert.match(x.snip, /\u0001الحملات\u0002/)
  assert.match((await list('الارسال'))[0].snip, /\u0001الإرسال\u0002/)
})
test('digits are the same in both ways of writing them', async () => { for (const q of ['2027', '٢٠٢٧', '۲۰۲۷']) assert.deepEqual(await names(q), ['تقرير ٢٠٢٧'], q) })
test('when no page has every word, the closest ones come, and say so', async () => {
  const l = await list('خطة إطلاق الموقع الجديد')
  assert.equal(l[0].title, 'خطة إطلاق التطبيق'); assert.ok(l.every((x) => x.near))
  assert.ok(!(await list('خطة إطلاق')).some((x) => x.near))
  assert.deepEqual(await list('زرافات وفيلة'), [])
  assert.deepEqual(await list('خطة إطلاق الموقع', { plain: true }), [], 'a small list to pick from stays exact')
})
test('a slip of the finger is forgiven when nothing else fits', async () => {
  assert.deepEqual([(await names('ترحبي'))[0], (await names('الميزانيه المرتبت'))[0], (await names('تطبق'))[0]], ['رسايل الترحيب', 'ميزانية المرتبات', 'خطة إطلاق التطبيق'])
  assert.ok((await list('ترحبي')).every((x) => x.near))
})
test('the closest ones are only pages that this person may open', async () => {
  assert.deepEqual(await names('ميزانية', {}, dana), []); assert.deepEqual(await names('ميزانيه المرتبت', {}, dana), []); assert.deepEqual(await names('ميزانية الفريق كله', {}, dana), [])
})
test('a word that stands only in closed pages is as good as unknown', async () => {
  await page('كلمات غريبة', 'تطبيك'); await nap(50)
  assert.deepEqual((await list('تطبيك')).map((x) => [x.title, !!x.near]), [['كلمات غريبة', false]])
  const hers = await list('تطبيك', {}, dana)
  assert.deepEqual([hers[0]?.title, hers[0]?.near], ['خطة إطلاق التطبيق', true])
})
test('a connected program and the assistant are told when nothing fits exactly', async () => {
  const { token } = await me.call('token.new', { ws: me.ws, name: 'search', scope: 'read' })
  const ask = async (query: string) => (await (await fetch(app.base + '/v1/search?query=' + encodeURIComponent(query), { headers: { authorization: 'Bearer ' + token } })).json()) as any
  const far = await ask('خطة إطلاق الموقع الجديد'), exact = await ask('خطة إطلاق')
  assert.equal(far.results[0].title, 'خطة إطلاق التطبيق'); assert.match(far.note, /closest/); assert.equal(exact.note, undefined)
})
