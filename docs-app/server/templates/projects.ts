import { all, C, card, chart, cols, count, dash, form, h2, h3, is, li, say, T, table, tip, todo, view, type Tpl } from './kit.ts'

const projects: Tpl = {
  key: 'projects', cat: 'projects', icon: '🚀', cover: 'workspace', opt: { full: true },
  name: ['المشاريع والمهام', 'Projects & tasks'],
  text: ['المشاريع ومهامها متوصلين ببعض: كل مهمة تخلص بتزوّد نسبة المشروع لوحدها.', 'Projects and their tasks, joined up: finish a task and the project’s progress moves by itself.'],
  has: [['نسبة إنجاز بتتحسب من المهام', 'Progress worked out from tasks'], ['مهام فرعية ومهام مستنية غيرها', 'Sub-tasks and dependencies'], ['خط زمني لكل المشاريع', 'A timeline of every project'], ['عرض "بتاعتي" لكل واحد في الفريق', 'A “Mine” view for each person']],
  make: (t) => {
    const { _ } = t
    const proj = t.db('proj', _('المشاريع', 'Projects'), {
      icon: '🚀',
      props: [
        C.title(_('المشروع', 'Project')), C.stage('st', _('الحالة', 'Status'), [['plan', _('بيتخطط', 'Planning'), 'gray', 'todo'], ['go', _('شغال', 'In progress'), 'blue', 'doing'], ['hold', _('واقف', 'On hold'), 'yellow', 'doing'], ['done', _('خلص', 'Done'), 'green', 'done']]),
        C.who('who', _('المسؤول', 'Lead')), C.date('when', _('المدة', 'Dates')), C.sel('pr', _('الأولوية', 'Priority'), [['h', _('عالية', 'High'), 'red'], ['m', _('متوسطة', 'Medium'), 'yellow'], ['l', _('عادية', 'Low'), 'gray']]),
        C.rel('tasks', _('المهام', 'Tasks'), 'tasks', { back: 'proj' }), C.roll('pct', _('الإنجاز', 'Progress'), 'tasks', 'done', 'percent_checked', { show: 'bar', color: 'green' }), C.roll('n', _('عدد المهام', 'Task count'), 'tasks', 'title', 'count_all'),
      ],
      views: [
        view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['st', 'who', 'when', 'pct'], filter: all(is('st', 'not_in', ['g:done'])) }),
        view('timeline', _('الخط الزمني', 'Timeline'), { dateProp: 'when', zoom: 'month', shown: ['pct'], hidden: ['tasks', 'n', 'pr'] }),
        view('table', _('كل المشاريع', 'All projects'), { order: ['title', 'st', 'pr', 'who', 'when', 'pct', 'n'], hidden: ['tasks'], calc: { title: 'count_all' } }),
      ],
      rows: [
        [_('موقع الشركة الجديد', 'New company website'), { st: 'go', who: 1, when: [-12, 24], pr: 'h' }, { icon: '🌐', body: [tip('🎯', _('**النتيجة المطلوبة:** موقع أسرع، ونموذج تواصل بيوصل لفريق المبيعات على طول.', '**What done looks like:** a faster site, with a contact form that reaches sales right away.'), 'orange'), h3(_('قرارات', 'Decisions')), li(_('هنبدأ بالعربي، والإنجليزي بعده بأسبوعين.', 'Arabic first, English two weeks later.')), h3(_('مخاطر', 'Risks')), li(_('الصور لسه محتاجة تصوير.', 'Photos still have to be taken.'))] }],
        [_('ربط نظام المخزون', 'Connect the stock system'), { st: 'go', who: 2, when: [-5, 16], pr: 'h' }, { icon: '🔌' }],
        [_('تدريب فريق خدمة العملاء', 'Train the support team'), { st: 'plan', who: 3, when: [14, 35], pr: 'm' }, { icon: '🎧' }],
        [_('هوية رمضان', 'Ramadan identity'), { st: 'hold', who: 4, when: [5, 40], pr: 'm' }, { icon: '🌙' }],
        [_('نقل السجلات القديمة', 'Move the old records'), { st: 'done', who: 5, when: [-40, -15], pr: 'l' }, { icon: '🗄️' }],
      ],
      tpls: [{ title: '', icon: '🚀', vals: { st: 'plan', who: 0 }, def: true, body: [tip('🎯', _('**النتيجة المطلوبة:** إيه اللي هيبقى موجود لما نخلص؟', '**What done looks like:** what will exist when we finish?'), 'orange'), h3(_('جوه المشروع وبره المشروع', 'In and out of scope')), cols([card([say(_('جوه', 'In')), li('')], 'green')], [card([say(_('بره', 'Out')), li('')], 'red')]), h3(_('قرارات', 'Decisions')), li(''), h3(_('مخاطر', 'Risks')), li('')] }],
    })
    const done = _('الحالة', 'Status')
    const tasks = t.db('tasks', _('المهام', 'Tasks'), {
      icon: '✅', sub: true, dep: true,
      props: [
        C.title(_('المهمة', 'Task')), C.stage('st', done, [['todo', _('لسه', 'To do'), 'gray', 'todo'], ['go', _('شغالين عليها', 'Doing'), 'blue', 'doing'], ['check', _('مراجعة', 'Review'), 'yellow', 'doing'], ['done', _('خلصت', 'Done'), 'green', 'done']]),
        C.who('who', _('المسؤول', 'Assignee')), C.date('due', _('التسليم', 'Due')), C.sel('pr', _('الأولوية', 'Priority'), [['h', _('عالية', 'High'), 'red'], ['m', _('متوسطة', 'Medium'), 'yellow'], ['l', _('عادية', 'Low'), 'gray']]),
        C.rel('proj', _('المشروع', 'Project'), 'proj', { back: 'tasks', one: true }), C.num('h', _('ساعات', 'Hours')),
        C.calc('done', _('خلصت؟', 'Done?'), `prop("${done}") == "${_('خلصت', 'Done')}"`),
        C.calc('left', _('فاضل', 'Time left'), `if(empty(prop("${_('التسليم', 'Due')}")) or prop("${done}") == "${_('خلصت', 'Done')}", "", ifs(dateBetween(prop("${_('التسليم', 'Due')}"), today(), "days") < 0, "${_('متأخرة', 'Late')}", dateBetween(prop("${_('التسليم', 'Due')}"), today(), "days") == 0, "${_('النهارده', 'Today')}", format(dateBetween(prop("${_('التسليم', 'Due')}"), today(), "days")) + "${_(' يوم', ' days')}"))`),
      ],
      views: [
        view('board', _('لوحة', 'Board'), { group: { p: 'st' }, shown: ['proj', 'who', 'due', 'pr'] }),
        view('table', _('بتاعتي', 'Mine'), { filter: all(is('who', 'in', ['me']), is('st', 'not_in', ['g:done'])), sorts: [{ p: 'due', d: 'asc' }], order: ['title', 'st', 'due', 'left', 'pr', 'proj'], hidden: ['done', 'h', 'who', 'up', 'subs', 'waits', 'holds'] }),
        view('table', _('حسب المشروع', 'By project'), { group: { p: 'proj' }, order: ['title', 'st', 'who', 'due', 'left', 'pr', 'h'], hidden: ['done', 'proj', 'up', 'subs', 'waits', 'holds'], calc: { h: 'sum' }, colors: [{ f: is('left', 'is', _('متأخرة', 'Late')), color: 'red', on: 'prop' }] }),
        view('timeline', _('خط زمني', 'Timeline'), { dateProp: 'due', zoom: 'biweek', shown: ['who'], hidden: ['done', 'left', 'h', 'up', 'subs', 'waits', 'holds', 'proj', 'pr'] }),
        view('calendar', _('تقويم', 'Calendar'), { dateProp: 'due', shown: ['who', 'st'] }),
      ],
      rows: [
        [_('اختيار شركة التصميم', 'Pick a design studio'), { st: 'done', who: 1, due: [-12, -9], pr: 'h', proj: 0, h: 6 }],
        [_('كتابة نصوص الصفحات', 'Write the page copy'), { st: 'go', who: 0, due: [-2, 4], pr: 'h', proj: 0, h: 14 }],
        [_('الصفحة الرئيسية', 'Home page'), { st: 'check', who: 0, due: [-2, 1], pr: 'm', proj: 0, h: 5, up: 1 }],
        [_('صفحة الأسعار', 'Pricing page'), { st: 'todo', who: 3, due: [2, 4], pr: 'm', proj: 0, h: 4, up: 1 }],
        [_('برمجة القوالب', 'Build the page templates'), { st: 'todo', who: 2, due: [5, 14], pr: 'h', proj: 0, h: 30, waits: 1 }],
        [_('تجربة على الموبايل', 'Try it on phones'), { st: 'todo', who: 4, due: [15, 18], pr: 'm', proj: 0, h: 8, waits: 4 }],
        [_('مراجعة صلاحيات الربط', 'Check access rights'), { st: 'done', who: 2, due: -3, pr: 'h', proj: 1, h: 3 }],
        [_('مزامنة الكميات كل ساعة', 'Sync quantities hourly'), { st: 'go', who: 5, due: [-1, 6], pr: 'h', proj: 1, h: 20 }],
        [_('تنبيه لما صنف يخلص', 'Alert when an item runs out'), { st: 'todo', who: 0, due: 9, pr: 'm', proj: 1, h: 6, waits: 7 }],
        [_('جدول التدريب', 'Training schedule'), { st: 'todo', who: 3, due: 15, pr: 'm', proj: 2, h: 4 }],
        [_('نقل ملفات 2025', 'Move the 2025 files'), { st: 'done', who: 5, due: -18, pr: 'l', proj: 4, h: 12 }],
      ],
      autos: [],
      tpls: [{ title: '', icon: '✅', vals: { st: 'todo', who: 0 }, def: true, body: [h3(_('المطلوب', 'What is needed')), say(), h3(_('خطوات', 'Steps')), todo(''), todo('')] }],
    })
    const open = all(is('st', 'not_in', ['g:done']))
    return [
      cols({ w: 1.6, b: [t.look(tasks, ...dash(_('نظرة سريعة', 'At a glance'), [{ of: [[1, count(_('مهام مفتوحة', 'Open tasks'), open)], [1, count(_('عليّ أنا', 'On my plate'), all(is('who', 'in', ['me']), is('st', 'not_in', ['g:done'])), undefined, 'blue')], [1, count(_('متأخرة', 'Late'), all(is('left', 'is', _('متأخرة', 'Late'))), undefined, 'red')]] }]))] }, { w: 1, b: [t.how(_('ضيف مشروع، وبعدها ضيف مهامه واختار المشروع في كل مهمة.', 'Add a project, then add its tasks and choose the project in each one.'), _('نسبة الإنجاز بتزيد كل ما مهمة تخلص.', 'Progress goes up each time a task is finished.'), _('لو مهمة مستنية مهمة تانية، وصّلهم بالسهم في الخط الزمني.', 'If a task waits for another, join them with an arrow on the timeline.')), t.button(_('مهمة جديدة', 'New task'), 'plus', [t.adds(tasks)], 'blue')] }),
      t.show(proj), t.show(tasks),
    ]
  },
}

const roadmap: Tpl = {
  key: 'roadmap', cat: 'projects', icon: '🗺️', cover: 'g:sea', opt: { full: true },
  name: ['خطة تطوير المنتج', 'Product roadmap'],
  text: ['رتّب أفكار المنتج بالأرقام مش بالصوت العالي، ووضّح للكل إيه اللي دلوقتي وإيه اللي بعده.', 'Rank product ideas by numbers instead of volume, and show everyone what is now, next and later.'],
  has: [['درجة RICE بتتحسب لكل فكرة', 'A RICE score for each idea'], ['دلوقتي، الجاي، بعدين', 'Now, next and later'], ['فورم للأفكار من الفريق والعملاء', 'A form for ideas from the team and customers'], ['خط زمني بالربع', 'A timeline by quarter']],
  make: (t) => {
    const { _ } = t, reach = _('هيوصل لكام', 'Reach'), impact = _('التأثير', 'Impact'), sure = _('متأكدين قد إيه', 'Confidence'), work = _('المجهود (أسابيع)', 'Effort (weeks)')
    const db = t.db('items', _('الأفكار والمزايا', 'Ideas and features'), {
      icon: '🧭',
      props: [
        C.title(_('الميزة', 'Feature')), C.stage('st', _('الحالة', 'Status'), [['new', _('فكرة', 'Idea'), 'gray', 'todo'], ['look', _('بندرسها', 'Exploring'), 'yellow', 'todo'], ['make', _('بتتبني', 'Building'), 'blue', 'doing'], ['test', _('بتتجرب', 'In testing'), 'purple', 'doing'], ['live', _('نزلت', 'Shipped'), 'green', 'done']]),
        C.sel('when', _('إمتى', 'When'), [['now', _('دلوقتي', 'Now'), 'green'], ['next', _('الجاي', 'Next'), 'blue'], ['later', _('بعدين', 'Later'), 'gray']]),
        C.sel('area', _('الجزء', 'Area'), [['app', _('التطبيق', 'App'), 'purple'], ['pay', _('الدفع', 'Payments'), 'orange'], ['ops', _('التشغيل', 'Operations'), 'brown'], ['rep', _('التقارير', 'Reports'), 'pink']]),
        C.num('r', reach, 'commas', { desc: _('عدد العملاء في الشهر', 'Customers a month') }), C.num('i', impact, undefined, { desc: _('من 1 لـ 3', 'From 1 to 3') }), C.num('c', sure, 'percent'), C.num('e', work),
        C.calc('score', _('الدرجة', 'Score'), `if(empty(prop("${work}")) or prop("${work}") == 0, empty(), round(prop("${reach}") * prop("${impact}") * prop("${sure}") / prop("${work}") / 100, 1))`, { show: 'bar', color: 'orange', max: 60 }),
        C.date('dates', _('الفترة', 'Dates')), C.who('who', _('المسؤول', 'Owner')), C.text('src', _('مين طلبها', 'Asked by')),
      ],
      views: [
        view('board', _('دلوقتي والجاي', 'Now, next, later'), { group: { p: 'when' }, shown: ['area', 'st', 'score'], sorts: [{ p: 'score', d: 'desc' }] }),
        view('table', _('الترتيب', 'Ranking'), { sorts: [{ p: 'score', d: 'desc' }], order: ['title', 'score', 'r', 'i', 'c', 'e', 'st', 'area'], hidden: ['when', 'dates', 'who', 'src'], filter: all(is('st', 'not_in', ['g:done'])) }),
        view('timeline', _('الخط الزمني', 'Timeline'), { dateProp: 'dates', zoom: 'quarter', group: { p: 'area' }, shown: ['st'], hidden: ['r', 'i', 'c', 'e', 'src', 'score', 'when'] }),
        view('list', _('نزلت', 'Shipped'), { filter: all(is('st', 'in', ['g:done'])), shown: ['area', 'dates'] }),
        form(_('اقترح ميزة', 'Suggest a feature'), { title: _('نفسك في إيه في المنتج؟', 'What would you like the product to do?'), icon: '💡', color: 'blue', who: 'ws', submit: _('ابعت', 'Send'), thanks: _('شكراً، هنراجعها الأسبوع ده.', 'Thank you. We look at new ideas every week.'), qs: [{ p: 'title', title: _('الفكرة في سطر', 'The idea in one line'), req: true }, { p: 'area', title: _('في أنهي جزء؟', 'Which area is it for?') }, { p: 'src', title: _('اسمك أو اسم العميل', 'Your name or the customer’s') }] }),
      ],
      rows: [
        [_('إعادة الطلب بضغطة', 'Order again in one tap'), { st: 'make', when: 'now', area: 'app', r: 9000, i: 2, c: 0.8, e: 3, dates: [-10, 12], who: 1, src: _('استبيان نوفمبر', 'November survey') }, { icon: '🔁' }],
        [_('الدفع بالتقسيط', 'Pay in instalments'), { st: 'look', when: 'next', area: 'pay', r: 5200, i: 3, c: 0.5, e: 6, dates: [20, 60], who: 2 }, { icon: '💳' }],
        [_('تتبع المندوب على الخريطة', 'Follow the driver on a map'), { st: 'test', when: 'now', area: 'app', r: 12000, i: 2, c: 0.9, e: 5, dates: [-30, 5], who: 3 }, { icon: '🛵' }],
        [_('تقرير المبيعات اليومي', 'Daily sales report'), { st: 'new', when: 'next', area: 'rep', r: 60, i: 3, c: 0.9, e: 1, dates: [14, 24], who: 4, src: _('مديرين الفروع', 'Branch managers') }, { icon: '📊' }],
        [_('الوضع الغامق', 'Dark mode'), { st: 'new', when: 'later', area: 'app', r: 7000, i: 1, c: 0.7, e: 2, dates: [70, 84] }, { icon: '🌙' }],
        [_('جدولة الورديات', 'Shift planning'), { st: 'look', when: 'later', area: 'ops', r: 120, i: 2, c: 0.6, e: 4, dates: [60, 95], who: 5 }, { icon: '📅' }],
        [_('حفظ أكتر من عنوان', 'Save more than one address'), { st: 'live', when: 'now', area: 'app', r: 8000, i: 2, c: 1, e: 2, dates: [-60, -44], who: 1 }, { icon: '📍' }],
      ],
      tpls: [{ title: '', icon: '💡', vals: { st: 'new', when: 'later' }, def: true, body: [h3(_('المشكلة', 'The problem')), say(_('مين عنده المشكلة دي؟ وبتحصل كام مرة؟', 'Who has it, and how often?')), h3(_('الحل المقترح', 'What we could do')), say(), h3(_('هنعرف منين إنها نجحت؟', 'How will we know it worked?')), say()] }],
    })
    return [
      cols([tip('🧭', _('**اتجاهنا السنة دي:** الطلب يخلص في أقل من دقيقة.', '**Where we are heading this year:** an order takes under a minute.'), 'blue')], [t.how(_('اكتب الأرقام الأربعة، والدرجة هتترتب لوحدها.', 'Fill in the four numbers and the ranking sorts itself.'), _('راجع عمود "دلوقتي" كل أسبوع، والباقي كل شهر.', 'Go over “Now” each week and the rest each month.'), _('ابعت لينك الفورم للفريق عشان الأفكار تيجي في مكان واحد.', 'Send the form link round so ideas land in one place.'))]),
      t.show(db),
    ]
  },
}

const bugs: Tpl = {
  key: 'bugs', cat: 'projects', icon: '🐞', cover: 'g:night', opt: { full: true },
  name: ['متابعة الأعطال', 'Bug tracker'],
  text: ['أي حد يبلّغ عن عطل من فورم، والفريق يرتبه حسب الخطورة ويتابعه لحد ما يتقفل.', 'Anyone reports a problem through a form; the team ranks it by severity and follows it until it is closed.'],
  has: [['فورم بلاغ بأسئلة حسب الإجابة', 'A report form that adapts to answers'], ['رقم لكل عطل', 'A number for each bug'], ['المدة لحد الحل بتتحسب', 'Time to fix worked out'], ['تاريخ الإغلاق بيتسجل لوحده', 'Close date filled in by itself']],
  make: (t) => {
    const { _ } = t, seen = _('البلاغ', 'Reported'), shut = _('اتقفل', 'Closed')
    const db = t.db('bugs', _('الأعطال', 'Bugs'), {
      icon: '🐞',
      props: [
        C.title(_('العطل', 'Bug')), C.no('no', _('الرقم', 'ID'), 'BUG'), C.stage('st', _('الحالة', 'Status'), [['new', _('جديد', 'New'), 'red', 'todo'], ['ack', _('اتأكد', 'Confirmed'), 'orange', 'todo'], ['fix', _('بيتصلح', 'Being fixed'), 'blue', 'doing'], ['test', _('بيتجرب', 'Testing'), 'purple', 'doing'], ['done', _('اتحل', 'Fixed'), 'green', 'done'], ['no', _('مش عطل', 'Not a bug'), 'gray', 'done']]),
        C.sel('sev', _('الخطورة', 'Severity'), [['1', _('موقفة الشغل', 'Blocks work'), 'red'], ['2', _('كبيرة', 'Major'), 'orange'], ['3', _('متوسطة', 'Medium'), 'yellow'], ['4', _('شكلية', 'Cosmetic'), 'gray']]),
        C.sel('where', _('فين', 'Where'), [['ios', 'iPhone', 'gray'], ['and', 'Android', 'green'], ['web', _('الموقع', 'Website'), 'blue'], ['dash', _('لوحة التحكم', 'Dashboard'), 'purple']]),
        C.who('who', _('عليه', 'Assignee')), C.date('at', seen), C.date('shut', shut), C.calc('days', _('أيام لحد الحل', 'Days to fix'), `if(empty(prop("${shut}")), empty(), dateBetween(prop("${shut}"), prop("${seen}"), "days"))`),
        C.text('steps', _('الخطوات', 'Steps')), C.files('shot', _('صورة', 'Screenshot')), C.mail('mail', _('إيميل المبلّغ', 'Reporter’s email')),
      ],
      views: [
        view('board', _('المراحل', 'By stage'), { group: { p: 'st' }, shown: ['no', 'sev', 'where', 'who'], sorts: [{ p: 'sev', d: 'asc' }], colorCols: true }),
        view('table', _('المفتوح', 'Open'), { filter: all(is('st', 'not_in', ['g:done'])), sorts: [{ p: 'sev', d: 'asc' }, { p: 'at', d: 'asc' }], order: ['no', 'title', 'sev', 'st', 'where', 'who', 'at', 'steps'], hidden: ['shut', 'days', 'shot', 'mail'] }),
        view('table', _('حسب الخطورة', 'By severity'), { group: { p: 'sev' }, order: ['no', 'title', 'st', 'where', 'who', 'at', 'days'], hidden: ['steps', 'shot', 'mail', 'shut', 'sev'] }),
        form(_('بلّغ عن عطل', 'Report a bug'), { title: _('إيه اللي مش شغال؟', 'What is not working?'), desc: _('كل ما التفاصيل أوضح، الحل أسرع.', 'The clearer the details, the quicker the fix.'), icon: '🐞', color: 'red', who: 'web', submit: _('ابعت البلاغ', 'Send report'), thanks: _('البلاغ وصل للفريق التقني.', 'The technical team has your report.'), qs: [{ p: 'title', title: _('المشكلة في سطر', 'The problem in one line'), req: true }, { p: 'where', title: _('حصلت فين؟', 'Where did it happen?'), req: true }, { p: 'sev', title: _('معطلاك قد إيه؟', 'How badly does it hold you up?'), req: true }, { p: 'steps', title: _('عملت إيه قبلها بالظبط؟', 'What did you do just before?'), long: true }, { p: 'shot', title: _('صورة للشاشة', 'A picture of the screen') }, { p: 'mail', title: _('إيميلك عشان نرد عليك فوراً', 'Your email, so we can answer quickly'), when: all(is('sev', 'in', ['1', '2'])) }] }),
      ],
      rows: [
        [_('زرار الدفع بيعلّق على iPhone', 'Pay button hangs on iPhone'), { st: 'fix', sev: '1', where: 'ios', who: 2, at: -1, steps: _('افتح السلة، اضغط ادفع، الشاشة بتفضل بيضا', 'Open the cart, press pay, the screen stays white') }],
        [_('الإشعارات بتوصل مرتين', 'Notifications arrive twice'), { st: 'ack', sev: '2', where: 'and', who: 5, at: -2 }],
        [_('التقرير الشهري بيحسب يوم زيادة', 'Monthly report counts an extra day'), { st: 'test', sev: '2', where: 'dash', who: 1, at: -6 }],
        [_('اللوجو مقصوص في الوضع الغامق', 'Logo cut off in dark mode'), { st: 'new', sev: '4', where: 'web', at: 0 }],
        [_('البحث مش بيلاقي الكلام بالهمزة', 'Search misses words with a hamza'), { st: 'new', sev: '3', where: 'and', at: -1 }],
        [_('العنوان القديم بيظهر بعد التعديل', 'Old address shows after editing'), { st: 'done', sev: '3', where: 'ios', who: 2, at: -12, shut: -8 }],
        [_('كود الخصم بيتقبل مرتين', 'Discount code accepted twice'), { st: 'done', sev: '1', where: 'web', who: 5, at: -15, shut: -14 }],
        [_('بطء في فتح الطلبات القديمة', 'Old orders open slowly'), { st: 'done', sev: '3', where: 'dash', who: 1, at: -26, shut: -17 }],
      ],
      autos: [{ name: _('سجّل تاريخ الإغلاق', 'Fill in the close date'), triggers: [{ k: 'edited', p: 'st', c: 'in', v: ['g:done'] }], actions: [{ k: 'set', p: 'shut', f: 'today()' }] }],
      tpls: [{ title: '', icon: '🐞', vals: { st: 'new' }, def: true, body: [h3(_('الخطوات', 'Steps')), li(''), h3(_('اللي حصل', 'What happened')), say(), h3(_('اللي المفروض يحصل', 'What should happen')), say(), h3(_('الحل', 'The fix')), say()] }],
    })
    const open = all(is('st', 'not_in', ['g:done']))
    return [
      t.look(db, ...dash(_('الوضع دلوقتي', 'Right now'), [
        { of: [[1, count(_('مفتوح', 'Open'), open)], [1, count(_('موقف الشغل', 'Blocking work'), all(is('sev', 'in', ['1']), is('st', 'not_in', ['g:done'])), undefined, 'red')], [1, count(_('متوسط أيام الحل', 'Average days to fix'), all(is('st', 'in', ['done'])), { fn: 'average', p: 'days' }, 'green')]] },
        { of: [[1, chart(_('المفتوح حسب المكان', 'Open bugs by place'), { kind: 'donut', x: { p: 'where' }, y: { fn: 'count_all' }, legend: true, labels: true }, { filter: open })], [1, chart(_('البلاغات كل أسبوع', 'Reports each week'), { kind: 'column', x: { p: 'at', by: 'week' }, y: { fn: 'count_all' }, split: { p: 'sev' }, legend: true, grid: 'y' })]] },
      ])),
      t.show(db),
      t.how(_('شارك لينك "بلّغ عن عطل" مع الشركة أو العملاء.', 'Share the “Report a bug” link with your company or customers.'), _('رتّب الجديد كل صباح حسب الخطورة وعيّنه لحد.', 'Each morning, rank what is new and give it to someone.'), _('لما الحالة تبقى "اتحل"، تاريخ الإغلاق بيتكتب لوحده.', 'When the status becomes “Fixed”, the close date fills in by itself.')),
    ]
  },
}

const okr: Tpl = {
  key: 'okr', cat: 'projects', icon: '🎯', cover: 'dunes:70', opt: { full: true },
  name: ['أهداف الربع (OKR)', 'Quarterly goals (OKR)'],
  text: ['أهداف قليلة وواضحة، تحت كل هدف نتايج تتقاس، والتقدم بيتحسب من آخر الأرقام.', 'A few clear goals, each with results you can measure. Progress comes from the latest numbers.'],
  has: [['تقدم كل هدف من نتايجه', 'Each goal’s progress from its results'], ['متابعة أسبوعية بالأرقام', 'A weekly check-in'], ['حلقة بنسبة كل هدف', 'A ring for each goal'], ['قالب لمراجعة نهاية الربع', 'An end-of-quarter review']],
  make: (t) => {
    const { _ } = t, from = _('البداية', 'Start'), to = _('المستهدف', 'Target'), now = _('دلوقتي', 'Now')
    const goals = t.db('goals', _('الأهداف', 'Goals'), {
      icon: '🎯',
      props: [
        C.title(_('الهدف', 'Goal')), C.sel('team', _('الفريق', 'Team'), [['mkt', _('التسويق', 'Marketing'), 'pink'], ['prod', _('المنتج', 'Product'), 'blue'], ['cs', _('خدمة العملاء', 'Support'), 'green']]), C.who('who', _('المسؤول', 'Owner')), C.date('q', _('الربع', 'Quarter')),
        C.rel('krs', _('النتايج', 'Results'), 'krs', { back: 'goal' }), C.roll('pct', _('التقدم', 'Progress'), 'krs', 'pct', 'average', { show: 'ring', color: 'green' }),
      ],
      views: [view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['team', 'who', 'pct'] }), view('table', _('جدول', 'Table'), { calc: { pct: 'average' } })],
      rows: [
        [_('العميل يطلب تاني من غير ما نفكّره', 'Customers come back on their own'), { team: 'mkt', who: 1, q: [-30, 60] }, { icon: '🔁' }],
        [_('الطلب يخلص في أقل من دقيقة', 'An order takes under a minute'), { team: 'prod', who: 2, q: [-30, 60] }, { icon: '⚡' }],
        [_('محدش يستنى رد أكتر من ساعة', 'Nobody waits over an hour for an answer'), { team: 'cs', who: 3, q: [-30, 60] }, { icon: '💬' }],
      ],
    })
    const krs = t.db('krs', _('النتايج الرئيسية', 'Key results'), {
      icon: '📏',
      props: [
        C.title(_('النتيجة', 'Result')), C.rel('goal', _('الهدف', 'Goal'), 'goals', { back: 'krs', one: true }), C.num('from', from), C.num('to', to), C.num('now', now),
        C.calc('pct', _('التقدم', 'Progress'), `if(prop("${to}") == prop("${from}"), 0, max(0, min(1, round((prop("${now}") - prop("${from}")) / (prop("${to}") - prop("${from}")), 2))))`, { fmt: 'percent', show: 'bar', color: 'green', max: 1 }),
        C.sel('feel', _('الوضع', 'Outlook'), [['ok', _('ماشي تمام', 'On track'), 'green'], ['risk', _('محتاج انتباه', 'At risk'), 'yellow'], ['off', _('متأخر', 'Off track'), 'red']]), C.who('who', _('المسؤول', 'Owner')), C.edited('ed', _('آخر تحديث', 'Updated')),
      ],
      views: [view('table', _('حسب الهدف', 'By goal'), { group: { p: 'goal' }, hidden: ['goal'], order: ['title', 'pct', 'now', 'to', 'from', 'feel', 'who', 'ed'] }), view('board', _('حسب الوضع', 'By outlook'), { group: { p: 'feel' }, shown: ['pct', 'who'] })],
      rows: [
        [_('نسبة إعادة الطلب خلال 30 يوم', 'Reorders within 30 days (%)'), { goal: 0, from: 28, to: 36, now: 33, feel: 'ok', who: 1 }],
        [_('عدد مشتركين التوصيل الشهري', 'Monthly delivery members'), { goal: 0, from: 400, to: 1500, now: 820, feel: 'risk', who: 4 }],
        [_('متوسط وقت الطلب بالثواني', 'Average order time in seconds'), { goal: 1, from: 140, to: 60, now: 95, feel: 'ok', who: 2 }],
        [_('الطلبات اللي بتقف عند الدفع', 'Orders lost at payment (%)'), { goal: 1, from: 18, to: 8, now: 16, feel: 'off', who: 5 }],
        [_('متوسط وقت أول رد بالدقايق', 'First answer time in minutes'), { goal: 2, from: 190, to: 60, now: 74, feel: 'ok', who: 3 }],
        [_('تقييم الدعم من 5', 'Support rating out of 5'), { goal: 2, from: 4.1, to: 4.6, now: 4.4, feel: 'ok', who: 3 }],
      ],
    })
    const rev = t.page(_('مراجعة نهاية الربع', 'End-of-quarter review'), { icon: '📝', body: [h2(_('وصلنا لفين؟', 'Where did we land?')), table([[_('الهدف', 'Goal'), _('النتيجة', 'Result'), _('ليه؟', 'Why?')], ['', '', ''], ['', '', '']]), h2(_('إيه اللي نكمله؟', 'What do we carry on?')), li(''), h2(_('إيه اللي نبطله؟', 'What do we stop?')), li('')] })
    return [
      cols({ w: 1.5, b: [tip('🧭', [T(_('3 أهداف كفاية. ', 'Three goals are enough. ')), T(_('لو كل حاجة مهمة، يبقى مفيش حاجة مهمة.', 'If everything matters, nothing does.'), 'i')], 'orange')] }, { w: 1, b: [t.how(_('حدّث عمود "دلوقتي" كل يوم أحد.', 'Update the “Now” column every Sunday.'), _('غيّر الوضع لو حاسس إن فيه خطر، حتى لو الرقم كويس.', 'Change the outlook when you feel a risk, even if the number looks fine.'), _('في آخر الربع املا صفحة المراجعة.', 'Fill in the review page when the quarter ends.')), t.link(rev)] }),
      t.show(goals), t.show(krs),
    ]
  },
}
void count
export const PROJECTS: Tpl[] = [projects, roadmap, bugs, okr]
