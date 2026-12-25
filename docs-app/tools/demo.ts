// Fills a fresh copy of the app with made-up pages, people and databases, to try it or show it.
// Run it against a running, empty copy:  node tools/demo.ts http://127.0.0.1:4100 [setup code]
import { B, N, T, cols, table, type J } from '../shared/schema.ts'

const base = (process.argv[2] || 'http://127.0.0.1:4100').replace(/\/$/, '')
const PASS = process.env.DEMO_PASS || 'digitell-demo'

class Who {
  cookie = ''; id = ''; ws = ''
  async post(url: string, body: any = {}) {
    const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: this.cookie, origin: base }, body: JSON.stringify(body) })
    const c = r.headers.getSetCookie().find((x) => x.startsWith('dtd='))
    if (c) this.cookie = c.split(';')[0]
    const j: any = await r.json()
    if (!r.ok) throw new Error(`${url} ${JSON.stringify(body).slice(0, 200)}: ${j.error}`)
    return j
  }
  call(m: string, a: any = {}) { return this.post('/api/m/' + m, a) }
  async start() { const b = await this.call('boot'); this.ws = b.ws.id; this.id = b.me.id; return b }
}
const e = (v: string) => ({ t: 'emoji', v })
const day = (n: number, h = '') => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10) + (h ? 'T' + h : '') }
const at = (id: string, text: string): J => ({ type: 'mention', attrs: { k: 'user', id, text } })
const on = (s: string): J => ({ type: 'mention', attrs: { k: 'date', id: null, text: '', d: { s } } })
const panel = { c: 'gray_background', icon: 'none' }
const link = (id: string): J => ({ type: 'mention', attrs: { k: 'page', id, text: '' } })

const omar = new Who()
await omar.post('/api/setup', { name: 'عمر سالم', email: 'omar@example.com', password: PASS, ws: 'DigiTell', lang: 'ar', code: process.argv[3] })
await omar.start()
const ws = omar.ws
const join = async (name: string, mail: string, role = 'member') => {
  const r = await omar.call('member.invite', { ws, emails: [mail], role })
  const p = new Who()
  await p.post('/api/join', { token: r.sent[0].link.split('/join/')[1], name, password: PASS })
  await p.start()
  return p
}
const shahd = await join('شهد عادل', 'shahd@example.com')
const ziad = await join('زياد أحمد', 'ziad@example.com')
const layla = await join('ليلى عماد', 'layla@example.com')
const adam = await join('آدم إيهاب', 'adam@example.com')
const mai = await join('مي سمير', 'mai@example.com', 'admin')

const space = async (name: string, icon: any, descr: string, members: Who[], kind = 'open') => (await omar.call('space.set', { ws, name, icon, descr, kind, members: members.map((m) => ({ k: 'user', id: m.id, role: 'member' })) })).id as string
const mkt = await space('التسويق', e('📣'), 'خطط الحملات والرسايل وكل اللي بيتبعت للعملاء.', [shahd, ziad, layla, adam, mai])
const tech = await space('التقنية', e('🛠️'), 'الربط والأتمتة والمشاكل اللي بتتحل.', [adam, layla])
const data = await space('الداتا', e('📊'), 'الشرايح والأرقام والتقارير.', [ziad, mai], 'closed')

const page = (o: any) => omar.call('page.create', o).then((p) => p.id as string)
const palm = await page({ space: mkt, title: 'سوق النخيل', icon: e('🌴') })
const naqla = await page({ space: mkt, title: 'نقلة', icon: e('🚚') })

/* ---------- the campaigns page ---------- */
const plan = await page({ parent: palm, title: 'خطة حملات يناير 2027', icon: e('🚀'), cover: { t: 'img', v: '/covers/riyadh.jpg', y: 62 }, opt: { full: true } })
const guide = await page({ parent: palm, title: 'دليل كتابة الرسايل', icon: e('✍️'), blocks: [
  B('p', 'القواعد اللي بنمشي عليها في كل رسالة بتطلع من عندنا. لو عندك مثال أحسن، ضيفه تحت.'),
  N('toc'),
  B('h2', 'قبل ما تكتب'),
  B('number', 'حدد **حاجة واحدة** عايز العميل يعملها.'),
  B('number', 'اعرف الشريحة: جديد، نشط، ولا وقف من فترة؟'),
  B('number', 'شوف آخر رسالة وصلتله، عشان ما نكررش نفس الكلام.', [B('number', 'لو أقل من 24 ساعة، أجّل.'), B('number', 'لو نفس العرض، غيّر الصياغة.')]),
  B('h2', 'العنوان'),
  B('p', 'أقصى حاجة 40 حرف. أول 3 كلمات هما اللي بيبانوا في الإشعار.'),
  table([['بدل', 'اكتب', 'ليه'], ['عرض حصري لفترة محدودة', 'خضارك الأسبوعي بـ 49 ريال', 'رقم واضح أحسن من كلمة عامة'], ['لا تفوّت الفرصة', 'العرض بيخلص الخميس 10 مساءً', 'ميعاد حقيقي'], ['عميلنا العزيز', 'يا {{الاسم}}', 'الاسم بيرفع الفتح']]),
  B('h2', 'النبرة'),
  B('callout', 'اكتب زي ما بتكلم حد تعرفه: جملة قصيرة، ومن غير علامات تعجب كتير.', null, { icon: e('💬') }),
  B('toggle', 'أمثلة اتبعتت وجابت نتيجة', [B('quote', 'سلتك لسه مستنياك. كمّلها قبل 10 ونوصّلها النهارده.'), B('quote', 'رجعنالك المانجو اللي بتحبه. أول 200 طلب بتوصيل مجاني.')], { tog: true }),
  B('h3', 'كود السلة في الرسالة'),
  N('pre', { lang: 'javascript' }, [T("const items = cart.items.slice(0, 2).map((i) => i.name)\nconst more = cart.items.length - items.length\nreturn more > 0 ? `${items.join('، ')} و${more} كمان` : items.join(' و')")]),
] })
const camp = (await omar.call('page.create', {
  parent: plan, kind: 'db', inline: true, block: false, title: 'الحملات',
  props: [
    { id: 'title', type: 'title', name: 'الحملة' },
    { id: 'stat', type: 'status', name: 'المرحلة', opts: [{ id: 'idea', name: 'فكرة', color: 'gray', group: 'todo' }, { id: 'write', name: 'بيتكتب', color: 'blue', group: 'doing' }, { id: 'rev', name: 'مراجعة', color: 'yellow', group: 'doing' }, { id: 'sent', name: 'اتبعتت', color: 'green', group: 'done' }] },
    { id: 'chan', type: 'select', name: 'القناة', opts: [{ id: 'push', name: 'Push', color: 'purple' }, { id: 'mail', name: 'Email', color: 'pink' }, { id: 'sms', name: 'SMS', color: 'green' }, { id: 'inapp', name: 'In-app', color: 'orange' }] },
    { id: 'when', type: 'date', name: 'الإرسال' },
    { id: 'who', type: 'person', name: 'المسؤول' },
    { id: 'seg', type: 'multi', name: 'الشريحة', opts: [{ id: 'new', name: 'جديد', color: 'blue' }, { id: 'act', name: 'نشط', color: 'green' }, { id: 'gone', name: 'وقف 60 يوم', color: 'red' }, { id: 'vip', name: 'VIP', color: 'yellow' }] },
    { id: 'aud', type: 'number', name: 'الجمهور', num: { fmt: 'commas' } },
    { id: 'open', type: 'number', name: 'فتح', num: { fmt: 'percent', show: 'bar', color: 'green', max: 1 } },
    { id: 'orders', type: 'number', name: 'طلبات', num: { fmt: 'commas' } },
    { id: 'rate', type: 'formula', name: 'طلب لكل ألف', formula: { src: 'if(prop("الجمهور") > 0, round(prop("طلبات") / prop("الجمهور") * 1000, 1), empty())' } },
    { id: 'ok', type: 'checkbox', name: 'النص متراجع' },
  ],
  views: [
    { type: 'board', name: 'لوحة', cfg: { group: { p: 'stat' }, shown: ['chan', 'when', 'who'], colorCols: false } },
    { type: 'table', name: 'جدول', cfg: { calc: { aud: 'sum', orders: 'sum', open: 'average', title: 'count_all' }, sorts: [{ p: 'when', d: 'asc' }] } },
    { type: 'calendar', name: 'تقويم', cfg: { dateProp: 'when', shown: ['chan'] } },
    { type: 'timeline', name: 'خط زمني', cfg: { dateProp: 'when', zoom: 'month', shown: ['who'] } },
    { type: 'chart', name: 'رسم بياني', cfg: { chart: { kind: 'column', x: { p: 'chan' }, y: { fn: 'sum', p: 'orders' }, split: { p: 'stat' }, height: 'm', labels: true, grid: 'y', legend: true } } },
    { type: 'gallery', name: 'معرض', cfg: { cover: { from: 'cover', size: 'm' }, shown: ['chan', 'when'] } },
  ],
})).id as string
const M = '2027-01-'
const list: [string, string, string, string, string, Who, string[], number, number, number, boolean][] = [
  ['👋', 'رسالة ترحيب للعملاء الجدد', 'idea', 'mail', '11', layla, ['new'], 4200, 0, 0, false], ['⭐', 'تقييم الطلب بعد التوصيل', 'idea', 'inapp', '14', adam, ['act'], 18500, 0, 0, false], ['🎂', 'هدية يوم الميلاد', 'idea', 'push', '18', shahd, ['vip'], 900, 0, 0, false], ['🥛', 'اشتراك الألبان الأسبوعي', 'idea', 'push', '20', ziad, ['act'], 7600, 0, 0, false], ['📦', 'منتجات وصلت من جديد', 'idea', 'mail', '22', layla, ['act', 'vip'], 21000, 0, 0, false], ['🎟️', 'كود خصم لأول طلب', 'idea', 'sms', '25', adam, ['new'], 5100, 0, 0, false],
  ['🔁', 'رجوع العملاء اللي وقفوا 60 يوم', 'write', 'push', '04', shahd, ['gone'], 12000, 0, 0, true], ['💸', 'عروض يوم الراتب', 'write', 'push', '27', adam, ['act'], 34000, 0, 0, false], ['🍲', 'وصفات الأسبوع', 'write', 'mail', '08', layla, ['act'], 15800, 0, 0, false], ['📍', 'فرع جديد في حي الياسمين', 'write', 'inapp', '12', ziad, ['act'], 3400, 0, 0, false],
  ['🛒', 'تذكير السلة، النسخة التانية', 'rev', 'push', '05', omar, ['act'], 8800, 0, 0, true], ['🌙', 'تجهيزات رمضان المبكرة', 'rev', 'sms', '29', shahd, ['vip'], 2600, 0, 0, true],
  ['🥬', 'عرض آخر الأسبوع للخضار والفاكهة', 'sent', 'sms', '01', ziad, ['act'], 26000, 0.41, 1180, true], ['🚚', 'تذكير مواعيد التوصيل', 'sent', 'push', '02', shahd, ['act'], 31000, 0.52, 640, true], ['🧺', 'سلة الإفطار بـ 39 ريال', 'sent', 'push', '03', adam, ['act', 'vip'], 22400, 0.36, 910, true], ['☕', 'قهوة الصباح مجاناً مع أول طلب', 'sent', 'inapp', '03', layla, ['new'], 3900, 0.61, 205, true], ['🍓', 'موسم الفراولة', 'sent', 'mail', '02', layla, ['act'], 14200, 0.28, 330, true], ['🧾', 'فاتورتك الشهرية جاهزة', 'sent', 'mail', '01', ziad, ['act'], 19800, 0.47, 120, true], ['🏷️', 'تخفيضات نهاية السنة', 'sent', 'push', '01', omar, ['act', 'gone'], 41000, 0.33, 1620, true], ['📲', 'حدّث التطبيق', 'sent', 'inapp', '02', adam, ['act'], 9700, 0.58, 0, true], ['🥩', 'لحوم طازة لحد بابك', 'sent', 'sms', '03', shahd, ['vip'], 1900, 0.44, 160, true],
]
const covers = ['paper', 'dunes', 'beach', 'nile', 'workspace', 'cairo', 'desert', 'fog', 'notebook', 'valley', 'desk', 'office']
await omar.call('row.add', { db: camp, rows: list.map(([i, title, stat, chan, d, w, seg, aud, open, orders, ok], n) => ({ title, icon: e(i), cover: { t: 'img', v: `/covers/${covers[n % covers.length]}.jpg`, y: 50 }, props: { stat, chan, when: { s: M + d, ...(n % 3 === 0 ? { e: M + String(+d + 2).padStart(2, '0') } : {}) }, who: [w.id], seg, aud, ...(open ? { open, orders } : {}), ok }, blocks: n % 4 === 0 ? [B('h3', 'النص'), B('p', `${title}. اضغط هنا وكمّل طلبك.`), B('todo', 'مراجعة الإملاء', null, { chk: ok }), B('todo', 'تجربة اللينك على iPhone وAndroid')] : [] })) })

const segs = await page({ parent: palm, kind: 'db', title: 'جدول الشرايح والأسماء', icon: e('🧩'), props: [{ id: 'title', type: 'title', name: 'الشريحة' }, { id: 'n', type: 'number', name: 'العدد', num: { fmt: 'commas' } }, { id: 'def', type: 'text', name: 'التعريف' }, { id: 'upd', type: 'edited_time', name: 'آخر تعديل' }] })
await omar.call('row.add', { db: segs, rows: [['عميل جديد', 4200, 'أول طلب خلال آخر 14 يوم'], ['نشط', 41000, 'طلب واحد على الأقل خلال 30 يوم'], ['وقف 60 يوم', 12000, 'آخر طلب من 60 لحد 120 يوم'], ['VIP', 2600, 'أكتر من 8 طلبات في 90 يوم'], ['سلة متسابة', 8800, 'ساب السلة أكتر من ساعة']].map(([title, n, def]) => ({ title, props: { n, def } })) })
const rec = await page({ parent: palm, title: 'تسجيل اجتماع التخطيط', icon: e('🎙️'), blocks: [B('p', [at(shahd.id, 'شهد عادل'), T(' كتبت النقط دي من التسجيل.')]), B('bullet', 'نبدأ بالعملاء اللي وقفوا، عشان دول أسهل ناس ترجع.'), B('bullet', 'ميزانية الـ SMS تفضل زي ديسمبر.'), B('todo', [T('نأكد مواعيد يوم الراتب '), on(M + '20')])] })
await omar.call('page.append', { id: plan, blocks: [
  B('callout', [T('الهدف: نرجّع '), T('12 ألف عميل', 'b'), T(' ما طلبوش من 60 يوم، ونزوّد الطلبات في الأسبوع الأول 8٪. المتابعة كل يوم أحد مع '), at(mai.id, 'مي سمير')], null, { icon: e('🎯') }),
  cols([B('callout', '', [B('h3', 'قبل الإطلاق'), B('todo', 'مراجعة نصوص الرسايل العربي والإنجليزي', null, { chk: true }), B('todo', 'تأكيد الشرايح مع فريق الداتا', null, { chk: true }), B('todo', 'تجربة الرسالة على 5 أجهزة')], panel)], [B('callout', '', [B('h3', 'روابط مهمة'), N('page', { pid: guide, link: true }), N('page', { pid: segs, link: true }), N('page', { pid: rec, link: true })], panel)]),
  N('db', { db: camp }),
] })

/* ---------- the rest of the workspace ---------- */
const tasks = await page({ space: tech, kind: 'db', title: 'مهام التقنية', icon: e('✅'), props: [
  { id: 'title', type: 'title', name: 'المهمة' }, { id: 'st', type: 'status', name: 'الحالة', opts: [{ id: 'a', name: 'لسه', color: 'gray', group: 'todo' }, { id: 'b', name: 'شغالين', color: 'blue', group: 'doing' }, { id: 'c', name: 'خلصت', color: 'green', group: 'done' }] },
  { id: 'due', type: 'date', name: 'التسليم' }, { id: 'who', type: 'person', name: 'المسؤول' }, { id: 'pr', type: 'select', name: 'الأهمية', opts: [{ id: 'h', name: 'عالية', color: 'red' }, { id: 'm', name: 'متوسطة', color: 'yellow' }, { id: 'l', name: 'عادية', color: 'gray' }] }, { id: 'est', type: 'number', name: 'ساعات' }, { id: 'camp', type: 'relation', name: 'الحملة', relation: { db: camp } },
], views: [{ type: 'table', name: 'الكل', cfg: { group: { p: 'st' }, calc: { est: 'sum' } } }, { type: 'timeline', name: 'الخطة', cfg: { dateProp: 'due', zoom: 'week' } }, { type: 'list', name: 'بتاعتي', cfg: { filter: { op: 'and', items: [{ p: 'who', c: 'in', v: ['me'] }] } } }] })
await omar.call('db.feature', { id: tasks, k: 'sub' })
await omar.call('db.feature', { id: tasks, k: 'dep' })
const tl = await omar.call('row.add', { db: tasks, rows: ([['ربط استبيان التقييم بالتطبيق', 'b', 0, 4, adam, 'h', 12], ['تجهيز بيئة تجربة للرسايل', 'c', -5, -1, layla, 'm', 6], ['مراجعة صلاحيات الـ API', 'b', 2, 3, omar, 'h', 4], ['تقليل وقت تحميل الصفحة الرئيسية', 'a', 5, 11, adam, 'm', 20], ['نقل السجلات القديمة', 'a', 8, 14, layla, 'l', 16], ['تنبيه لما الإرسال يقف', 'a', 3, 6, omar, 'h', 5], ['توثيق خطوات النشر', 'a', 12, 13, omar, 'l', 3]] as [string, string, number, number, Who, string, number][]).map(([title, st, a, b, w, pr, est]) => ({ title, props: { st, due: { s: day(a), e: day(b) }, who: [w.id], pr, est } })) })
const tdb = await omar.call('db.open', { id: tasks })
const { sub, dep } = tdb.db.settings
await omar.call('row.set', { rows: [{ id: tl[3].id, props: { [dep.blockedBy]: [tl[0].id] } }, { id: tl[4].id, props: { [dep.blockedBy]: [tl[3].id] } }, { id: tl[2].id, props: { [sub.parent]: [tl[0].id] } }, { id: tl[5].id, props: { [sub.parent]: [tl[0].id] } }] })

const hand = await page({ space: mkt, title: 'دليل الشغل', icon: e('📚'), cover: { t: 'img', v: '/covers/office.jpg', y: 50 }, blocks: [
  B('p', 'كل حاجة محتاج تعرفها عن شغلنا في مكان واحد. لو حاجة ناقصة، اكتبها.'),
  cols([B('h3', 'أول أسبوع'), B('todo', 'استلم حساباتك'), B('todo', 'اقعد مع مديرك نص ساعة'), B('todo', [T('اقرا '), link(guide)])], [B('h3', 'بنشتغل إزاي'), B('bullet', 'المهام على DigiTell Tasks'), B('bullet', 'الملفات والقرارات هنا'), B('bullet', 'المستعجل بالتليفون')]),
  B('h2', 'أسئلة بتتكرر'), B('toggle', 'آخد أجازة إزاي؟', [B('p', 'اكتب لمديرك قبلها بأسبوع، وحط التاريخ في تقويم الفريق.')]), B('toggle', 'مين يوافق على الرسايل؟', [B('p', [at(mai.id, 'مي سمير'), T(' بتراجع النص، و'), at(shahd.id, 'شهد عادل'), T(' بتراجع الشريحة.')])]), B('toggle', 'فين ملفات الهوية؟', [B('p', 'في صفحة الهوية، وفيها الألوان والخطوط واللوجو بكل المقاسات.')]),
] })
await omar.call('page.verify', { id: hand, on: true, days: 90 })
const meet = await page({ space: mkt, title: 'اجتماع الإدارة', icon: e('🗓️'), blocks: [B('h2', [T('محضر '), on(day(0))]), B('p', [T('الحضور: '), at(omar.id, 'عمر سالم'), T('، '), at(mai.id, 'مي سمير'), T('، '), at(ziad.id, 'زياد أحمد')]), B('h3', 'اتفقنا على'), B('bullet', 'نبدأ خطة يناير يوم 1، ونراجع الأرقام كل أحد.'), B('bullet', 'التقرير الشهري يتبعت قبل يوم 5.'), B('h3', 'خطوات جاية'), B('todo', [at(ziad.id, 'زياد أحمد'), T(' يجهز أرقام ديسمبر '), on(day(3))]), B('todo', [at(shahd.id, 'شهد عادل'), T(' تبعت نصوص أول أسبوع '), on(day(1))])] })
const notes = await page({ ws, title: 'ملاحظات سريعة', icon: e('📝'), blocks: [B('p', 'فكرة: نجرّب رسالة صوتية قصيرة بدل النص في حملة الرجوع.'), B('todo', 'أراجع عقد مزود الـ SMS'), B('todo', 'أكلم فرع الياسمين')] })
await page({ ws, title: 'أفكار يناير', icon: e('💡') })
await page({ space: data, title: 'أرقام ديسمبر', icon: e('📈'), blocks: [B('p', 'الأرقام النهائية بعد إقفال الشهر.'), table([['المؤشر', 'نوفمبر', 'ديسمبر'], ['الطلبات', '38,420', '44,910'], ['متوسط السلة', '112 ريال', '118 ريال'], ['معدل الفتح', '34٪', '39٪']])] })
await page({ parent: naqla, title: 'تقرير نقلة الشهري', icon: e('📑') })

await omar.call('page.fav', { id: plan, on: true })
await omar.call('page.fav', { id: hand, on: true })
const doc = await shahd.call('page.open', { id: plan })
const t = await shahd.call('thread.add', { page: plan, body: ['الجمهور هنا بعد شيل اللي طلبوا امبارح؟'] })
await ziad.call('comment.add', { thread: t.id, body: ['أيوه، الرقم متحدث الصبح.'] })
await shahd.call('page.append', { id: meet, blocks: [B('p', [at(omar.id, 'عمر سالم'), T(' محتاجين موافقتك على ميزانية الـ SMS.')])] })
console.log(JSON.stringify({ ws, plan, guide, camp, tasks, hand, meet, notes, segs, users: { omar: 'omar@example.com', pass: PASS }, crumbs: doc.crumbs.length }))
