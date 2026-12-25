import { all, B, C, card, chart, cols, count, dash, form, fold, h2, h3, is, li, say, table, tip, todo, T, view, type Tpl } from './kit.ts'

const campaigns: Tpl = {
  key: 'campaigns', cat: 'marketing', icon: '📣', cover: 'riyadh:60', opt: { full: true },
  name: ['خطة الحملات', 'Campaign plan'],
  text: ['كل حملات الشهر في مكان واحد: مين بيكتبها، هتتبعت إمتى ولمين، وجابت إيه بعد الإرسال.', 'Every campaign of the month in one place: who writes it, when it goes out and to whom, and what it brought in.'],
  has: [['لوحة بمراحل الحملة من الفكرة للإرسال', 'A board from idea to sent'], ['تقويم وخط زمني للإرسال', 'A calendar and a timeline of sends'], ['لوحة مؤشرات بالفتح والطلبات والعائد', 'A dashboard with opens, orders and revenue'], ['بريف جاهز لكل حملة جديدة', 'A ready brief for each new campaign']],
  make: (t) => {
    const { _ } = t
    const brief = [
      tip('🎯', _('**الهدف:** حاجة واحدة بس عايزين العميل يعملها.', '**Goal:** the one thing we want the customer to do.'), 'orange'),
      h3(_('الجمهور', 'Audience')), say(_('مين هيستلمها؟ ومين لازم يتشال؟', 'Who gets it, and who has to be left out?')),
      h3(_('الرسالة', 'Message')), table([[_('الجزء', 'Part'), _('العربي', 'Arabic'), _('الإنجليزي', 'English')], [_('العنوان', 'Title'), '', ''], [_('النص', 'Body'), '', ''], [_('الزرار', 'Button'), '', '']]),
      h3(_('قبل الإرسال', 'Before sending')), todo(_('النص اتراجع عربي وإنجليزي', 'Copy checked in both languages')), todo(_('اللينك اتجرب على iPhone وAndroid', 'Link tried on iPhone and Android')), todo(_('الشريحة اتأكد عددها', 'Audience size confirmed')), todo(_('اتبعتت تجربة للفريق', 'Test sent to the team')),
      h3(_('بعد الإرسال', 'After sending')), say(_('إيه اللي نجح؟ وإيه اللي هنغيره المرة الجاية؟', 'What worked, and what will we change next time?')),
    ]
    const db = t.db('camps', _('الحملات', 'Campaigns'), {
      icon: '📣',
      props: [
        C.title(_('الحملة', 'Campaign')),
        C.stage('stage', _('المرحلة', 'Stage'), [['idea', _('فكرة', 'Idea'), 'gray', 'todo'], ['write', _('بيتكتب', 'Writing'), 'blue', 'doing'], ['check', _('مراجعة', 'Review'), 'yellow', 'doing'], ['ready', _('مجدولة', 'Scheduled'), 'purple', 'doing'], ['sent', _('اتبعتت', 'Sent'), 'green', 'done']]),
        C.sel('chan', _('القناة', 'Channel'), [['push', 'Push', 'purple'], ['mail', 'Email', 'pink'], ['sms', 'SMS', 'green'], ['wa', 'WhatsApp', 'blue'], ['inapp', 'In-app', 'orange']]),
        C.date('when', _('الإرسال', 'Send date')), C.who('who', _('المسؤول', 'Owner')),
        C.multi('seg', _('الشريحة', 'Audience'), [['new', _('عملاء جداد', 'New customers'), 'blue'], ['active', _('نشطين', 'Active'), 'green'], ['away', _('وقفوا 60 يوم', 'Gone 60 days'), 'red'], ['vip', 'VIP', 'yellow']]),
        C.num('aud', _('العدد', 'Audience size'), 'commas'), C.num('open', _('معدل الفتح', 'Open rate'), 'percent', { show: 'bar', color: 'green', max: 1 }), C.num('orders', _('الطلبات', 'Orders'), 'commas'), C.num('rev', _('العائد', 'Revenue'), 'sar'),
        C.calc('per', _('طلب لكل ألف', 'Orders per 1,000'), `if(prop("${_('العدد', 'Audience size')}") > 0 and not empty(prop("${_('الطلبات', 'Orders')}")), round(prop("${_('الطلبات', 'Orders')}") / prop("${_('العدد', 'Audience size')}") * 1000, 1), empty())`),
        C.check('ok', _('النص متراجع', 'Copy approved')),
      ],
      views: [
        view('board', _('لوحة', 'Board'), { group: { p: 'stage' }, shown: ['chan', 'when', 'who'] }),
        view('calendar', _('تقويم', 'Calendar'), { dateProp: 'when', shown: ['chan'] }),
        view('timeline', _('خط زمني', 'Timeline'), { dateProp: 'when', zoom: 'month', shown: ['who', 'chan'], hidden: ['seg', 'aud', 'open', 'orders', 'rev', 'per', 'ok', 'stage'] }),
        view('table', _('النتايج', 'Results'), { filter: all(is('stage', 'in', ['g:done'])), sorts: [{ p: 'when', d: 'desc' }], order: ['title', 'chan', 'when', 'aud', 'open', 'orders', 'rev', 'per'], hidden: ['stage', 'who', 'seg', 'ok'], calc: { title: 'count_all', aud: 'sum', open: 'average', orders: 'sum', rev: 'sum' }, colors: [{ f: is('open', 'gte', 0.45), color: 'green', on: 'prop' }, { f: is('open', 'lt', 0.25), color: 'red', on: 'prop' }] }),
        view('table', _('كل الحملات', 'All campaigns'), { sorts: [{ p: 'when', d: 'asc' }], hidden: ['per', 'ok'], calc: { title: 'count_all' } }),
      ],
      rows: [
        [_('ترحيب بالعملاء الجداد', 'Welcome new customers'), { stage: 'idea', chan: 'mail', when: 12, who: 1, seg: ['new'], aud: 4200 }, { icon: '👋' }],
        [_('هدية يوم الميلاد', 'Birthday gift'), { stage: 'idea', chan: 'push', when: 18, who: 3, seg: ['vip'], aud: 900 }, { icon: '🎂' }],
        [_('عروض يوم الراتب', 'Payday offers'), { stage: 'write', chan: 'push', when: 9, who: 2, seg: ['active'], aud: 34000 }, { icon: '💸', body: brief }],
        [_('وصفات الأسبوع', 'Recipes of the week'), { stage: 'write', chan: 'mail', when: 6, who: 4, seg: ['active'], aud: 15800 }, { icon: '🍲' }],
        [_('رجوع العملاء اللي وقفوا', 'Win back lost customers'), { stage: 'check', chan: 'wa', when: [4, 5], who: 1, seg: ['away'], aud: 12000, ok: true }, { icon: '🔁' }],
        [_('تذكير السلة', 'Cart reminder'), { stage: 'ready', chan: 'push', when: 2, who: 0, seg: ['active'], aud: 8800, ok: true }, { icon: '🛒' }],
        [_('عرض آخر الأسبوع', 'Weekend offer'), { stage: 'sent', chan: 'sms', when: -2, who: 3, seg: ['active'], aud: 26000, open: 0.41, orders: 1180, rev: 96400, ok: true }, { icon: '🥬' }],
        [_('مواعيد التوصيل الجديدة', 'New delivery times'), { stage: 'sent', chan: 'push', when: -5, who: 1, seg: ['active'], aud: 31000, open: 0.52, orders: 640, rev: 51200, ok: true }, { icon: '🚚' }],
        [_('سلة الإفطار', 'Breakfast basket'), { stage: 'sent', chan: 'push', when: -9, who: 2, seg: ['active', 'vip'], aud: 22400, open: 0.36, orders: 910, rev: 70300, ok: true }, { icon: '🧺' }],
        [_('استبيان رضا العملاء', 'Satisfaction survey'), { stage: 'sent', chan: 'mail', when: -14, who: 4, seg: ['active'], aud: 18500, open: 0.22, orders: 120, rev: 9800, ok: true }, { icon: '⭐' }],
        [_('فرع جديد في الياسمين', 'New branch opening'), { stage: 'sent', chan: 'inapp', when: -20, who: 5, seg: ['new', 'active'], aud: 14200, open: 0.47, orders: 530, rev: 44100, ok: true }, { icon: '📍' }],
      ],
      tpls: [{ title: '', icon: '📣', vals: { stage: 'write', who: 0 }, body: brief, def: true }],
    })
    const sent = all(is('stage', 'in', ['g:done']))
    return [
      cols({ w: 1.5, b: [tip('🎯', [T(_('هدف الشهر: ', 'Goal this month: ')), T(_('نزوّد طلبات الرسايل 10٪ من غير ما نزوّد عدد الرسايل.', 'bring in 10% more orders without sending more messages.'), 'b')], 'orange')] }, { w: 1, b: [t.how(_('اضغط "جديد" وهيفتح بريف جاهز تملاه.', 'Press "New" to open a ready brief.'), _('انقل الكارت من مرحلة للتانية وهو بيتقدم.', 'Move the card along as it progresses.'), _('بعد الإرسال اكتب الأرقام، واللوحة هتتحدث لوحدها.', 'Add the numbers after sending and the dashboard updates by itself.'))] }),
      t.look(db, ...dash(_('أرقام الشهر', 'This month'), [
        { of: [[1, count(_('اتبعتت', 'Sent'), sent, undefined, 'green')], [1, count(_('جاية', 'Coming up'), all(is('stage', 'in', ['g:doing', 'g:todo'])))], [1, count(_('متوسط الفتح', 'Average open rate'), sent, { fn: 'average', p: 'open' }, 'blue')], [1, count(_('العائد', 'Revenue'), sent, { fn: 'sum', p: 'rev' }, 'orange')]] },
        { of: [[1, chart(_('الطلبات حسب القناة', 'Orders by channel'), { kind: 'bar', x: { p: 'chan' }, y: { fn: 'sum', p: 'orders' }, labels: true, sort: 'y_desc', omitZero: true }, { filter: sent })], [1, chart(_('العائد كل أسبوع', 'Revenue each week'), { kind: 'column', x: { p: 'when', by: 'week' }, y: { fn: 'sum', p: 'rev' }, labels: true, grid: 'y' }, { filter: sent })]] },
      ])),
      t.show(db),
    ]
  },
}

const content: Tpl = {
  key: 'content', cat: 'marketing', icon: '🗓️', cover: 'notebook:40',
  name: ['تقويم المحتوى', 'Content calendar'], opt: { full: true },
  text: ['بوستات ومقالات وفيديوهات كل القنوات على تقويم واحد، من الفكرة لحد ما تنزل.', 'Posts, articles and videos for every channel on one calendar, from idea to published.'],
  has: [['تقويم شهري بألوان القنوات', 'A month calendar coloured by channel'], ['معرض بصور البوستات', 'A gallery with each post’s picture'], ['فورم يبعت منه أي حد فكرة', 'A form anyone can send an idea with'], ['قالب للبوست وقالب للمقال', 'One template for posts, one for articles']],
  make: (t) => {
    const { _ } = t
    const colors = [['ig', 'pink'], ['li', 'blue'], ['yt', 'red'], ['blog', 'green'], ['mail', 'orange']] as const
    const db = t.db('posts', _('المحتوى', 'Content'), {
      icon: '🗓️',
      props: [
        C.title(_('العنوان', 'Title')),
        C.stage('stage', _('الحالة', 'Status'), [['idea', _('فكرة', 'Idea'), 'gray', 'todo'], ['make', _('بيتجهز', 'In the making'), 'blue', 'doing'], ['check', _('مراجعة', 'Review'), 'yellow', 'doing'], ['set', _('مجدول', 'Scheduled'), 'purple', 'doing'], ['live', _('نزل', 'Published'), 'green', 'done']]),
        C.sel('chan', _('القناة', 'Channel'), [['ig', 'Instagram', 'pink'], ['li', 'LinkedIn', 'blue'], ['yt', 'YouTube', 'red'], ['blog', _('المدونة', 'Blog'), 'green'], ['mail', _('النشرة', 'Newsletter'), 'orange']]),
        C.sel('kind', _('النوع', 'Type'), [['post', _('بوست', 'Post'), 'gray'], ['reel', _('ريل', 'Reel'), 'purple'], ['art', _('مقال', 'Article'), 'brown'], ['vid', _('فيديو', 'Video'), 'red']]),
        C.date('when', _('النشر', 'Publish date')), C.who('who', _('المسؤول', 'Owner')), C.multi('topic', _('الموضوع', 'Topic'), [['tips', _('نصايح', 'Tips'), 'yellow'], ['news', _('أخبار', 'News'), 'blue'], ['story', _('قصة عميل', 'Customer story'), 'green'], ['offer', _('عرض', 'Offer'), 'orange']]),
        C.url('link', _('اللينك بعد النشر', 'Live link')), C.files('files', _('التصميمات', 'Artwork')), C.by('by', _('صاحب الفكرة', 'Suggested by')),
      ],
      views: [
        view('calendar', _('التقويم', 'Calendar'), { dateProp: 'when', shown: ['chan', 'stage'], colors: colors.map(([c, color]) => ({ f: is('chan', 'in', [c]), color, on: 'row' as const })) }),
        view('board', _('الشغل', 'Work in progress'), { group: { p: 'stage' }, shown: ['chan', 'when', 'who'], cover: { from: 'cover', size: 's' } }),
        view('gallery', _('المعرض', 'Gallery'), { cover: { from: 'cover', size: 'm' }, shown: ['chan', 'when', 'stage'], sorts: [{ p: 'when', d: 'asc' }] }),
        view('table', _('حسب القناة', 'By channel'), { group: { p: 'chan' }, hidden: ['files', 'by'], calc: { title: 'count_all' } }),
        form(_('ابعت فكرة', 'Suggest an idea'), { title: _('عندك فكرة محتوى؟', 'Have a content idea?'), desc: _('اكتبها هنا وهتنزل عند فريق المحتوى على طول.', 'Write it here and the content team sees it right away.'), icon: '💡', color: 'orange', who: 'ws', thanks: _('وصلت، شكراً ليك.', 'Got it, thank you.'), submit: _('ابعت الفكرة', 'Send idea'), qs: [{ p: 'title', title: _('الفكرة في سطر', 'The idea in one line'), req: true }, { p: 'chan', title: _('تنفع على أنهي قناة؟', 'Which channel suits it?') }, { p: 'topic', title: _('الموضوع', 'Topic') }, { p: 'link', title: _('لينك لمثال عجبك', 'A link to an example you liked') }] }),
      ],
      rows: [
        [_('5 أخطاء في رسايل السلة المتسابة', '5 mistakes in cart reminders'), { stage: 'live', chan: 'blog', kind: 'art', when: -6, who: 1, topic: ['tips'], link: 'https://example.com/blog/cart' }, { icon: '🛒', cover: 'workspace' }],
        [_('يوم مع فريق التوصيل', 'A day with the delivery team'), { stage: 'live', chan: 'ig', kind: 'reel', when: -3, who: 3, topic: ['story'] }, { icon: '🚚', cover: 'riyadh2' }],
        [_('إزاي عميل ضاعف طلباته', 'How a customer doubled their orders'), { stage: 'set', chan: 'li', kind: 'post', when: 1, who: 2, topic: ['story'] }, { icon: '📈', cover: 'team' }],
        [_('النشرة الأسبوعية', 'Weekly newsletter'), { stage: 'set', chan: 'mail', kind: 'art', when: 3, who: 0, topic: ['news'] }, { icon: '✉️', cover: 'paper' }],
        [_('جولة في الفرع الجديد', 'Tour of the new branch'), { stage: 'make', chan: 'yt', kind: 'vid', when: 7, who: 4, topic: ['news'] }, { icon: '🎬', cover: 'office' }],
        [_('عرض نص الشهر', 'Mid-month offer'), { stage: 'check', chan: 'ig', kind: 'post', when: 5, who: 1, topic: ['offer'] }, { icon: '🏷️', cover: 'abstract' }],
        [_('أسئلة العملاء المتكررة', 'Questions customers ask'), { stage: 'make', chan: 'ig', kind: 'reel', when: 10, who: 5, topic: ['tips'] }, { icon: '💬', cover: 'meeting' }],
        [_('دليل العروض الموسمية', 'Guide to seasonal offers'), { stage: 'idea', chan: 'blog', kind: 'art', when: 16, who: 2, topic: ['tips'] }, { icon: '🌙', cover: 'dunes' }],
        [_('سؤال وجواب مع المؤسس', 'Q&A with the founder'), { stage: 'idea', chan: 'li', kind: 'vid', topic: ['story'] }, { icon: '🎙️', cover: 'desk' }],
      ],
      tpls: [
        { title: _('بوست جديد', 'New post'), icon: '📱', vals: { stage: 'make', kind: 'post', who: 0 }, def: true, body: [h3(_('النص', 'Caption')), say(), h3(_('التصميم', 'Artwork')), li(_('المقاس: 1080 في 1350', 'Size: 1080 by 1350')), li(_('الجملة اللي على الصورة:', 'Words on the picture:')), h3(_('الهاشتاجات', 'Hashtags')), say()] },
        { title: _('مقال جديد', 'New article'), icon: '✍️', vals: { stage: 'make', kind: 'art', chan: 'blog' }, body: [tip('🔎', _('**بندور على إيه؟** الجملة اللي الناس بتكتبها في جوجل.', '**What are people searching for?** The words they type into Google.'), 'blue'), h2(_('المقدمة', 'Introduction')), say(), h2(_('النقط الأساسية', 'Main points')), li(''), li(''), h2(_('الخلاصة وخطوة القارئ', 'Wrap-up and next step')), say()] },
      ],
    })
    return [
      cols([card([h3(_('إيقاع النشر', 'Posting rhythm')), li(_('3 مرات في الأسبوع على Instagram', 'Instagram: 3 times a week')), li(_('مرتين على LinkedIn', 'LinkedIn: twice a week')), li(_('مقال كل أسبوعين في المدونة', 'Blog: one article every two weeks')), li(_('النشرة كل يوم خميس', 'Newsletter: every Thursday'))], 'pink')], [card([h3(_('صوتنا', 'Our voice')), li(_('كلام بسيط زي ما بنتكلم', 'Plain words, the way we talk')), li(_('رقم واحد واضح أحسن من 3 صفات', 'One clear number beats three adjectives')), li(_('كل بوست ليه خطوة واحدة', 'Each post asks for one thing'))], 'orange')], [t.how(_('اسحب البوست على اليوم اللي هينزل فيه.', 'Drag a post to the day it goes out.'), _('شارك لينك الفورم مع الشركة كلها.', 'Share the form link with the whole company.'), _('الصورة اللي على الكارت هي غلاف الصفحة.', 'The picture on a card is the page’s cover.'))]),
      t.show(db),
    ]
  },
}

const messages: Tpl = {
  key: 'messages', cat: 'marketing', icon: '💬', cover: 'g:coral',
  name: ['مكتبة الرسايل', 'Message library'], opt: { full: true },
  text: ['كل نص جاب نتيجة قبل كده، عربي وإنجليزي، بعدد حروفه ونسبة فتحه، عشان ماتبدأش من صفر.', 'Every message that worked before, in Arabic and English, with its length and open rate, so nobody starts from zero.'],
  has: [['بحث حسب القناة والموقف', 'Find texts by channel and moment'], ['عدد الحروف وأجزاء الـ SMS بيتحسبوا لوحدهم', 'Length and SMS parts worked out for you'], ['ترتيب بالأعلى فتحاً', 'Best openers first'], ['قواعد الكتابة في صفحة واحدة', 'Writing rules on one page']],
  make: (t) => {
    const { _ } = t, txt = _('النص العربي', 'Arabic text'), en = _('النص الإنجليزي', 'English text')
    const rules = t.page(_('قواعد الكتابة', 'Writing rules'), { icon: '✍️', body: [
      say(_('القواعد اللي بنراجع عليها أي رسالة قبل ما تطلع.', 'What every message is checked against before it goes out.')),
      h2(_('الطول', 'Length')), table([[_('القناة', 'Channel'), _('العنوان', 'Title'), _('النص', 'Body')], ['Push', _('40 حرف', '40 characters'), _('120 حرف', '120 characters')], ['SMS', '-', _('70 حرف عربي للجزء', '70 Arabic characters a part')], ['Email', _('50 حرف', '50 characters'), _('فقرتين', 'Two paragraphs')]]),
      h2(_('الأسلوب', 'Style')), li(_('ابدأ بالفايدة، مش باسم الشركة.', 'Start with the benefit, not the company name.')), li(_('رقم حقيقي وميعاد حقيقي.', 'A real number and a real deadline.')), li(_('علامة تعجب واحدة كفاية، والأحسن من غيرها.', 'One exclamation mark at most, and none is better.')),
      h2(_('قبل وبعد', 'Before and after')), table([[_('بدل', 'Instead of'), _('اكتب', 'Write')], [_('عرض حصري لفترة محدودة!', 'Exclusive limited time offer!'), _('خضارك الأسبوعي بـ 49 ريال لحد الخميس', 'Your weekly vegetables for SAR 49, until Thursday')], [_('عميلنا العزيز', 'Dear customer'), _('يا {{الاسم}}', 'Hi {{name}}')]]),
    ] })
    const db = t.db('msgs', _('الرسايل', 'Messages'), {
      icon: '💬',
      props: [
        C.title(_('الرسالة', 'Message')), C.sel('chan', _('القناة', 'Channel'), [['push', 'Push', 'purple'], ['sms', 'SMS', 'green'], ['mail', 'Email', 'pink'], ['wa', 'WhatsApp', 'blue']]),
        C.sel('use', _('الموقف', 'Moment'), [['cart', _('سلة متسابة', 'Left a cart'), 'orange'], ['back', _('رجوع عميل', 'Win back'), 'red'], ['hi', _('ترحيب', 'Welcome'), 'blue'], ['offer', _('عرض', 'Offer'), 'yellow'], ['after', _('بعد الطلب', 'After an order'), 'green']]),
        C.text('ar', txt), C.text('en', en), C.num('open', _('معدل الفتح', 'Open rate'), 'percent', { show: 'bar', color: 'green', max: 1 }),
        C.calc('len', _('حروف العربي', 'Arabic length'), `length(prop("${txt}"))`),
        C.calc('sms', _('أجزاء SMS', 'SMS parts'), `if(empty(prop("${txt}")), empty(), if(length(prop("${txt}")) <= 70, 1, ceil(length(prop("${txt}")) / 67)))`),
        C.check('ok', _('معتمدة', 'Approved')), C.edited('ed', _('آخر تعديل', 'Last edited')),
      ],
      views: [
        view('gallery', _('كروت', 'Cards'), { cover: { from: 'none' }, shown: ['chan', 'use', 'ar', 'open'], group: { p: 'use' } }),
        view('table', _('الأعلى فتحاً', 'Best openers'), { sorts: [{ p: 'open', d: 'desc' }], wrap: true, order: ['title', 'chan', 'ar', 'en', 'open', 'len', 'sms'], hidden: ['use', 'ok', 'ed'], widths: { ar: 280, en: 260 } }),
        view('table', _('الطويلة على SMS', 'Too long for one SMS'), { filter: all(is('chan', 'in', ['sms']), is('sms', 'gt', 1)), hidden: ['en', 'open', 'ed'], widths: { ar: 340 } }),
      ],
      rows: [
        [_('سلتك مستنياك', 'Your cart is waiting'), { chan: 'push', use: 'cart', ar: 'سلتك لسه مستنياك. كمّلها قبل 10 ونوصّلها النهارده.', en: 'Your cart is still here. Finish before 10 and get it today.', open: 0.52, ok: true }, { icon: '🛒' }],
        [_('وحشتنا', 'We saved you a seat'), { chan: 'sms', use: 'back', ar: 'بقالنا شهرين ماشفناكش. توصيل أول طلب علينا لحد الأحد، والكود راجع: BACK', en: 'It has been two months. Delivery is on us until Sunday, code BACK', open: 0.31, ok: true }, { icon: '🔁' }],
        [_('أهلا بيك', 'Welcome aboard'), { chan: 'mail', use: 'hi', ar: 'حسابك جاهز. دي أسرع طريقة تطلب بيها أول مرة.', en: 'Your account is ready. Here is the quickest way to place a first order.', open: 0.61, ok: true }, { icon: '👋' }],
        [_('خضار الأسبوع', 'Vegetables this week'), { chan: 'push', use: 'offer', ar: 'خضارك الأسبوعي بـ 49 ريال لحد الخميس 10 مساءً.', en: 'Your weekly vegetables for SAR 49, until Thursday 10 pm.', open: 0.44, ok: true }, { icon: '🥬' }],
        [_('طلبك وصل؟', 'Did it arrive well?'), { chan: 'wa', use: 'after', ar: 'طلبك وصل من ساعة. كل حاجة تمام؟ رد بـ 1 لو فيه حاجة ناقصة.', en: 'Your order arrived an hour ago. All good? Reply 1 if anything is missing.', open: 0.73, ok: true }, { icon: '📦' }],
        [_('آخر فرصة للسلة', 'Last call for the cart'), { chan: 'sms', use: 'cart', ar: 'المنتجات اللي في سلتك قربت تخلص من المخزون. كمّل طلبك النهارده وهنحجزهالك لحد الساعة 11 بالليل.', en: 'Items in your cart are running low. Order today and we hold them until 11 pm.', open: 0.28 }, { icon: '⏳' }],
      ],
    })
    return [
      cols({ w: 1.6, b: [tip('💡', _('قبل ما تكتب رسالة جديدة، دور هنا الأول. لو كتبت واحدة نجحت، ضيفها.', 'Before writing a new message, look here first. When one of yours works, add it.'), 'orange')] }, { w: 1, b: [t.link(rules)] }),
      t.show(db),
    ]
  },
}

const abtests: Tpl = {
  key: 'abtests', cat: 'marketing', icon: '🧪', cover: 'g:lilac',
  name: ['سجل تجارب A/B', 'A/B test log'], opt: { full: true },
  text: ['سجّل كل تجربة بفرضيتها ونتيجتها، والفرق بين النسختين بيتحسب لوحده، عشان نتعلم من كل مرة.', 'Write down each test with its idea and result. The difference is worked out for you, so every test teaches something.'],
  has: [['نسبة التحسن والفايز بيتحسبوا لوحدهم', 'Uplift and winner worked out'], ['رسم بأكتر الأفكار اللي نجحت', 'A chart of what tends to win'], ['قالب لكتابة الفرضية', 'A template for the hypothesis'], ['قايمة بالدروس', 'A list of lessons learned']],
  make: (t) => {
    const { _ } = t, a = _('نتيجة A', 'Result A'), b = _('نتيجة B', 'Result B'), n = _('عدد كل نسخة', 'People per version'), up = _('التحسن', 'Uplift')
    const plan = [tip('🧠', _('**الفرضية:** لو غيّرنا … هيحصل … عشان …', '**Idea:** if we change … then … because …'), 'purple'), h3(_('النسختين', 'The two versions')), table([['', 'A', 'B'], [_('النص', 'Text'), '', ''], [_('الصورة', 'Picture'), '', '']]), h3(_('هنقيس إيه؟', 'What do we measure?')), say(), h3(_('اتعلمنا إيه؟', 'What did we learn?')), say()]
    const db = t.db('tests', _('التجارب', 'Tests'), {
      icon: '🧪',
      props: [
        C.title(_('التجربة', 'Test')), C.stage('st', _('الحالة', 'Status'), [['plan', _('بتتجهز', 'Planned'), 'gray', 'todo'], ['run', _('شغالة', 'Running'), 'blue', 'doing'], ['done', _('خلصت', 'Finished'), 'green', 'done']]),
        C.sel('what', _('غيّرنا إيه', 'What changed'), [['title', _('العنوان', 'Title'), 'orange'], ['time', _('وقت الإرسال', 'Send time'), 'blue'], ['pic', _('الصورة', 'Picture'), 'pink'], ['btn', _('الزرار', 'Button'), 'purple'], ['offer', _('العرض', 'Offer'), 'yellow']]),
        C.date('when', _('التاريخ', 'Dates')), C.num('n', n, 'commas'), C.num('a', a, 'percent'), C.num('b', b, 'percent'),
        C.calc('up', up, `if(empty(prop("${a}")) or empty(prop("${b}")), empty(), round((prop("${b}") - prop("${a}")) / prop("${a}"), 3))`, { fmt: 'percent' }),
        C.calc('win', _('الفايز', 'Winner'), `if(empty(prop("${up}")), "", ifs(abs(prop("${up}")) < 0.03, "${_('متقاربين', 'Too close')}", prop("${up}") > 0, "B", "A"))`),
        C.text('learn', _('الدرس', 'Lesson')), C.who('who', _('المسؤول', 'Owner')),
      ],
      views: [
        view('table', _('كل التجارب', 'All tests'), { sorts: [{ p: 'when', d: 'desc' }], order: ['title', 'st', 'what', 'when', 'n', 'a', 'b', 'up', 'win', 'learn', 'who'], calc: { title: 'count_all', up: 'average' }, colors: [{ f: is('up', 'gte', 0.03), color: 'green', on: 'prop' }, { f: is('up', 'lte', -0.03), color: 'red', on: 'prop' }], widths: { learn: 260 } }),
        view('board', _('المراحل', 'By stage'), { group: { p: 'st' }, shown: ['what', 'when', 'up'] }),
        view('list', _('الدروس', 'Lessons'), { filter: all(is('learn', 'not_empty')), shown: ['learn', 'what', 'up'] }),
        chart(_('إيه اللي بينجح', 'What tends to win'), { kind: 'bar', x: { p: 'what' }, y: { fn: 'average', p: 'up' }, labels: true, sort: 'y_desc', omitZero: true }, { filter: all(is('st', 'in', ['g:done'])) }),
      ],
      rows: [
        [_('الاسم في أول العنوان', 'Name first in the title'), { st: 'done', what: 'title', when: [-21, -18], n: 9000, a: 0.31, b: 0.36, learn: _('الاسم بيفرق مع العملاء القدام أكتر من الجداد.', 'A name helps with older customers more than new ones.'), who: 1 }, { icon: '🏷️' }],
        [_('9 الصبح ولا 8 بالليل؟', '9 am or 8 pm?'), { st: 'done', what: 'time', when: [-16, -14], n: 12000, a: 0.27, b: 0.35, learn: _('بالليل أحسن لكل حاجة إلا عروض الغدا.', 'Evenings win, except for lunch offers.'), who: 2 }, { icon: '🕗' }],
        [_('صورة منتج ولا صورة ناس؟', 'Product or people picture?'), { st: 'done', what: 'pic', when: [-11, -8], n: 7000, a: 0.33, b: 0.334, learn: _('مفيش فرق يستاهل، نختار الأسهل في التجهيز.', 'No real difference, so use whichever is quicker to make.'), who: 3 }, { icon: '🖼️' }],
        [_('خصم بالريال ولا بالنسبة؟', 'Money off or percent off?'), { st: 'done', what: 'offer', when: [-7, -5], n: 10500, a: 0.041, b: 0.034, learn: _('المبلغ بالريال أوضح في السلال الصغيرة.', 'A sum of money is clearer for small baskets.'), who: 1 }, { icon: '💰' }],
        [_('"اطلب دلوقتي" ولا "شوف العرض"؟', '"Order now" or "See the offer"?'), { st: 'run', what: 'btn', when: [-1, 2], n: 8000, who: 0 }, { icon: '🔘', body: plan }],
        [_('عنوان سؤال ولا جملة؟', 'Question or statement?'), { st: 'plan', what: 'title', when: [5, 8], n: 9000, who: 4 }, { icon: '❓' }],
      ],
      tpls: [{ title: '', icon: '🧪', vals: { st: 'plan', who: 0 }, body: plan, def: true }],
    })
    return [
      cols([tip('⚖️', _('غيّر حاجة واحدة بس في كل تجربة، وسيبها يومين على الأقل قبل ما تحكم.', 'Change one thing per test and give it two days before you judge.'), 'purple')], [t.how(_('اكتب الفرضية قبل ما تبدأ، مش بعد ما تشوف الأرقام.', 'Write the idea before you start, not after seeing the numbers.'), _('حط نتيجة A وB، والتحسن والفايز هيتحسبوا.', 'Enter results A and B; uplift and winner fill in.'), _('اكتب الدرس في سطر، وهتلاقيه في عرض "الدروس".', 'Write the lesson in a line and find it under "Lessons".'))]),
      t.show(db),
    ]
  },
}
void B; void fold
export const MARKETING: Tpl[] = [campaigns, content, messages, abtests]
