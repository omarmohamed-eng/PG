import { all, C, card, chart, cols, count, dash, form, h2, h3, is, li, say, T, table, tip, todo, view, type Tpl } from './kit.ts'

const expenses: Tpl = {
  key: 'expenses', cat: 'ops', icon: '💸', cover: 'g:gold', opt: { full: true },
  name: ['المصاريف والاشتراكات', 'Expenses and subscriptions'],
  text: ['مصاريف كل شهر بالأقسام والموافقات، والاشتراكات بميعاد تجديدها وتكلفتها في السنة.', 'Monthly spending by category with approvals, and subscriptions with renewal dates and yearly cost.'],
  has: [['مصاريف الشهر بالقسم', 'Spending by category'], ['فورم لتسجيل مصروف بصورة الفاتورة', 'A form with a receipt photo'], ['الاشتراكات اللي قربت تتجدد', 'Renewals coming up'], ['تكلفة كل اشتراك في السنة', 'Yearly cost per subscription']],
  make: (t) => {
    const { _ } = t, cost = _('التكلفة', 'Price'), every = _('التجديد', 'Billing'), year = _('سنوي', 'Yearly'), quarter = _('كل 3 شهور', 'Quarterly')
    const outs = t.db('outs', _('المصاريف', 'Expenses'), {
      icon: '🧾',
      props: [
        C.title(_('المصروف', 'Expense')), C.num('sum', _('المبلغ', 'Amount'), 'sar'), C.sel('kind', _('القسم', 'Category'), [['ads', _('إعلانات', 'Ads'), 'orange'], ['tools', _('أدوات وبرامج', 'Tools'), 'blue'], ['trip', _('سفر ومواصلات', 'Travel'), 'purple'], ['office', _('المكتب', 'Office'), 'green'], ['free', _('شغل خارجي', 'Freelancers'), 'pink']]), C.date('on', _('التاريخ', 'Date')), C.who('who', _('صرفها', 'Paid by')),
        C.stage('st', _('الحالة', 'Status'), [['new', _('مستني مراجعة', 'To review'), 'yellow', 'todo'], ['ok', _('اتوافق عليه', 'Approved'), 'blue', 'doing'], ['paid', _('اترد', 'Paid back'), 'green', 'done'], ['no', _('مرفوض', 'Declined'), 'red', 'done']]), C.files('bill', _('الفاتورة', 'Receipt')), C.text('note', _('ملاحظة', 'Note')),
      ],
      views: [
        view('table', _('الشهر ده', 'This month'), { filter: all(is('on', 'rel', { dir: 'this', unit: 'month' })), sorts: [{ p: 'on', d: 'desc' }], calc: { sum: 'sum', title: 'count_all' } }),
        view('board', _('للمراجعة', 'Approvals'), { group: { p: 'st' }, shown: ['sum', 'kind', 'who'], groupCalc: { p: 'sum', fn: 'sum' } }),
        view('table', _('بالقسم', 'By category'), { group: { p: 'kind' }, hidden: ['kind'], calc: { sum: 'sum' } }),
        form(_('سجّل مصروف', 'Add an expense'), { title: _('سجّل مصروف', 'Add an expense'), desc: _('صوّر الفاتورة وابعتها في دقيقة.', 'Take a photo of the receipt and send it in a minute.'), icon: '🧾', color: 'yellow', who: 'ws', submit: _('سجّل', 'Add'), thanks: _('اتسجل، وهيتراجع خلال يومين.', 'Added. It will be reviewed within two days.'), qs: [{ p: 'title', title: _('صرفت على إيه؟', 'What was it for?'), req: true }, { p: 'sum', title: _('المبلغ', 'Amount'), req: true }, { p: 'kind', title: _('القسم', 'Category'), req: true }, { p: 'on', title: _('التاريخ', 'Date'), req: true }, { p: 'bill', title: _('صورة الفاتورة', 'Receipt photo') }] }),
      ],
      rows: [
        [_('إعلانات إنستجرام', 'Instagram ads'), { sum: 4200, kind: 'ads', on: -2, who: 1, st: 'ok' }], [_('صور جاهزة للحملات', 'Stock photos'), { sum: 340, kind: 'tools', on: -4, who: 3, st: 'paid' }], [_('مواصلات اجتماع العميل', 'Taxi to the client'), { sum: 85, kind: 'trip', on: -1, who: 2, st: 'new' }], [_('ترجمة 40 رسالة', 'Translation of 40 messages'), { sum: 900, kind: 'free', on: -6, who: 1, st: 'new' }], [_('قهوة ومياه المكتب', 'Coffee and water'), { sum: 260, kind: 'office', on: -8, who: 4, st: 'paid' }], [_('شاشة لفريق التصميم', 'A screen for design'), { sum: 1450, kind: 'office', on: -12, who: 3, st: 'ok' }], [_('إعلانات جوجل', 'Google ads'), { sum: 3800, kind: 'ads', on: -15, who: 1, st: 'paid' }], [_('فيديو للموسم', 'A season video'), { sum: 2600, kind: 'free', on: -28, who: 3, st: 'paid' }], [_('تذاكر المعرض', 'Event tickets'), { sum: 1200, kind: 'trip', on: -34, who: 0, st: 'paid' }], [_('إعلانات سناب', 'Snap ads'), { sum: 5100, kind: 'ads', on: -40, who: 1, st: 'paid' }],
      ],
    })
    const subs = t.db('subs', _('الاشتراكات', 'Subscriptions'), {
      icon: '🔁',
      props: [
        C.title(_('الخدمة', 'Service')), C.num('cost', cost, 'usd'), C.sel('every', every, [['m', _('شهري', 'Monthly'), 'blue'], ['q', quarter, 'purple'], ['y', year, 'green']]), C.calc('year', _('في السنة', 'Per year'), `prop("${cost}") * ifs(prop("${every}") == "${year}", 1, prop("${every}") == "${quarter}", 4, 12)`, { fmt: 'usd' }),
        C.date('next', _('التجديد الجاي', 'Renews on')), C.who('who', _('المسؤول', 'Owner')), C.num('seats', _('المستخدمين', 'Seats')), C.sel('keep', _('محتاجينه؟', 'Still needed?'), [['yes', _('أيوه', 'Yes'), 'green'], ['ask', _('نراجعه', 'Review'), 'yellow'], ['stop', _('نلغيه', 'Cancel'), 'red']]), C.url('link', _('صفحة الحساب', 'Billing page')),
      ],
      views: [view('table', _('كل الاشتراكات', 'All'), { sorts: [{ p: 'next', d: 'asc' }], calc: { year: 'sum' }, colors: [{ f: is('next', 'on_before', 'week_later'), color: 'orange', on: 'prop' }] }), view('calendar', _('مواعيد التجديد', 'Renewal calendar'), { dateProp: 'next', shown: ['cost'] }), view('board', _('محتاجينه؟', 'Still needed?'), { group: { p: 'keep' }, shown: ['year', 'seats'] })],
      rows: [[_('برنامج التصميم', 'Design suite'), { cost: 55, every: 'm', next: 5, who: 3, seats: 3, keep: 'yes' }, { icon: '🎨' }], [_('استضافة الموقع', 'Web hosting'), { cost: 240, every: 'y', next: 48, who: 2, keep: 'yes' }, { icon: '☁️' }], [_('أداة جدولة السوشيال', 'Social scheduler'), { cost: 99, every: 'm', next: 12, who: 1, seats: 5, keep: 'ask' }, { icon: '📆' }], [_('مكتبة الصور', 'Photo library'), { cost: 29, every: 'm', next: 3, who: 3, seats: 1, keep: 'yes' }, { icon: '🖼️' }], [_('أداة استبيانات', 'Survey tool'), { cost: 105, every: 'q', next: 26, who: 1, seats: 2, keep: 'stop' }, { icon: '📋' }]],
    })
    const month = all(is('on', 'rel', { dir: 'this', unit: 'month' }))
    return [
      t.look(outs, ...dash(_('نظرة سريعة', 'At a glance'), [
        { of: [[1, count(_('مصاريف الشهر', 'Spent this month'), month, { fn: 'sum', p: 'sum' }, 'orange')], [1, count(_('مستنية مراجعة', 'To review'), all(is('st', 'in', ['new'])), undefined, 'blue')], [1, count(_('لسه ماتردتش', 'Not paid back yet'), all(is('st', 'in', ['ok'])), { fn: 'sum', p: 'sum' }, 'green')]] },
        { of: [[1, chart(_('حسب القسم', 'By category'), { kind: 'donut', x: { p: 'kind' }, y: { fn: 'sum', p: 'sum' }, legend: true })], [1.4, chart(_('كل أسبوع', 'Each week'), { kind: 'column', x: { p: 'on', by: 'week' }, y: { fn: 'sum', p: 'sum' }, grid: 'y' })]] },
      ])),
      t.show(outs), t.show(subs),
      t.how(_('ابعت فورم "سجّل مصروف" لكل الفريق.', 'Share the “Add an expense” form with everyone.'), _('راجع لوحة "للمراجعة" كل خميس.', 'Go through “Approvals” each Thursday.'), _('قبل تجديد أي اشتراك اسأل: لسه محتاجينه؟', 'Before a renewal ask whether you still need it.')),
    ]
  },
}

const sop: Tpl = {
  key: 'sop', cat: 'ops', icon: '📋', cover: 'paper:50',
  name: ['خطوات الشغل المتكرر', 'Procedures'],
  text: ['كل شغلانة بتتكرر مكتوبة خطوة خطوة، ومعاها قايمة تعلّم عليها كل مرة تعملها.', 'Every repeating job written step by step, with a checklist to tick each time you run it.'],
  has: [['خطوات جاهزة بأمثلة', 'Worked examples'], ['سجل كل مرة اتعملت', 'A log of each run'], ['مسؤول وميعاد مراجعة', 'An owner and a review date'], ['زرار يبدأ مرة جديدة', 'A button to start a run']],
  make: (t) => {
    const { _ } = t
    const list = t.db('list', _('الخطوات', 'Procedures'), {
      icon: '📋',
      props: [C.title(_('الشغلانة', 'Procedure')), C.sel('area', _('المجال', 'Area'), [['send', _('الحملات', 'Campaigns'), 'orange'], ['cash', _('الحسابات', 'Finance'), 'green'], ['client', _('العملاء', 'Clients'), 'blue'], ['team', _('الفريق', 'Team'), 'purple']]), C.sel('often', _('بتتكرر', 'How often'), [['d', _('كل يوم', 'Daily'), 'red'], ['w', _('كل أسبوع', 'Weekly'), 'yellow'], ['m', _('كل شهر', 'Monthly'), 'blue'], ['x', _('عند الحاجة', 'When needed'), 'gray']]), C.num('mins', _('الوقت بالدقايق', 'Minutes')), C.who('who', _('المسؤول', 'Owner')), { id: 'ok', type: 'verification', name: _('المراجعة', 'Checked') }, C.rel('runs', _('المرات', 'Runs'), 'runs', { back: 'of' }), C.roll('last', _('آخر مرة', 'Last run'), 'runs', 'on', 'latest')],
      views: [view('table', _('جدول', 'Table'), { hidden: ['runs'], group: { p: 'area' }, order: ['title', 'often', 'mins', 'who', 'last', 'ok', 'area'] }), view('gallery', _('كروت', 'Cards'), { cover: { from: 'content' }, shown: ['often', 'mins', 'who'] })],
      rows: [
        [_('إرسال حملة', 'Sending a campaign'), { area: 'send', often: 'd', mins: 40, who: 1 }, { icon: '📣', sure: 60, body: [tip('🎯', _('الهدف: الرسالة الصح للناس الصح من غير أي غلطة.', 'Goal: the right message to the right people, with no mistakes.'), 'orange'), h2(_('الخطوات', 'Steps')), todo(_('راجع الشريحة وعددها', 'Check the audience and its size')), todo(_('اقرا الرسالة بصوت عالي', 'Read the message out loud')), todo(_('ابعت تجربة لنفسك وافتح اللينك', 'Send yourself a test and open the link')), todo(_('خد موافقة شخص تاني', 'Get a second person to approve')), todo(_('ابعت، وتابع أول ساعة', 'Send, then watch the first hour')), h2(_('لو حصلت مشكلة', 'If something goes wrong')), li(_('وقف الإرسال فورًا.', 'Stop sending right away.')), li(_('بلّغ العميل خلال نص ساعة.', 'Tell the client within half an hour.'))] }],
        [_('قفل الشهر', 'Closing the month'), { area: 'cash', often: 'm', mins: 120, who: 4 }, { icon: '🧮', sure: 90, body: [todo(_('راجع المصاريف اللي من غير فاتورة', 'Chase expenses with no receipt')), todo(_('طابق كشف البنك', 'Match the bank statement')), todo(_('ابعت الملخص للمدير', 'Send the summary to your manager'))] }],
        [_('استلام عميل جديد', 'Welcoming a new client'), { area: 'client', often: 'x', mins: 90, who: 1 }, { icon: '🤝', body: [todo(_('اعمل بوابة العميل من القالب', 'Create the client portal from its template')), todo(_('اطلب الهوية والصلاحيات', 'Ask for brand files and access')), todo(_('حدد أول 3 نتايج نقيسها', 'Agree the first three measures'))] }],
        [_('الاجتماع الأسبوعي', 'The weekly meeting'), { area: 'team', often: 'w', mins: 45, who: 0 }, { icon: '☀️', sure: 60, body: [todo(_('حدّث لوحة المهام قبلها', 'Tidy the task board first')), todo(_('كل واحد دقيقة', 'One minute each')), todo(_('اكتب مين هيعمل إيه', 'Write who does what'))] }],
        [_('تقرير العميل', 'The client report'), { area: 'client', often: 'm', mins: 60, who: 2 }, { icon: '📊' }],
      ],
      tpls: [{ title: '', icon: '📋', vals: { often: 'x' }, def: true, body: [tip('🎯', _('الهدف في سطر واحد:', 'The goal in one line:'), 'orange'), h3(_('محتاج إيه قبل ما تبدأ؟', 'What you need first')), li(''), h3(_('الخطوات', 'Steps')), todo(''), h3(_('أغلاط بتحصل كتير', 'Common mistakes')), li('')] }],
    })
    const runs = t.db('runs', _('سجل المرات', 'Run log'), {
      icon: '🕒',
      props: [C.title(_('المرة', 'Run')), C.rel('of', _('الشغلانة', 'Procedure'), 'list', { back: 'runs', one: true }), C.date('on', _('التاريخ', 'Date')), C.who('who', _('مين عملها', 'Done by')), C.sel('how', _('مشيت إزاي؟', 'How did it go?'), [['ok', _('تمام', 'Fine'), 'green'], ['slow', _('اتأخرت', 'Took longer'), 'yellow'], ['bad', _('فيها مشكلة', 'Had a problem'), 'red']]), C.text('note', _('ملاحظة', 'Note'))],
      views: [view('table', _('جدول', 'Table'), { sorts: [{ p: 'on', d: 'desc' }], widths: { note: 260 } })],
      rows: [[_('حملة آخر الأسبوع', 'Weekend campaign'), { of: 0, on: -1, who: 1, how: 'ok' }], [_('حملة الشحن المجاني', 'Free shipping campaign'), { of: 0, on: -5, who: 3, how: 'slow', note: _('الصورة وصلت متأخر.', 'The image came late.') }], [_('قفل نوفمبر', 'Closing November'), { of: 1, on: -22, who: 4, how: 'ok' }], [_('اجتماع الأسبوع', 'Weekly meeting'), { of: 3, on: -5, who: 0, how: 'ok' }]],
    })
    return [
      cols({ w: 1.6, b: [tip('✍️', _('القاعدة: لو شرحتها مرتين، اكتبها هنا.', 'The rule: explained it twice? Write it down here.'), 'yellow')] }, { w: 1, b: [t.button(_('سجّل مرة جديدة', 'Log a run'), 'plus', [t.adds(runs, [{ p: 'on', v: { s: 'today' } }])], 'blue')] }),
      t.show(list), t.show(runs),
      t.how(_('افتح الخطوات وعلّم عليها وانت شغال.', 'Open a procedure and tick it off as you go.'), _('سجّل كل مرة، وخصوصًا اللي فيها مشكلة.', 'Log each run, above all the ones that went wrong.'), _('لو خطوة اتغيرت، عدّلها فورًا.', 'When a step changes, update it straight away.')),
    ]
  },
}
void card; void T; void say; void table
export const OPS: Tpl[] = [expenses, sop]
