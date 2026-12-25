import { all, B, C, card, chart, cols, count, dash, fold, h2, h3, is, li, line, N, say, T, table, tip, todo, view, type Tpl } from './kit.ts'

const crm: Tpl = {
  key: 'crm', cat: 'clients', icon: '🤝', cover: 'riyadh2:55', opt: { full: true },
  name: ['متابعة المبيعات', 'Sales pipeline'],
  text: ['الشركات والناس والصفقات متوصلين ببعض، مع قيمة كل مرحلة واللي محتاج متابعة النهارده.', 'Companies, people and deals joined up, with the value of each stage and who needs a follow-up today.'],
  has: [['لوحة صفقات بمجموع كل مرحلة', 'A deal board with totals per stage'], ['القيمة المتوقعة بتتحسب', 'Expected value worked out'], ['قايمة متابعات النهارده', 'Today’s follow-ups'], ['سجل كلام مع كل عميل', 'A log of talks with each customer']],
  make: (t) => {
    const { _ } = t, val = _('القيمة', 'Value'), odds = _('الاحتمال', 'Chance')
    const cos = t.db('cos', _('الشركات', 'Companies'), {
      icon: '🏢',
      props: [
        C.title(_('الشركة', 'Company')), C.sel('kind', _('النشاط', 'Industry'), [['shop', _('تجارة', 'Retail'), 'orange'], ['food', _('مطاعم', 'Food'), 'green'], ['health', _('صحة', 'Health'), 'blue'], ['move', _('توصيل', 'Logistics'), 'brown']]), C.sel('size', _('الحجم', 'Size'), [['s', _('صغيرة', 'Small'), 'gray'], ['m', _('متوسطة', 'Medium'), 'yellow'], ['l', _('كبيرة', 'Large'), 'purple']]),
        C.url('web', _('الموقع', 'Website')), C.rel('deals', _('الصفقات', 'Deals'), 'deals', { back: 'co' }), C.rel('people', _('الناس', 'People'), 'people', { back: 'co' }), C.roll('sum', _('إجمالي الصفقات', 'Deals total'), 'deals', 'val', 'sum'),
      ],
      views: [view('table', _('جدول', 'Table'), { calc: { title: 'count_all', sum: 'sum' } }), view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['kind', 'size', 'sum'] })],
      rows: [[_('سوق الواحة', 'Oasis Market'), { kind: 'shop', size: 'l', web: 'https://example.com' }, { icon: '🏬' }], [_('مطاعم زيتون', 'Olive Kitchens'), { kind: 'food', size: 'm' }, { icon: '🫒' }], [_('عيادات نبض', 'Pulse Clinics'), { kind: 'health', size: 'm' }, { icon: '🩺' }], [_('طريق للتوصيل', 'Tareeq Delivery'), { kind: 'move', size: 's' }, { icon: '🚚' }]],
    })
    const deals = t.db('deals', _('الصفقات', 'Deals'), {
      icon: '💼',
      props: [
        C.title(_('الصفقة', 'Deal')), C.stage('st', _('المرحلة', 'Stage'), [['new', _('أول كلام', 'First contact'), 'gray', 'todo'], ['meet', _('اجتماع', 'Meeting'), 'blue', 'doing'], ['offer', _('عرض سعر', 'Proposal'), 'purple', 'doing'], ['talk', _('تفاوض', 'Negotiation'), 'yellow', 'doing'], ['won', _('كسبناها', 'Won'), 'green', 'done'], ['lost', _('ماكملتش', 'Lost'), 'red', 'done']]),
        C.rel('co', _('الشركة', 'Company'), 'cos', { back: 'deals', one: true }), C.num('val', val, 'sar'), C.num('odds', odds, 'percent'), C.calc('exp', _('المتوقع', 'Expected'), `round(prop("${val}") * prop("${odds}"))`, { fmt: 'sar' }),
        C.date('next', _('المتابعة الجاية', 'Next follow-up')), C.date('close', _('الإغلاق المتوقع', 'Expected close')), C.who('who', _('المسؤول', 'Owner')), C.sel('src', _('جت منين', 'Source'), [['ref', _('ترشيح', 'Referral'), 'green'], ['web', _('الموقع', 'Website'), 'blue'], ['event', _('معرض', 'Event'), 'orange'], ['call', _('تواصلنا إحنا', 'Outreach'), 'gray']]),
      ],
      views: [
        view('board', _('لوحة الصفقات', 'Deal board'), { group: { p: 'st' }, groupCalc: { p: 'val', fn: 'sum' }, shown: ['co', 'val', 'next', 'who'] }),
        view('table', _('متابعات قريبة', 'Follow up soon'), { filter: all(is('st', 'not_in', ['g:done']), is('next', 'on_before', 'week_later')), sorts: [{ p: 'next', d: 'asc' }], order: ['title', 'next', 'st', 'co', 'val', 'who'], hidden: ['odds', 'exp', 'close', 'src'], colors: [{ f: is('next', 'before', 'today'), color: 'red', on: 'prop' }] }),
        view('table', _('كل الصفقات', 'All deals'), { sorts: [{ p: 'val', d: 'desc' }], calc: { title: 'count_all', val: 'sum', exp: 'sum' } }),
        view('timeline', _('الإغلاق المتوقع', 'Closing dates'), { dateProp: 'close', zoom: 'month', shown: ['val'], hidden: ['odds', 'exp', 'src', 'next', 'who', 'co'] }),
      ],
      rows: [
        [_('إدارة رسايل سنة 2027', 'Messaging for 2027'), { st: 'talk', co: 0, val: 180000, odds: 0.7, next: 1, close: 14, who: 0, src: 'ref' }, { body: [h3(_('آخر كلام', 'Last talk')), li([t.date(-2), T(_(' عايزين يبدأوا بعد رمضان، ومحتاجين مثال لتقرير.', ' They want to start after Ramadan and asked for a sample report.'))]), h3(_('مين بيقرر؟', 'Who decides?')), say(_('مدير التسويق، والموافقة النهائية عند المدير العام.', 'The marketing manager, with final approval from the general manager.'))] }],
        [_('حملات الافتتاح', 'Opening campaigns'), { st: 'offer', co: 1, val: 65000, odds: 0.5, next: 0, close: 10, who: 1, src: 'web' }],
        [_('تذكير المواعيد', 'Appointment reminders'), { st: 'meet', co: 2, val: 48000, odds: 0.3, next: -1, close: 30, who: 2, src: 'event' }],
        [_('تطبيق المناديب', 'Driver app'), { st: 'new', co: 3, val: 90000, odds: 0.15, next: 4, close: 60, who: 3, src: 'call' }],
        [_('برنامج الولاء', 'Loyalty programme'), { st: 'new', co: 0, val: 120000, odds: 0.2, next: 6, close: 75, who: 0, src: 'ref' }],
        [_('استشارة شهر', 'One-month advisory'), { st: 'won', co: 1, val: 15000, odds: 1, close: -12, who: 1, src: 'ref' }],
        [_('تصميم الرسايل', 'Message design'), { st: 'won', co: 2, val: 22000, odds: 1, close: -25, who: 2, src: 'web' }],
        [_('ربط نقاط البيع', 'Point-of-sale link'), { st: 'lost', co: 3, val: 40000, odds: 0, close: -18, who: 3, src: 'event' }],
      ],
      tpls: [{ title: '', icon: '💼', vals: { st: 'new', who: 0, odds: 0.2 }, def: true, body: [h3(_('محتاجين إيه؟', 'What do they need?')), say(), h3(_('مين بيقرر؟', 'Who decides?')), say(), h3(_('آخر كلام', 'Last talk')), li('')] }],
    })
    const people = t.db('people', _('الناس', 'People'), {
      icon: '👤',
      props: [C.title(_('الاسم', 'Name')), C.rel('co', _('الشركة', 'Company'), 'cos', { back: 'people', one: true }), C.text('job', _('الوظيفة', 'Role')), C.mail('mail', _('الإيميل', 'Email')), C.phone('tel', _('التليفون', 'Phone')), C.date('last', _('آخر تواصل', 'Last contact'))],
      views: [view('table', _('جدول', 'Table'), { sorts: [{ p: 'last', d: 'asc' }] })],
      rows: [[_('منى العتيبي', 'Mona Carter'), { co: 0, job: _('مديرة التسويق', 'Marketing manager'), mail: 'mona@example.com', tel: '+966 50 000 0001', last: -2 }], [_('وليد حسان', 'Walid Hart'), { co: 1, job: _('المالك', 'Owner'), mail: 'walid@example.com', tel: '+966 50 000 0002', last: -9 }], [_('د. سارة نجم', 'Dr. Sara Nolan'), { co: 2, job: _('المديرة الطبية', 'Medical director'), mail: 'sara@example.com', last: -16 }], [_('ماجد الفهد', 'Majed Ford'), { co: 3, job: _('مدير التشغيل', 'Operations manager'), tel: '+966 50 000 0004', last: -4 }]],
    })
    const open = all(is('st', 'not_in', ['g:done']))
    return [
      t.look(deals, ...dash(_('المبيعات دلوقتي', 'Sales right now'), [
        { of: [[1, count(_('صفقات مفتوحة', 'Open deals'), open)], [1, count(_('قيمتها', 'Their value'), open, { fn: 'sum', p: 'val' }, 'blue')], [1, count(_('المتوقع منها', 'Expected from them'), open, { fn: 'sum', p: 'exp' }, 'orange')], [1, count(_('كسبنا', 'Won'), all(is('st', 'in', ['won'])), { fn: 'sum', p: 'val' }, 'green')]] },
        { of: [[1.4, chart(_('القيمة في كل مرحلة', 'Value at each stage'), { kind: 'column', x: { p: 'st' }, y: { fn: 'sum', p: 'val' }, labels: true, grid: 'y' })], [1, chart(_('الصفقات جت منين', 'Where deals come from'), { kind: 'donut', x: { p: 'src' }, y: { fn: 'count_all' }, legend: true })]] },
      ])),
      t.show(deals), cols([t.show(cos)], [t.show(people)]),
      t.how(_('كل صفقة ليها ميعاد متابعة جاية. من غيره بتتنسي.', 'Give every deal a next follow-up date. Without one it gets forgotten.'), _('ابدأ يومك من عرض "متابعات قريبة".', 'Start the day from “Follow up soon”.'), _('اكتب آخر كلام جوه صفحة الصفقة.', 'Write down the last talk inside the deal’s page.')),
    ]
  },
}

const portal: Tpl = {
  key: 'portal', cat: 'clients', icon: '🚪', cover: 'office:45',
  name: ['بوابة العميل', 'Client portal'],
  text: ['صفحة واحدة تشاركها مع العميل: الحالة، اللي خلص واللي جاي، الملفات، والقرارات المطلوبة منه.', 'One page to share with a client: status, what is done and next, files, and the decisions you need from them.'],
  has: [['وضع المشروع بلون واضح', 'Project status at a glance'], ['قرارات مستنية العميل', 'Decisions waiting for the client'], ['تحديثات أسبوعية', 'Weekly updates'], ['جاهزة تتشارك مع ضيف أو تتنشر', 'Ready to share with a guest or publish']],
  make: (t) => {
    const { _ } = t
    const work = t.db('work', _('خطة الشغل', 'Work plan'), {
      icon: '🗂️',
      props: [C.title(_('البند', 'Item')), C.stage('st', _('الحالة', 'Status'), [['next', _('جاي', 'Up next'), 'gray', 'todo'], ['go', _('شغالين عليه', 'In progress'), 'blue', 'doing'], ['you', _('مستني حضرتك', 'Waiting for you'), 'orange', 'doing'], ['done', _('اتسلّم', 'Delivered'), 'green', 'done']]), C.date('when', _('الميعاد', 'Date')), C.who('who', _('من عندنا', 'From our side')), C.url('link', _('اللينك', 'Link'))],
      views: [view('board', _('لوحة', 'Board'), { group: { p: 'st' }, shown: ['when', 'who'] }), view('table', _('جدول', 'Table'), { sorts: [{ p: 'when', d: 'asc' }] }), view('timeline', _('خط زمني', 'Timeline'), { dateProp: 'when', zoom: 'month', shown: ['who'] })],
      rows: [[_('اجتماع البداية', 'Kickoff meeting'), { st: 'done', when: -20, who: 1 }, { icon: '🤝' }], [_('خطة الحملات', 'Campaign plan'), { st: 'done', when: [-15, -9], who: 2, link: 'https://example.com/plan' }, { icon: '🗺️' }], [_('الموافقة على التصميمات', 'Approve the designs'), { st: 'you', when: 2, who: 3 }, { icon: '🎨' }], [_('ربط بيانات العملاء', 'Connect customer data'), { st: 'go', when: [-3, 6], who: 4 }, { icon: '🔌' }], [_('أول حملة', 'First campaign'), { st: 'next', when: 12, who: 1 }, { icon: '📣' }], [_('تقرير الشهر الأول', 'First monthly report'), { st: 'next', when: 34, who: 2 }, { icon: '📊' }]],
    })
    const asks = t.db('asks', _('محتاجين منك', 'We need from you'), {
      icon: '🙋',
      props: [C.title(_('المطلوب', 'Request')), C.check('ok', _('تم', 'Done')), C.date('by', _('قبل', 'Needed by')), C.text('note', _('ملاحظة', 'Note'))],
      views: [view('list', _('قايمة', 'List'), { shown: ['by', 'note', 'ok'], sorts: [{ p: 'by', d: 'asc' }] })],
      rows: [[_('الموافقة على ألوان الرسايل', 'Approve the message colours'), { by: 2, note: _('3 اختيارات في صفحة التصميمات', 'Three options on the design page') }], [_('كشف المنتجات بالأسعار', 'Product list with prices'), { by: 5 }], [_('صلاحية على حساب الرسايل', 'Access to the messaging account'), { by: -4, ok: true }]],
    })
    return [
      cols([tip('🟢', [T(_('الوضع: ', 'Status: ')), T(_('ماشيين في الميعاد', 'on schedule'), 'b')], 'green')], [tip('📅', [T(_('الاجتماع الجاي: ', 'Next meeting: ')), t.date(t.next(1))], 'blue')], [tip('📞', _('للتواصل: hello@example.com', 'Contact: hello@example.com'), 'orange')]),
      t.show(asks), t.show(work),
      cols([h3(_('تحديثات الأسبوع', 'Weekly updates')), fold(_('الأسبوع ده', 'This week'), [li(_('خلصنا ربط أول مصدر بيانات.', 'The first data source is connected.')), li(_('بعتنا 3 تصميمات للموافقة.', 'Three designs are with you for approval.'))]), fold(_('الأسبوع اللي فات', 'Last week'), [li(_('اتفقنا على خطة الربع كله.', 'We agreed the plan for the quarter.'))])], [h3(_('ملفات ولينكات', 'Files and links')), li(_('[العقد](https://example.com/contract)', '[Contract](https://example.com/contract)')), li(_('[ملف الهوية](https://example.com/brand)', '[Brand files](https://example.com/brand)')), li(_('[تقارير الأداء](https://example.com/reports)', '[Performance reports](https://example.com/reports)'))]),
      h3(_('فريقك عندنا', 'Your team here')), table([[_('الاسم', 'Name'), _('الدور', 'Role'), _('كلّمه في', 'Talk to them about')], [_('نورا', 'Nora'), _('مديرة الحساب', 'Account lead'), _('أي حاجة', 'Anything')], [_('كريم', 'Karim'), _('الداتا والربط', 'Data and connections'), _('الأرقام والتقارير', 'Numbers and reports')], [_('هنا', 'Hana'), _('التصميم', 'Design'), _('شكل الرسايل', 'How messages look')]]),
      t.how(_('ضيف العميل كضيف من زرار المشاركة، أو انشر الصفحة بباسورد.', 'Invite the client as a guest from the Share button, or publish the page with a password.'), _('حدّث "تحديثات الأسبوع" كل خميس.', 'Refresh “Weekly updates” each Thursday.'), _('أي حاجة مستنية العميل حطها في "محتاجين منك".', 'Put anything you are waiting for under “We need from you”.')),
    ]
  },
}

const report: Tpl = {
  key: 'report', cat: 'clients', icon: '📊', cover: 'g:mint',
  name: ['تقرير العميل الشهري', 'Monthly client report'],
  text: ['تقرير واضح يتقري في دقيقتين: الخلاصة، الأرقام بالمقارنة، أحسن الحملات، وخطة الشهر الجاي.', 'A report that reads in two minutes: the summary, numbers against last month, best campaigns and what comes next.'],
  has: [['ملخص أول الصفحة', 'The summary first'], ['أرقام بالمقارنة بالشهر اللي فات', 'Numbers next to last month'], ['رسوم من جدول القنوات', 'Charts from the channel table'], ['ينزل PDF أو Word', 'Downloads as PDF or Word']],
  make: (t) => {
    const { _ } = t, was = _('الشهر اللي فات', 'Last month'), now = _('الشهر ده', 'This month')
    const nums = t.db('nums', _('الأرقام', 'The numbers'), {
      icon: '🔢',
      props: [C.title(_('المؤشر', 'Measure')), C.num('was', was, 'commas'), C.num('now', now, 'commas'), C.calc('diff', _('التغيير', 'Change'), `if(empty(prop("${was}")) or prop("${was}") == 0, empty(), round((prop("${now}") - prop("${was}")) / prop("${was}"), 3))`, { fmt: 'percent' }), C.text('why', _('ليه؟', 'Why?'))],
      views: [view('table', _('جدول', 'Table'), { showTitle: false, widths: { why: 260 }, colors: [{ f: is('diff', 'gt', 0), color: 'green', on: 'prop' }, { f: is('diff', 'lt', 0), color: 'red', on: 'prop' }] })],
      rows: [[_('الرسايل المبعوتة', 'Messages sent'), { was: 182000, now: 176500, why: _('قللنا التكرار على النشطين.', 'Fewer repeats to active customers.') }], [_('الطلبات من الرسايل', 'Orders from messages'), { was: 3240, now: 3910, why: _('حملة آخر الأسبوع.', 'The weekend campaign.') }], [_('العائد (ر.س)', 'Revenue (SAR)'), { was: 268000, now: 331500 }], [_('عملاء رجعوا بعد 60 يوم', 'Customers back after 60 days'), { was: 410, now: 655, why: _('سلسلة الرجوع الجديدة.', 'The new win-back series.') }], [_('إلغاء الاشتراك في الرسايل', 'Unsubscribes'), { was: 390, now: 301 }]],
    })
    const chans = t.db('chans', _('القنوات', 'Channels'), {
      icon: '📡',
      props: [C.title(_('القناة', 'Channel')), C.num('sent', _('اتبعت', 'Sent'), 'commas'), C.num('open', _('الفتح', 'Opens'), 'percent', { show: 'bar', color: 'blue', max: 1 }), C.num('orders', _('الطلبات', 'Orders'), 'commas'), C.num('rev', _('العائد', 'Revenue'), 'sar')],
      views: [chart(_('الطلبات', 'Orders'), { kind: 'bar', x: { p: 'title' }, y: { fn: 'sum', p: 'orders' }, labels: true, sort: 'y_desc' }), chart(_('العائد', 'Revenue'), { kind: 'donut', x: { p: 'title' }, y: { fn: 'sum', p: 'rev' }, legend: true }), view('table', _('جدول', 'Table'), { calc: { sent: 'sum', orders: 'sum', rev: 'sum', open: 'average' } })],
      rows: [['Push', { sent: 98000, open: 0.38, orders: 1840, rev: 154000 }], ['SMS', { sent: 41000, open: 0.44, orders: 1120, rev: 97500 }], ['Email', { sent: 32500, open: 0.27, orders: 540, rev: 48000 }], ['WhatsApp', { sent: 5000, open: 0.71, orders: 410, rev: 32000 }]],
    })
    return [
      tip('📌', [T(_('الخلاصة: ', 'In short: '), 'b'), T(_('الطلبات زادت 21٪ برسايل أقل، والسبب الأساسي سلسلة رجوع العملاء. محتاجين موافقة على ميزانية SMS للشهر الجاي.', 'orders grew 21% with fewer messages, mostly thanks to the win-back series. We need approval for next month’s SMS budget.'))], 'green'),
      h2(_('الأرقام', 'The numbers')), t.show(nums),
      h2(_('حسب القناة', 'By channel')), t.show(chans),
      h2(_('أحسن 3 حملات', 'Best three campaigns')), table([[_('الحملة', 'Campaign'), _('الفتح', 'Opens'), _('الطلبات', 'Orders'), _('ليه نجحت؟', 'Why it worked')], [_('عرض آخر الأسبوع', 'Weekend offer'), '41%', '1,180', _('سعر واضح وميعاد قريب', 'A clear price and a near deadline')], [_('سلة الإفطار', 'Breakfast basket'), '36%', '910', _('اتبعتت 7 الصبح', 'Sent at 7 am')], [_('مواعيد التوصيل', 'Delivery times'), '52%', '640', _('معلومة العميل محتاجها', 'Something customers needed to know')]]),
      cols([h3(_('اتعلمنا إيه', 'What we learned')), li(_('الرسالة القصيرة كسبت في كل تجربة.', 'The shorter message won every test.')), li(_('عملاء VIP بيفتحوا بالليل أكتر.', 'VIP customers open more in the evening.'))], [h3(_('الشهر الجاي', 'Next month')), todo(_('سلسلة ترحيب من 3 رسايل', 'A three-message welcome series')), todo(_('تجربة واتساب على شريحة أكبر', 'Try WhatsApp on a larger audience')), todo(_('تجهيز حملات رمضان', 'Prepare the Ramadan campaigns'))]),
      line(), t.how(_('كرر الصفحة كل شهر وغيّر الأرقام.', 'Duplicate the page each month and change the numbers.'), _('اكتب الخلاصة في الآخر، وحطها في الأول.', 'Write the summary last and keep it first.'), _('نزّلها PDF من قايمة الصفحة وابعتها للعميل.', 'Export it as PDF from the page menu and send it.')),
    ]
  },
}
void B; void N; void card
export const CLIENTS: Tpl[] = [crm, portal, report]
