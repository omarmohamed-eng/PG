import { all, any, C, card, chart, cols, count, dash, fold, form, h2, h3, is, li, line, N, say, T, table, tabs, tip, todo, view, type Tpl } from './kit.ts'

const wiki: Tpl = {
  key: 'wiki', cat: 'team', icon: '📚', cover: 'workspace:60',
  name: ['دليل الشركة', 'Company handbook'],
  text: ['مكان واحد لكل إجابة: إزاي بنشتغل، السياسات، الأدوات، ومين المسؤول عن إيه.', 'One place for every answer: how we work, policies, tools and who looks after what.'],
  has: [['صفحات مكتوبة تبدأ منها', 'Starter pages already written'], ['مقالات متوثقة بتاريخ مراجعة', 'Articles with a checked-on date'], ['أسئلة متكررة', 'Common questions'], ['مين المسؤول عن إيه', 'Who looks after what']],
  make: (t) => {
    const { _ } = t
    const us = t.page(_('مين إحنا', 'Who we are'), { icon: '👋', cover: 'team:40', body: [
      say(_('شركة بتساعد المتاجر تتكلم مع عملائها بطريقة محترمة ومفيدة.', 'We help stores talk to their customers in a way that is respectful and useful.')),
      h2(_('بنآمن بإيه', 'What we believe')),
      cols([card([say([T('🎯 '), T(_('الوضوح قبل السرعة', 'Clear before fast'), 'b')]), say(_('سؤال النهارده أحسن من شغل يتعاد بكرة.', 'A question today beats redoing the work tomorrow.'))], 'orange')], [card([say([T('🤝 '), T(_('العميل شريك', 'Clients are partners'), 'b')]), say(_('بنقول الحقيقة حتى لو صعبة.', 'We tell the truth, even when it is hard.'))], 'green')], [card([say([T('📈 '), T(_('بالأرقام', 'By the numbers'), 'b')]), say(_('كل قرار كبير وراه رقم.', 'Every big decision has a number behind it.'))], 'blue')]),
      h2(_('الفرق', 'Teams')), table([[_('الفريق', 'Team'), _('بيعمل إيه', 'What they do'), _('المسؤول', 'Lead')], [_('الحملات', 'Campaigns'), _('بيخطط ويكتب ويبعت', 'Plans, writes and sends'), _('نورا', 'Nora')], [_('الداتا', 'Data'), _('الشرايح والتقارير', 'Segments and reports'), _('كريم', 'Karim')], [_('التصميم', 'Design'), _('الصور والفيديو', 'Images and video'), _('هنا', 'Hana')]]),
    ] })
    const how = t.page(_('إزاي بنشتغل', 'How we work'), { icon: '🧭', body: [
      h2(_('مواعيدنا', 'Our hours')), say(_('من الأحد للخميس، من 9 لـ 5. من 10 لـ 3 كلنا موجودين.', 'Sunday to Thursday, 9 to 5. Everyone is around from 10 to 3.')),
      h2(_('نكلم بعض فين؟', 'Where we talk')), table([[_('الموضوع', 'Topic'), _('المكان', 'Place'), _('الرد خلال', 'Answer within')], [_('حاجة واقفة ومحتاجة حل', 'Something is blocked'), _('مكالمة', 'Call'), _('فورًا', 'Now')], [_('سؤال عن شغل', 'A question about work'), _('تعليق على المهمة', 'Comment on the task'), _('نفس اليوم', 'Same day')], [_('فكرة أو اقتراح', 'An idea'), _('صفحة هنا', 'A page here'), _('أسبوع', 'A week')]]),
      h2(_('الاجتماعات', 'Meetings')), li(_('كل اجتماع ليه أجندة قبلها بيوم.', 'Every meeting has an agenda the day before.')), li(_('لو مفيش قرار مطلوب، ابعت صفحة بدل الاجتماع.', 'If no decision is needed, send a page instead.')), li(_('كل اجتماع بينتهي بمين هيعمل إيه وإمتى.', 'Every meeting ends with who does what by when.')),
    ] })
    const start = t.page(_('أول أسبوع ليك', 'Your first week'), { icon: '🌱', body: [tip('💛', _('أهلًا بيك. مش مطلوب منك تعرف كل حاجة، مطلوب تسأل.', 'Welcome. You are not expected to know everything, only to ask.'), 'orange'), todo(_('افتح حساباتك من صفحة الأدوات', 'Open your accounts from the tools page')), todo(_('اقرا "إزاي بنشتغل"', 'Read “How we work”')), todo(_('اتعرف على فريقك في مكالمة قصيرة', 'Meet your team in a short call')), todo(_('خلّص أول مهمة صغيرة', 'Finish your first small task')), todo(_('اكتب 3 حاجات مش واضحة في الدليل', 'Write down three things this handbook does not explain'))] })
    const docs = t.db('docs', _('المقالات', 'Articles'), {
      icon: '📄',
      props: [C.title(_('المقال', 'Article')), C.sel('kind', _('القسم', 'Section'), [['pol', _('سياسات', 'Policies'), 'purple'], ['how', _('خطوات شغل', 'How-to'), 'blue'], ['tool', _('أدوات', 'Tools'), 'green'], ['hr', _('إجازات ومرتبات', 'Leave and pay'), 'orange']]), C.who('who', _('المسؤول', 'Owner')), { id: 'ok', type: 'verification', name: _('المراجعة', 'Checked') }, C.edited('ed', _('آخر تعديل', 'Edited'))],
      views: [view('table', _('حسب القسم', 'By section'), { group: { p: 'kind' }, hidden: ['kind'] }), view('gallery', _('كروت', 'Cards'), { cover: { from: 'content' }, shown: ['kind', 'ok'] }), view('table', _('محتاجة مراجعة', 'Needs checking'), { filter: all(is('ok', 'unchecked')), sorts: [{ p: 'ed', d: 'asc' }] })],
      rows: [
        [_('إزاي تطلب إجازة', 'How to ask for leave'), { kind: 'hr', who: 3 }, { icon: '🏖️', sure: 90, body: [li(_('اطلبها قبلها بأسبوعين لو أكتر من 3 أيام.', 'Ask two weeks ahead for more than three days.')), li(_('الإجازة المرضية: بلّغ مديرك قبل 10 الصبح.', 'Sick leave: tell your manager before 10 am.'))] }],
        [_('المرتبات بتنزل إمتى؟', 'When is payday?'), { kind: 'hr', who: 3 }, { icon: '💳', sure: 90, body: [say(_('يوم 27 من كل شهر، ولو إجازة ينزل قبلها بيوم.', 'On the 27th, or the working day before.'))] }],
        [_('سياسة خصوصية بيانات العملاء', 'Customer data policy'), { kind: 'pol', who: 2 }, { icon: '🔒', sure: 180, body: [tip('⚠️', _('ممنوع تنزيل أرقام العملاء على جهازك.', 'Never download customer phone numbers to your own computer.'), 'red'), li(_('الملفات تتبعت من خلال النظام بس.', 'Files travel through the system only.')), li(_('أي تسريب يتبلغ عنه في نفس الساعة.', 'Report any leak within the hour.'))] }],
        [_('العمل من البيت', 'Working from home'), { kind: 'pol', who: 3 }, { icon: '🏡', body: [say(_('يومين في الأسبوع، بالاتفاق مع مديرك.', 'Two days a week, agreed with your manager.'))] }],
        [_('خطوات تسليم حملة', 'Handing over a campaign'), { kind: 'how', who: 1 }, { icon: '📣', sure: 60, body: [todo(_('الرسالة متراجعة من شخص تاني', 'A second person read the message')), todo(_('اللينك شغال على الموبايل', 'The link works on a phone')), todo(_('الشريحة متأكد من عددها', 'The audience size was checked'))] }],
        [_('طلب تصميم', 'Asking for a design'), { kind: 'how', who: 4 }, { icon: '🎨', body: [say(_('اكتب المقاس والميعاد والهدف في نفس الطلب.', 'Put the size, the date and the goal in one request.'))] }],
        [_('أدوات الشغل والحسابات', 'Tools and accounts'), { kind: 'tool', who: 2 }, { icon: '🧰', sure: 60, body: [table([[_('الأداة', 'Tool'), _('بتستخدمها في', 'Used for'), _('تطلبها من', 'Ask')], [_('البريد', 'Mail'), _('التواصل مع العملاء', 'Talking to clients'), _('كريم', 'Karim')], [_('المهام', 'Tasks'), _('كل الشغل اليومي', 'All daily work'), _('نورا', 'Nora')]])] }],
      ],
    })
    return [
      tip('🔎', _('بتدور على حاجة؟ اضغط Ctrl + K واكتب سؤالك.', 'Looking for something? Press Ctrl + K and type your question.'), 'blue'),
      cols([h3(_('ابدأ من هنا', 'Start here')), t.link(us), t.link(how), t.link(start)], [h3(_('أسئلة بتتكرر', 'Common questions')), fold(_('مين بيوافق على المصاريف؟', 'Who approves expenses?'), [say(_('مديرك لحد 500، وبعدها المدير المالي.', 'Your manager up to 500, then the finance lead.'))]), fold(_('النت أو الجهاز فيه مشكلة؟', 'Trouble with your computer or internet?'), [say(_('كلم كريم، ولو عاجل اتصل.', 'Message Karim, or call when it is urgent.'))]), fold(_('عايز أحضر دورة؟', 'Want to take a course?'), [say(_('ميزانية التعليم 1000 في السنة لكل واحد.', 'Everyone has 1,000 a year for learning.'))])]),
      t.show(docs),
      t.how(_('غيّر الصفحات بكلام شركتك.', 'Replace the pages with your company’s own words.'), _('وثّق كل مقال بعد ما تراجعه، وهيطلعلك لما ميعاد مراجعته ييجي.', 'Mark each article as checked. It comes back when the date runs out.'), _('كل مقال ليه مسؤول واحد يحدّثه.', 'Give every article one owner.')),
    ]
  },
}

const meetings: Tpl = {
  key: 'meetings', cat: 'team', icon: '🗒️', cover: 'meeting:45', opt: { full: true },
  name: ['الاجتماعات والقرارات', 'Meetings and decisions'],
  text: ['أجندة قبل كل اجتماع، ملاحظات أثناءه، والقرارات والمهام اللي طلعت منه مجمعة في مكان واحد.', 'An agenda before each meeting, notes during it, and the decisions and actions that came out, all in one place.'],
  has: [['قوالب للاجتماع الأسبوعي والفردي', 'Weekly and one-to-one forms'], ['مهام طالعة من الاجتماعات', 'Actions from meetings'], ['سجل قرارات', 'A decision log'], ['تقويم الاجتماعات', 'Meeting calendar']],
  make: (t) => {
    const { _ } = t
    const agenda = [h2(_('الأجندة', 'Agenda')), li(''), h2(_('ملاحظات', 'Notes')), say(), h2(_('القرارات', 'Decisions')), li('')]
    const meets = t.db('meets', _('الاجتماعات', 'Meetings'), {
      icon: '🗒️',
      props: [C.title(_('الاجتماع', 'Meeting')), C.date('when', _('الميعاد', 'When')), C.sel('kind', _('النوع', 'Kind'), [['week', _('أسبوعي', 'Weekly'), 'blue'], ['one', _('فردي', 'One-to-one'), 'purple'], ['client', _('عميل', 'Client'), 'orange'], ['plan', _('تخطيط', 'Planning'), 'green']]), C.who('who', _('الحضور', 'People'), false), C.url('link', _('لينك المكالمة', 'Call link')), C.rel('acts', _('المهام', 'Actions'), 'acts', { back: 'from' }), C.roll('left', _('خلص منها', 'Done'), 'acts', 'ok', 'percent_checked', { show: 'bar', color: 'green' })],
      views: [view('table', _('الجاية', 'Upcoming'), { filter: all(is('when', 'on_after', 'today')), sorts: [{ p: 'when', d: 'asc' }], hidden: ['acts', 'left'], widths: { when: 270, who: 260 } }), view('calendar', _('تقويم', 'Calendar'), { dateProp: 'when', shown: ['kind'] }), view('table', _('اللي فاتت', 'Past'), { filter: all(is('when', 'before', 'today')), sorts: [{ p: 'when', d: 'desc' }], hidden: ['link'] })],
      rows: [
        [_('اجتماع الفريق الأسبوعي', 'Weekly team meeting'), { when: t.at(t.next(0), '10:00', '10:45'), kind: 'week', who: [0, 1, 2, 3], link: 'https://example.com/call' }, { icon: '☀️', body: agenda }],
        [_('مراجعة الشهر مع العميل', 'Monthly client review'), { when: t.at(t.next(2), '13:00', '14:00'), kind: 'client', who: [0, 1], link: 'https://example.com/call' }, { icon: '🤝', body: agenda }],
        [_('فردي مع هنا', 'One-to-one with Hana'), { when: t.at(t.next(3), '11:30', '12:00'), kind: 'one', who: [0, 3] }, { icon: '💬' }],
        [_('تخطيط الشهر الجاي', 'Planning next month'), { when: t.at(-3, '10:00', '11:30'), kind: 'plan', who: [0, 1, 2, 4] }, { icon: '🗺️', body: [h2(_('الأجندة', 'Agenda')), li(_('إيه اللي نجح الشهر ده؟', 'What worked this month?')), li(_('3 أولويات للشهر الجاي', 'Three priorities for next month')), h2(_('ملاحظات', 'Notes')), say(_('الرسايل القصيرة بتكسب في كل تجربة، والتصميم محتاج وقت أكتر.', 'Short messages win every test. Design needs more time.')), h2(_('القرارات', 'Decisions')), li(_('نبدأ التصميم قبل الحملة بأسبوعين.', 'Design starts two weeks before a campaign.'))] }],
        [_('اجتماع الفريق الأسبوعي', 'Weekly team meeting'), { when: t.at(-7, '10:00', '10:45'), kind: 'week', who: [0, 1, 2, 3] }, { icon: '☀️' }],
      ],
      tpls: [
        { title: _('اجتماع الفريق', 'Team meeting'), icon: '☀️', vals: { kind: 'week' }, def: true, body: [h2(_('كل واحد في دقيقة', 'One minute each')), li(_('خلصت إيه؟ وواقف على إيه؟', 'What is done? What is stuck?')), ...agenda] },
        { title: _('اجتماع فردي', 'One-to-one'), icon: '💬', vals: { kind: 'one' }, body: [tip('💛', _('الوقت ده بتاع زميلك مش بتاع تحديث الشغل.', 'This time belongs to your colleague, not to status updates.'), 'orange'), h3(_('عامل إيه؟', 'How are you doing?')), say(), h3(_('إيه اللي مضايقك في الشغل؟', 'What is getting in your way?')), say(), h3(_('أقدر أساعدك في إيه؟', 'How can I help?')), say(), h3(_('اتفقنا على', 'We agreed')), todo('')] },
        { title: _('اجتماع عميل', 'Client meeting'), icon: '🤝', vals: { kind: 'client' }, body: [h3(_('العميل عايز إيه من الاجتماع؟', 'What does the client want from this?')), say(), ...agenda, h3(_('نبعت للعميل', 'Send to the client')), todo(_('ملخص في نفس اليوم', 'A summary the same day'))] },
      ],
    })
    const acts = t.db('acts', _('المهام اللي طلعت', 'Actions'), {
      icon: '✅',
      props: [C.title(_('المهمة', 'Action')), C.check('ok', _('تم', 'Done')), C.who('who', _('المسؤول', 'Owner')), C.date('by', _('قبل', 'By')), C.rel('from', _('من اجتماع', 'From'), 'meets', { back: 'acts', one: true })],
      views: [view('table', _('لسه مفتوحة', 'Still open'), { filter: all(is('ok', 'unchecked')), sorts: [{ p: 'by', d: 'asc' }], colors: [{ f: is('by', 'before', 'today'), color: 'red', on: 'prop' }] }), view('table', _('بتاعتي', 'Mine'), { filter: all(is('who', 'in', ['me'])), sorts: [{ p: 'by', d: 'asc' }] }), view('table', _('الكل', 'All'), {})],
      rows: [[_('جدول تصميمات الشهر', 'Design schedule for the month'), { who: 3, by: 1, from: 3 }], [_('تجهيز أرقام العميل', 'Prepare the client numbers'), { who: 2, by: 2, from: 3 }], [_('حجز قاعة التدريب', 'Book the training room'), { who: 0, by: 4, from: 4 }], [_('إرسال ملخص الشهر', 'Send the month summary'), { who: 1, by: -4, from: 4, ok: true }], [_('تحديث قايمة الأولويات', 'Update the priority list'), { who: 0, by: -2, from: 3, ok: true }]],
    })
    const dec = t.db('dec', _('سجل القرارات', 'Decision log'), {
      icon: '⚖️',
      props: [C.title(_('القرار', 'Decision')), C.date('on', _('التاريخ', 'Date')), C.text('why', _('ليه؟', 'Why?')), C.who('by', _('صاحب القرار', 'Decided by'))],
      views: [view('list', _('قايمة', 'List'), { shown: ['on', 'by'], sorts: [{ p: 'on', d: 'desc' }] }), view('table', _('جدول', 'Table'), { sorts: [{ p: 'on', d: 'desc' }], widths: { why: 300 } })],
      rows: [[_('نبدأ التصميم قبل الحملة بأسبوعين', 'Design starts two weeks before a campaign'), { on: -3, why: _('آخر 3 حملات اتأخرت بسبب الصور.', 'The last three campaigns waited for images.'), by: 1 }], [_('مفيش رسايل بعد 9 بالليل', 'No messages after 9 pm'), { on: -20, why: _('الشكاوى زادت 40٪ على رسايل الليل.', 'Late messages brought 40% more complaints.'), by: 0 }], [_('اجتماع واحد في الأسبوع بدل اتنين', 'One weekly meeting instead of two'), { on: -34, why: _('التاني كان بيكرر الأول.', 'The second repeated the first.'), by: 0 }]],
    })
    return [
      t.button(_('اجتماع جديد', 'New meeting'), 'plus', [t.adds(meets, [{ p: 'when', v: { s: 'today' } }])], 'blue'),
      t.show(meets), cols([t.show(acts)], [t.show(dec)]),
      t.how(_('اكتب الأجندة قبل الاجتماع بيوم.', 'Write the agenda the day before.'), _('أي حد هيعمل حاجة، سجلها في المهام واربطها بالاجتماع.', 'Log every promise as an action and link it to the meeting.'), _('القرار الكبير يتكتب في السجل مع السبب.', 'Big decisions go in the log, with the reason.')),
    ]
  },
}

const hiring: Tpl = {
  key: 'hiring', cat: 'team', icon: '🧑‍💼', cover: 'g:lilac', opt: { full: true },
  name: ['التوظيف والمرشحين', 'Hiring'],
  text: ['الوظايف المفتوحة وفورم التقديم ومراحل كل مرشح وتقييم المقابلات.', 'Open roles, an application form, each candidate’s stage and interview scores.'],
  has: [['فورم تقديم جاهز للنشر', 'An application form to publish'], ['لوحة مراحل للمرشحين', 'A board of candidate stages'], ['نموذج تقييم مقابلة', 'An interview scorecard'], ['رسم بيقول المتقدمين جايين منين', 'A chart of where people come from']],
  make: (t) => {
    const { _ } = t, a = _('الخبرة', 'Experience'), b = _('التواصل', 'Communication'), c = _('حل المشاكل', 'Problem solving')
    const jobs = t.db('jobs', _('الوظايف', 'Roles'), {
      icon: '📌',
      props: [C.title(_('الوظيفة', 'Role')), C.sel('st', _('الحالة', 'Status'), [['open', _('مفتوحة', 'Open'), 'green'], ['hold', _('متوقفة', 'On hold'), 'yellow'], ['shut', _('اتقفلت', 'Filled'), 'gray']]), C.sel('kind', _('الدوام', 'Type'), [['full', _('كامل', 'Full time'), 'blue'], ['part', _('جزئي', 'Part time'), 'purple'], ['free', _('بالمشروع', 'Freelance'), 'orange']]), C.who('who', _('المسؤول', 'Hiring lead')), C.rel('people', _('المرشحين', 'Candidates'), 'cands', { back: 'job' }), C.roll('n', _('عددهم', 'Count'), 'people', 'title', 'count_all'), C.date('by', _('محتاجينه قبل', 'Needed by'))],
      views: [view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['st', 'kind', 'n', 'who'] }), view('table', _('جدول', 'Table'), {})],
      rows: [
        [_('كاتب محتوى', 'Content writer'), { st: 'open', kind: 'full', who: 1, by: 40 }, { icon: '✍️', body: [h3(_('هتعمل إيه', 'What you will do')), li(_('تكتب رسايل وعناوين بالعربي والإنجليزي.', 'Write messages and headlines in Arabic and English.')), li(_('تجرب نسختين من كل حملة وتقرا النتيجة.', 'Try two versions of each campaign and read the result.')), h3(_('بندور على', 'We are looking for')), li(_('سنتين خبرة أو أعمال نشوفها.', 'Two years of experience, or work we can see.'))] }],
        [_('محلل بيانات', 'Data analyst'), { st: 'open', kind: 'full', who: 2, by: 60 }, { icon: '📊' }],
        [_('مصمم موشن', 'Motion designer'), { st: 'hold', kind: 'free', who: 3 }, { icon: '🎞️' }],
      ],
    })
    const cands = t.db('cands', _('المرشحين', 'Candidates'), {
      icon: '🧑‍💼',
      props: [
        C.title(_('الاسم', 'Name')), C.stage('st', _('المرحلة', 'Stage'), [['new', _('قدّم', 'Applied'), 'gray', 'todo'], ['call', _('مكالمة أولى', 'First call'), 'blue', 'doing'], ['meet', _('مقابلة', 'Interview'), 'purple', 'doing'], ['test', _('تجربة عملية', 'Work sample'), 'yellow', 'doing'], ['offer', _('عرض', 'Offer'), 'orange', 'doing'], ['yes', _('اتعيّن', 'Hired'), 'green', 'done'], ['no', _('اعتذرنا', 'Declined'), 'red', 'done']]),
        C.rel('job', _('الوظيفة', 'Role'), 'jobs', { back: 'people', one: true }), C.sel('src', _('جه منين', 'Source'), [['ref', _('ترشيح زميل', 'Referral'), 'green'], ['site', _('الموقع', 'Our site'), 'blue'], ['link', 'LinkedIn', 'purple'], ['other', _('غير كده', 'Other'), 'gray']]),
        C.num('a', a, undefined, { show: 'bar', max: 5, color: 'blue' }), C.num('b', b, undefined, { show: 'bar', max: 5, color: 'blue' }), C.num('c', c, undefined, { show: 'bar', max: 5, color: 'blue' }), C.calc('avg', _('التقييم', 'Score'), `if(empty(prop("${a}")), empty(), round((prop("${a}") + prop("${b}") + prop("${c}")) / 3, 1))`, { show: 'ring', max: 5, color: 'green' }),
        C.date('next', _('الخطوة الجاية', 'Next step')), C.mail('mail', _('الإيميل', 'Email')), C.phone('tel', _('التليفون', 'Phone')), C.url('work', _('أعماله', 'Portfolio')), C.files('cv', _('السيرة الذاتية', 'CV')), C.text('why', _('ليه عايز ينضم؟', 'Why join us?')), C.made('at', _('قدّم يوم', 'Applied on')),
      ],
      views: [
        view('board', _('المراحل', 'Stages'), { group: { p: 'st' }, shown: ['job', 'avg', 'next'] }),
        view('table', _('مقارنة', 'Compare'), { filter: all(is('st', 'not_in', ['no'])), group: { p: 'job' }, sorts: [{ p: 'avg', d: 'desc' }], shown: ['avg', 'a', 'b', 'c', 'st', 'next'], hidden: ['job', 'mail', 'tel', 'cv', 'work', 'why', 'at', 'src'] }),
        chart(_('جايين منين', 'Sources'), { kind: 'donut', x: { p: 'src' }, y: { fn: 'count_all' }, legend: true }),
        form(_('فورم التقديم', 'Application form'), { title: _('انضم لفريقنا', 'Join our team'), desc: _('بنقرا كل طلب، وبنرد خلال أسبوع.', 'We read every application and answer within a week.'), icon: '👋', color: 'purple', who: 'web', submit: _('ابعت طلبي', 'Send my application'), thanks: _('وصلنا طلبك. هنكلمك خلال أسبوع.', 'We have your application. You will hear from us within a week.'), qs: [{ p: 'title', title: _('اسمك', 'Your name'), req: true }, { p: 'mail', title: _('إيميلك', 'Your email'), req: true }, { p: 'tel', title: _('رقمك', 'Your phone') }, { p: 'job', title: _('الوظيفة', 'Role'), req: true }, { p: 'work', title: _('لينك لأعمالك', 'A link to your work') }, { p: 'cv', title: _('السيرة الذاتية', 'Your CV'), max: 1 }, { p: 'why', title: _('ليه عايز تنضم لينا؟', 'Why do you want to join us?'), long: true }] }),
      ],
      rows: [
        [_('ريم الشافعي', 'Reem Sharp'), { st: 'meet', job: 0, src: 'ref', a: 4, b: 5, c: 4, next: 2, mail: 'reem@example.com', work: 'https://example.com/reem' }, { ago: 9 }], [_('زياد مراد', 'Ziad Moore'), { st: 'test', job: 1, src: 'link', a: 5, b: 4, c: 5, next: 1, mail: 'ziad@example.com' }, { ago: 14 }], [_('ملك عبد الرحمن', 'Malak Adams'), { st: 'call', job: 0, src: 'site', next: 0, mail: 'malak@example.com' }, { ago: 4 }], [_('عمرو جلال', 'Amr Gale'), { st: 'new', job: 1, src: 'site', mail: 'amr@example.com' }, { ago: 1 }], [_('دينا فؤاد', 'Dina Foster'), { st: 'new', job: 0, src: 'link', mail: 'dina@example.com' }, { ago: 0 }], [_('حسام نبيل', 'Hossam Neal'), { st: 'offer', job: 1, src: 'ref', a: 5, b: 5, c: 4, next: 3, mail: 'hossam@example.com' }, { ago: 21 }], [_('لبنى سعد', 'Lobna Shaw'), { st: 'no', job: 0, src: 'other', a: 2, b: 3, c: 2, mail: 'lobna@example.com' }, { ago: 18 }],
      ],
      tpls: [{ title: '', icon: '🧑‍💼', vals: { st: 'new' }, def: true, body: [h2(_('المكالمة الأولى', 'First call')), li(_('إيه اللي شدّك في الوظيفة؟', 'What drew you to the role?')), li(_('متاح تبدأ إمتى؟', 'When could you start?')), h2(_('المقابلة', 'Interview')), table([[_('السؤال', 'Question'), _('ملاحظات', 'Notes'), _('من 5', 'Out of 5')], [_('احكيلي عن شغلانة فشلت', 'Tell me about something that failed'), '', ''], [_('إزاي بترتب أولوياتك؟', 'How do you set priorities?'), '', ''], [_('علّمني حاجة في 5 دقايق', 'Teach me something in five minutes'), '', '']]), h2(_('رأيي', 'My view')), say()] }],
    })
    return [
      t.show(jobs), t.show(cands),
      t.how(_('انشر فورم التقديم من زرار المشاركة فوقه.', 'Publish the application form with its Share button.'), _('اسحب المرشح للمرحلة الجاية بعد كل خطوة.', 'Drag a candidate along after each step.'), _('كل واحد في المقابلة يكتب رأيه قبل ما يسمع رأي زميله.', 'Interviewers write their view before hearing each other’s.')),
    ]
  },
}

const newhire: Tpl = {
  key: 'newhire', cat: 'team', icon: '🌱', cover: 'desk:55',
  name: ['خطة الموظف الجديد', 'New starter plan'],
  text: ['أول 30 يوم مترتبين يوم بيوم، مع الناس اللي يقابلهم والحسابات اللي يفتحها.', 'The first 30 days laid out, with people to meet and accounts to open.'],
  has: [['مهام مقسمة: اليوم الأول والأسبوع والشهر', 'Tasks by first day, week and month'], ['نسبة اللي خلص', 'Progress at a glance'], ['ناس تقابلهم', 'People to meet'], ['أهداف 30 و60 و90 يوم', '30, 60 and 90-day goals']],
  make: (t) => {
    const { _ } = t
    const steps = t.db('steps', _('الخطوات', 'Steps'), {
      icon: '✅',
      props: [C.title(_('الخطوة', 'Step')), C.sel('when', _('إمتى', 'When'), [['d0', _('قبل ما يوصل', 'Before day one'), 'gray'], ['d1', _('أول يوم', 'Day one'), 'orange'], ['w1', _('أول أسبوع', 'First week'), 'blue'], ['m1', _('أول شهر', 'First month'), 'green']]), C.check('ok', _('تم', 'Done')), C.who('who', _('المسؤول', 'Who')), C.date('by', _('الميعاد', 'By')), C.url('link', _('اللينك', 'Link'))],
      views: [view('table', _('الخطة', 'The plan'), { group: { p: 'when' }, order: ['ok', 'title', 'who', 'by', 'link'], hidden: ['when'], calc: { ok: 'percent_checked' } }), view('board', _('لوحة', 'Board'), { group: { p: 'when' }, shown: ['who', 'by', 'ok'] }), view('table', _('اللي عليّ', 'For me'), { filter: all(is('who', 'in', ['me']), is('ok', 'unchecked')), sorts: [{ p: 'by', d: 'asc' }], hidden: ['when'] })],
      rows: [
        [_('تجهيز اللابتوب والحسابات', 'Set up the laptop and accounts'), { when: 'd0', ok: true, who: 2, by: -2 }, { keep: true }], [_('رسالة ترحيب للفريق', 'Tell the team who is joining'), { when: 'd0', ok: true, who: 1, by: -1 }, { keep: true }],
        [_('جولة في المكتب والتعريف بالفريق', 'Office tour and hellos'), { when: 'd1', ok: true, who: 1, by: 0 }, { keep: true }], [_('قراية دليل الشركة', 'Read the handbook'), { when: 'd1', who: 0, by: 0 }, { keep: true }], [_('غدا مع الفريق', 'Lunch with the team'), { when: 'd1', who: 1, by: 0 }, { keep: true }],
        [_('حضور اجتماع الأسبوع', 'Join the weekly meeting'), { when: 'w1', who: 0, by: 3 }, { keep: true }], [_('أول مهمة صغيرة', 'A first small task'), { when: 'w1', who: 0, by: 4 }, { keep: true }], [_('مقابلة كل زميل 20 دقيقة', '20 minutes with each colleague'), { when: 'w1', who: 0, by: 5 }, { keep: true }],
        [_('استلام أول مشروع كامل', 'Own a first project'), { when: 'm1', who: 0, by: 20 }, { keep: true }], [_('مراجعة أول شهر مع المدير', 'First-month review'), { when: 'm1', who: 1, by: 30 }, { keep: true }],
      ],
    })
    const meet = t.db('meet', _('ناس تقابلهم', 'People to meet'), {
      icon: '👋',
      props: [C.title(_('الاسم', 'Name')), C.text('job', _('الدور', 'Role')), C.text('ask', _('اسأله عن', 'Ask about')), C.check('ok', _('قابلته', 'Met'))],
      views: [view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['job', 'ask', 'ok'] }), view('table', _('جدول', 'Table'), {})],
      rows: [[t.cast(1), { job: _('مديرة الحملات', 'Campaign lead'), ask: _('أصعب حملة عملتها', 'Her hardest campaign'), ok: true }, { icon: '🎯' }], [t.cast(2), { job: _('الداتا', 'Data'), ask: _('إزاي بنقيس النجاح', 'How we measure success') }, { icon: '📊' }], [t.cast(3), { job: _('التصميم', 'Design'), ask: _('شكل رسايلنا', 'How our messages look') }, { icon: '🎨' }]],
    })
    return [
      tip('👋', [T(_('أهلًا بيك معانا! ', 'Welcome! '), 'b'), T(_('الصفحة دي هتمشي معاك أول شهر. خد وقتك واسأل كتير.', 'This page walks with you through the first month. Take your time and ask a lot.'))], 'green'),
      cols([h3(_('بيانات سريعة', 'Quick facts')), li([T(_('مديرك: ', 'Your manager: ')), T(_('نورا', 'Nora'), 'b')]), li([T(_('زميلك المساعد: ', 'Your buddy: ')), T(_('كريم', 'Karim'), 'b')]), li([T(_('أول يوم: ', 'First day: ')), t.date(0)])], [h3(_('محتاج مساعدة؟', 'Need help?')), li(_('مشكلة في حساب: كلم كريم.', 'Account trouble: ask Karim.')), li(_('إجازة أو مرتب: كلم هنا.', 'Leave or pay: ask Hana.')), li(_('أي سؤال تاني: زميلك المساعد.', 'Anything else: your buddy.'))]),
      t.show(steps), t.show(meet),
      h2(_('أهدافك', 'Your goals')), tabs([_('30 يوم', '30 days'), '🌱', [todo(_('فاهم إزاي الشغل بيمشي من أوله لآخره', 'Know how work flows from start to end')), todo(_('سلّمت أول مهمة لوحدك', 'Delivered a first task alone'))]], [_('60 يوم', '60 days'), '🌿', [todo(_('ماسك مشروع كامل', 'Running a full project')), todo(_('اقترحت تحسين واحد على الأقل', 'Suggested at least one improvement'))]], [_('90 يوم', '90 days'), '🌳', [todo(_('الفريق بيرجعلك في مجالك', 'The team comes to you in your area')), todo(_('راجعت أهداف السنة مع مديرك', 'Reviewed the year’s goals with your manager'))]]),
      line(), t.how(_('كرر الصفحة لكل موظف جديد وغيّر الاسم والتواريخ.', 'Duplicate the page for each new starter and change the name and dates.'), _('شاركها معاه قبل أول يوم.', 'Share it before day one.'), _('افتحوها سوا في آخر كل أسبوع.', 'Open it together at the end of each week.')),
    ]
  },
}

const leave: Tpl = {
  key: 'leave', cat: 'team', icon: '🏖️', cover: 'beach:55', opt: { full: true },
  name: ['الإجازات والأرصدة', 'Leave requests'],
  text: ['فورم طلب إجازة، موافقة بضغطة، رصيد كل واحد بيتحسب، وتقويم بيقول مين غايب.', 'A leave form, one-press approval, a balance for each person and a calendar of who is away.'],
  has: [['فورم طلب إجازة', 'A leave form'], ['الرصيد بيتخصم لوحده', 'Balances work themselves out'], ['تقويم الغياب', 'An away calendar'], ['تنبيه لصاحب الطلب بعد الموافقة', 'A note to the person once approved']],
  make: (t) => {
    const { _ } = t, when = _('من وإلى', 'Dates'), st = _('الحالة', 'Status'), days = _('الأيام', 'Days'), yr = _('الرصيد السنوي', 'Yearly days'), used = _('استخدم', 'Used'), yes = _('موافقة', 'Approved'), cut = _('أيام محسوبة', 'Days counted'), kind = _('النوع', 'Kind'), year = _('سنوية', 'Annual')
    const people = t.db('team', _('الأرصدة', 'Balances'), {
      icon: '👥',
      props: [C.title(_('الاسم', 'Name')), C.num('year', yr), C.rel('reqs', _('الطلبات', 'Requests'), 'reqs', { back: 'emp' }), C.roll('used', used, 'reqs', 'cut', 'sum'), C.calc('left', _('الباقي', 'Left'), `prop("${yr}") - prop("${used}")`, { show: 'bar', max: 21, color: 'green' })],
      views: [view('table', _('جدول', 'Table'), { hidden: ['reqs'], order: ['title', 'left', 'used', 'year'], widths: { title: 150, left: 130, used: 100, year: 120 }, sorts: [{ p: 'left', d: 'asc' }] })],
      rows: [1, 2, 3, 4, 5].map((n) => [t.cast(n), { year: 21 }]),
    })
    const reqs = t.db('reqs', _('طلبات الإجازة', 'Requests'), {
      icon: '🏖️',
      props: [
        C.title(_('السبب', 'Reason')), C.rel('emp', _('الموظف', 'Person'), 'team', { back: 'reqs', one: true }), C.sel('kind', kind, [['year', year, 'blue'], ['sick', _('مرضية', 'Sick'), 'orange'], ['home', _('من البيت', 'From home'), 'gray']]), C.date('when', when),
        C.calc('days', days, `if(empty(prop("${when}")), 0, dateBetween(dateEnd(prop("${when}")), dateStart(prop("${when}")), "days") + 1)`), C.stage('st', st, [['ask', _('مستني موافقة', 'Waiting'), 'yellow', 'todo'], ['yes', yes, 'green', 'done'], ['no', _('مرفوضة', 'Declined'), 'red', 'done']]),
        C.calc('cut', cut, `if(prop("${st}") == "${yes}" and prop("${kind}") == "${year}", prop("${days}"), 0)`), C.by('by', _('طلبها', 'Asked by')),
        C.button('ok', _('موافقة سريعة', 'Quick approval'), _('وافق', 'Approve'), [{ id: 'a1', k: 'set', p: 'st', v: 'yes' } as any], 'green'),
      ],
      views: [
        view('table', _('مستنية موافقة', 'Waiting'), { filter: all(is('st', 'in', ['ask'])), sorts: [{ p: 'when', d: 'asc' }], order: ['title', 'emp', 'when', 'days', 'kind', 'ok'], hidden: ['cut', 'st', 'by'] }),
        view('calendar', _('مين غايب', 'Who is away'), { dateProp: 'when', filter: all(is('st', 'not_in', ['no'])), shown: ['emp', 'kind'] }),
        view('table', _('كل الطلبات', 'All requests'), { hidden: ['cut', 'ok', 'by'], sorts: [{ p: 'when', d: 'desc' }] }),
        form(_('اطلب إجازة', 'Ask for leave'), { title: _('اطلب إجازة', 'Ask for leave'), desc: _('الرد خلال يومين شغل.', 'You will hear back within two working days.'), icon: '🏖️', color: 'blue', who: 'ws', submit: _('ابعت الطلب', 'Send request'), thanks: _('الطلب وصل. هيجيلك تنبيه بالرد.', 'Request sent. You will get a note with the answer.'), qs: [{ p: 'emp', title: _('اسمك', 'Your name'), req: true }, { p: 'kind', title: _('نوع الإجازة', 'Kind of leave'), req: true }, { p: 'when', title: _('من وإلى', 'From and to'), req: true }, { p: 'title', title: _('السبب باختصار', 'Reason, in short'), req: true }] }),
      ],
      rows: [
        [_('سفر مع العيلة', 'Family trip'), { emp: 0, kind: 'year', when: [9, 13], st: 'ask' }], [_('ظرف عائلي', 'Family matter'), { emp: 3, kind: 'year', when: [4, 4], st: 'ask' }], [_('راحة', 'Rest'), { emp: 1, kind: 'year', when: [-2, 2], st: 'yes' }], [_('برد', 'A cold'), { emp: 2, kind: 'sick', when: [-1, 0], st: 'yes' }], [_('شغل من البيت', 'Working from home'), { emp: 4, kind: 'home', when: [1, 1], st: 'yes' }], [_('إجازة صيف', 'Summer break'), { emp: 2, kind: 'year', when: [-60, -51], st: 'yes' }], [_('مشوار حكومي', 'Paperwork'), { emp: 0, kind: 'year', when: [-22, -22], st: 'yes' }], [_('أيام متتالية وقت الحملة', 'Days during the campaign'), { emp: 3, kind: 'year', when: [-15, -12], st: 'no' }],
      ],
      autos: [{ name: _('بلّغ صاحب الطلب بالرد', 'Tell the person the answer'), triggers: [{ k: 'edited', p: 'st', c: 'in', v: ['yes', 'no'] }], actions: [{ id: 'n1', k: 'notify', to: [], toProp: 'by', msg: _('طلب إجازتك اتراجع. افتحه وشوف الرد.', 'Your leave request was answered. Open it to see.') }] as any }],
    })
    return [
      t.look(reqs, ...dash(_('النهارده', 'Today'), [{ of: [[1, count(_('غايبين النهارده', 'Away today'), all(is('st', 'in', ['yes']), is('kind', 'not_in', ['home']), is('when', 'on', 'today')), undefined, 'orange')], [1, count(_('شغالين من البيت الأسبوع ده', 'From home this week'), all(is('kind', 'in', ['home']), is('when', 'rel', { dir: 'this', unit: 'week' })), undefined, 'blue')], [1, count(_('مستنية موافقة', 'Waiting for approval'), all(is('st', 'in', ['ask'])), undefined, 'green')]] }])),
      t.show(reqs),
      cols({ w: 1.3, b: [t.show(people)] }, { w: 1, b: [h3(_('قواعد بسيطة', 'House rules')), li(_('أكتر من 3 أيام؟ اطلبها قبلها بأسبوعين.', 'More than three days? Ask two weeks ahead.')), li(_('المرضية مش بتتخصم من الرصيد السنوي.', 'Sick days do not come off the yearly balance.')), li(_('اتفق مع زميل يغطي مكانك واكتب اسمه في الطلب.', 'Agree on cover and name the colleague in the request.')), li(_('الرصيد الباقي يترحّل 5 أيام بس للسنة الجاية.', 'Up to five unused days move to next year.'))] }),
      t.how(_('ضيف فريقك في جدول الأرصدة ورصيد كل واحد.', 'Add your team to Balances with their yearly days.'), _('ابعت لينك فورم "اطلب إجازة" للفريق.', 'Share the “Ask for leave” form with the team.'), _('الموافقة بتخصم الأيام وتبعت تنبيه لوحدها.', 'Approving takes the days off the balance and sends the note.')),
    ]
  },
}
void N; void any
export const TEAM: Tpl[] = [wiki, meetings, hiring, newhire, leave]
