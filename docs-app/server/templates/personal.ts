import { all, C, card, chart, cols, count, dash, fold, h2, h3, is, li, say, T, table, tip, todo, view, type Tpl } from './kit.ts'

const week: Tpl = {
  key: 'week', cat: 'personal', icon: '☀️', cover: 'desert:60', opt: { full: true },
  name: ['أسبوعي وعاداتي', 'My week and habits'],
  text: ['مهام الأسبوع على أيامه، وعادات تعلّم عليها كل يوم، ومراجعة هادية في آخر الأسبوع.', 'The week’s tasks laid out by day, habits to tick daily, and a calm review at the end.'],
  has: [['خطة الأسبوع بالأيام', 'A plan by day'], ['نسبة العادات كل يوم', 'A daily habit score'], ['رسم تقدم آخر أسبوعين', 'Two weeks of progress'], ['أسئلة مراجعة الأسبوع', 'Weekly review questions']],
  make: (t) => {
    const { _ } = t, h = [_('مية كفاية', 'Water'), _('مشي', 'Walk'), _('قراية', 'Reading'), _('نوم بدري', 'Early night')]
    const todo1 = t.db('do', _('مهام الأسبوع', 'This week'), {
      icon: '✅',
      props: [C.title(_('المهمة', 'Task')), C.sel('day', _('اليوم', 'Day'), [['0', _('الأحد', 'Sunday'), 'blue'], ['1', _('الاتنين', 'Monday'), 'purple'], ['2', _('التلات', 'Tuesday'), 'pink'], ['3', _('الأربع', 'Wednesday'), 'orange'], ['4', _('الخميس', 'Thursday'), 'yellow'], ['5', _('الجمعة', 'Friday'), 'green'], ['6', _('السبت', 'Saturday'), 'brown']]), C.check('ok', _('تم', 'Done')), C.sel('kind', _('النوع', 'Kind'), [['work', _('شغل', 'Work'), 'blue'], ['home', _('البيت', 'Home'), 'green'], ['me', _('ليا', 'Me'), 'pink']])],
      views: [view('board', _('الأسبوع', 'Week'), { group: { p: 'day' }, shown: ['kind', 'ok'] }), view('list', _('اللي باقي', 'Left to do'), { filter: all(is('ok', 'unchecked')), shown: ['day', 'kind', 'ok'] })],
      rows: [[_('مكالمة العميل', 'Client call'), { day: '0', kind: 'work', ok: true }], [_('خلّص التقرير', 'Finish the report'), { day: '0', kind: 'work', ok: true }], [_('مشتريات البيت', 'Groceries'), { day: '1', kind: 'home' }], [_('مراجعة التصميمات', 'Review the designs'), { day: '2', kind: 'work' }], [_('جيم', 'Gym'), { day: '2', kind: 'me' }], [_('كتابة خطة الشهر', 'Write next month’s plan'), { day: '3', kind: 'work' }], [_('عشا مع العيلة', 'Family dinner'), { day: '4', kind: 'home' }], [_('خروجة', 'A day out'), { day: '5', kind: 'me' }], [_('ترتيب المكتب', 'Tidy the desk'), { day: '6', kind: 'home' }]],
    })
    const hab = t.db('habits', _('العادات', 'Habits'), {
      icon: '🌱',
      props: [C.title(_('اليوم', 'Day')), C.date('on', _('التاريخ', 'Date')), C.check('h0', '💧 ' + h[0]), C.check('h1', '🚶 ' + h[1]), C.check('h2', '📖 ' + h[2]), C.check('h3', '🌙 ' + h[3]), C.calc('pct', _('النسبة', 'Score'), `round((toNumber(prop("💧 ${h[0]}")) + toNumber(prop("🚶 ${h[1]}")) + toNumber(prop("📖 ${h[2]}")) + toNumber(prop("🌙 ${h[3]}"))) / 4, 2)`, { fmt: 'percent', show: 'bar', max: 1, color: 'green' })],
      views: [view('table', _('كل يوم', 'Daily'), { sorts: [{ p: 'on', d: 'desc' }], calc: { h0: 'percent_checked', h1: 'percent_checked', h2: 'percent_checked', h3: 'percent_checked', pct: 'average' } }), view('calendar', _('تقويم', 'Calendar'), { dateProp: 'on', shown: ['pct'] })],
      rows: ['1101', '1111', '0101', '1100', '1011', '0100', '1110', '1101', '1001', '0111'].map((x, i) => [new Intl.DateTimeFormat(t.lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(t.now - i * 864e5), { on: -i, h0: x[0] === '1', h1: x[1] === '1', h2: x[2] === '1', h3: x[3] === '1' }]),
      tpls: [{ title: _('النهارده', 'Today'), icon: '🌱', vals: { on: 0 }, def: true, body: [] }],
    })
    const rev = t.page(_('مراجعة الأسبوع', 'Weekly review'), { icon: '🌙', body: [tip('🕯️', _('ربع ساعة هادية كل خميس بالليل.', 'A quiet quarter of an hour on Thursday night.'), 'purple'), h3(_('3 حاجات حلوة حصلت', 'Three good things')), li(''), li(''), li(''), h3(_('إيه اللي خد وقت أكتر من حقه؟', 'What took more time than it deserved?')), say(), h3(_('هعمل إيه مختلف الأسبوع الجاي؟', 'What will I do differently?')), say()] })
    return [
      cols({ w: 1.5, b: [card([say([T('⭐ '), T(_('أهم 3 حاجات الأسبوع ده', 'Top three this week'), 'b')]), todo(_('أخلّص تقرير الربع', 'Finish the quarterly report'), true), todo(_('أحجز كشف الأسنان', 'Book the dentist')), todo(_('أمشي 4 أيام', 'Walk on four days'))], 'orange')] }, { w: 1, b: [t.look(hab, chart(_('آخر أيام', 'Last days'), { kind: 'line', area: true, smooth: true, x: { p: 'on', by: 'day' }, y: { fn: 'average', p: 'pct' }, height: 's', grid: 'none' }, { showTitle: false }))] }),
      t.show(todo1), t.show(hab), t.link(rev),
      t.how(_('اسحب كل مهمة ليومها.', 'Drag each task to its day.'), _('افتح يوم جديد في العادات كل صباح.', 'Add a new day to Habits each morning.'), _('في آخر الأسبوع املا المراجعة، وامسح اللي خلص.', 'At the end of the week fill in the review and clear what is done.')),
    ]
  },
}

const trip: Tpl = {
  key: 'trip', cat: 'personal', icon: '✈️', cover: 'pyramids:55', opt: { full: true },
  name: ['خطة سفر', 'Trip planner'],
  text: ['برنامج الأيام على خريطة، الحجوزات، الميزانية، وقايمة الشنطة.', 'Your days on a map, bookings, the budget and a packing list.'],
  has: [['الأماكن على خريطة', 'Places on a map'], ['برنامج يوم بيوم', 'A day-by-day plan'], ['ميزانية متوقعة وفعلية', 'Planned and actual budget'], ['قايمة الشنطة', 'A packing list']],
  make: (t) => {
    const { _ } = t, plan = _('المتوقع', 'Planned'), real = _('الفعلي', 'Actual'), d = 21
    const places = t.db('places', _('البرنامج', 'Plan'), {
      icon: '📍',
      props: [C.title(_('المكان', 'Place')), C.place('at', _('العنوان', 'Where')), C.date('on', _('الميعاد', 'When')), C.sel('day', _('اليوم', 'Day'), [['1', _('اليوم الأول', 'Day 1'), 'blue'], ['2', _('اليوم التاني', 'Day 2'), 'orange'], ['3', _('اليوم التالت', 'Day 3'), 'green']]), C.sel('kind', _('النوع', 'Kind'), [['see', _('فرجة', 'Sight'), 'purple'], ['eat', _('أكل', 'Food'), 'orange'], ['stay', _('إقامة', 'Stay'), 'blue']]), C.num('fee', _('التذكرة', 'Ticket'), 'egp'), C.url('link', _('اللينك', 'Link'))],
      views: [view('map', _('خريطة', 'Map'), { shown: ['day', 'kind'] }), view('board', _('يوم بيوم', 'Day by day'), { group: { p: 'day' }, shown: ['on', 'kind', 'fee'], sorts: [{ p: 'on', d: 'asc' }] }), view('table', _('جدول', 'Table'), { sorts: [{ p: 'on', d: 'asc' }], calc: { fee: 'sum' } })],
      rows: [
        [_('الأهرامات وأبو الهول', 'The Pyramids and the Sphinx'), { at: [_('هضبة الجيزة', 'Giza plateau'), 29.9773, 31.1325], on: t.at(d, '08:30', '12:00'), day: '1', kind: 'see', fee: 700 }, { icon: '🔺' }], [_('المتحف المصري الكبير', 'Grand Egyptian Museum'), { at: [_('الجيزة', 'Giza'), 29.9939, 31.1194], on: t.at(d, '13:30', '17:00'), day: '1', kind: 'see', fee: 1200 }, { icon: '🏛️' }], [_('كشري وسط البلد', 'Koshary downtown'), { at: [_('وسط البلد', 'Downtown Cairo'), 30.0478, 31.2386], on: t.at(d, '20:00'), day: '1', kind: 'eat', fee: 120 }, { icon: '🍲' }],
        [_('خان الخليلي', 'Khan el-Khalili'), { at: [_('الحسين', 'El Hussein'), 30.0477, 31.2623], on: t.at(d + 1, '10:00', '13:00'), day: '2', kind: 'see' }, { icon: '🏮' }], [_('قلعة صلاح الدين', 'The Citadel'), { at: [_('المقطم', 'Mokattam'), 30.0299, 31.2611], on: t.at(d + 1, '14:00', '16:30'), day: '2', kind: 'see', fee: 550 }, { icon: '🏰' }], [_('عشا على النيل', 'Dinner on the Nile'), { at: [_('الزمالك', 'Zamalek'), 30.0609, 31.2197], on: t.at(d + 1, '20:30'), day: '2', kind: 'eat', fee: 900 }, { icon: '⛵' }],
        [_('برج القاهرة', 'Cairo Tower'), { at: [_('الجزيرة', 'Gezira'), 30.0459, 31.2243], on: t.at(d + 2, '16:30', '18:00'), day: '3', kind: 'see', fee: 350 }, { icon: '🗼' }], [_('الفندق', 'The hotel'), { at: [_('جاردن سيتي', 'Garden City'), 30.0366, 31.2313], on: { s: t.day(d), e: t.day(d + 3) }, kind: 'stay' }, { icon: '🛏️' }],
      ],
    })
    const money = t.db('money', _('الميزانية', 'Budget'), {
      icon: '💰',
      props: [C.title(_('البند', 'Item')), C.num('plan', plan, 'egp'), C.num('real', real, 'egp'), C.calc('left', _('الفرق', 'Difference'), `if(empty(prop("${real}")), empty(), prop("${plan}") - prop("${real}"))`, { fmt: 'egp' }), C.check('paid', _('مدفوع', 'Paid'))],
      views: [view('table', _('جدول', 'Table'), { calc: { plan: 'sum', real: 'sum' } })],
      rows: [[_('الطيران', 'Flights'), { plan: 14000, real: 13200, paid: true }, { icon: '✈️' }], [_('الفندق', 'Hotel'), { plan: 9000, real: 9600, paid: true }, { icon: '🛏️' }], [_('الأكل', 'Food'), { plan: 4500 }, { icon: '🍲' }], [_('المواصلات', 'Getting around'), { plan: 1800 }, { icon: '🚕' }], [_('تذاكر وهدايا', 'Tickets and gifts'), { plan: 5000 }, { icon: '🎁' }]],
    })
    const sum = (fn: string, name: string, c: string) => count(name, undefined, { fn: 'sum', p: fn }, c)
    return [
      cols([tip('🛫', [T(_('الذهاب: ', 'Out: ')), t.date(d), T(_(' الساعة 7 الصبح', ' at 7 am'))], 'blue')], [tip('🛬', [T(_('الرجوع: ', 'Back: ')), t.date(d + 3), T(_(' الساعة 9 بالليل', ' at 9 pm'))], 'orange')], [tip('🎫', _('رقم الحجز: ABC123', 'Booking: ABC123'), 'green')]),
      t.show(places),
      cols({ w: 1.5, b: [t.show(money)] }, { w: 1, b: [t.look(money, ...dash(_('الفلوس', 'Money'), [{ of: [[1, sum('plan', plan, 'blue')], [1, sum('real', real, 'orange')]] }]))] }),
      cols([h3(_('الشنطة', 'Packing')), todo(_('الباسبور والتأشيرة', 'Passport and visa'), true), todo(_('شاحن وباور بانك', 'Charger and power bank')), todo(_('جزمة مريحة', 'Comfortable shoes')), todo(_('كريم شمس وكاب', 'Sun cream and a cap')), todo(_('أدوية', 'Medicines'))], [h3(_('قبل السفر', 'Before you go')), todo(_('أونلاين تشيك إن', 'Check in online')), todo(_('بلّغ البنك إنك مسافر', 'Tell your bank')), todo(_('نزّل الخريطة أوفلاين', 'Download the offline map')), fold(_('أرقام مهمة', 'Useful numbers'), [table([[_('الجهة', 'Who'), _('الرقم', 'Number')], [_('الإسعاف', 'Ambulance'), '123'], [_('الشرطة', 'Police'), '122'], [_('شرطة السياحة', 'Tourist police'), '126']])])]),
      t.how(_('غيّر الأماكن وضيف عنوان كل مكان وهيظهر على الخريطة.', 'Change the places. Give each one an address and it shows on the map.'), _('سجّل اللي اتدفع فعلًا جنب المتوقع.', 'Write what you really paid beside the plan.'), _('شارك الصفحة مع اللي مسافر معاك.', 'Share the page with whoever travels with you.')),
    ]
  },
}
void h2; void li
export const PERSONAL: Tpl[] = [week, trip]
