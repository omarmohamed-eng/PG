export type Lang = 'ar' | 'en';
const en = {
  app: 'DigiTell Ops', marketing: 'Marketing', technical: 'Technical', data: 'Data', review: 'Data Review', more: 'More', projects: 'Projects', tasks: 'Tasks',
  journeys: 'Journeys', weekly: 'Weekly Summary', settings: 'Settings', logout: 'Log out', login: 'Log in', email: 'Email', password: 'Password',
  date: 'Date', asOf: 'As of (optional)', apply: 'Apply', from: 'From', to: 'To', team: 'Team', person: 'Person', all: 'All',
  scheduled: 'Scheduled so far', within: 'somewhere within', recorded: 'Recorded', occupancy: 'Verified occupancy', loggedRatio: 'Logged-time ratio', worked: 'Tasks worked on',
  completed: 'Tasks completed', lastVerified: 'Last verified work', lastTask: 'Last task', idle: 'Confirmed idle', uncovered: 'Below the expected time',
  demo: 'DEMO DATA (fixtures)', live: 'LIVE ASANA DATA', connected: 'Live', reconnecting: 'Reconnecting…', lastSync: 'Last Asana sync', never: 'never',
  beforeShift: 'The shift has not started yet ({start}), so scheduled time is 0.', prevWorkday: 'Show previous workday', nonWorkday: 'Not a scheduled workday — scheduled time is 0.',
  future: 'This date is in the future.', running: 'Running', notApplicable: 'n/a', description: 'Original description', workNotes: 'Work notes', timeInRange: 'Time (selected dates)',
  estimate: 'Estimate', status: 'Status', source: 'Source', openAsana: 'Open in Asana', rawTotal: 'Raw Total time', parsed: 'Parsed', rawStart: 'Raw Start', rawEnd: 'Raw End',
  interval: 'Start→End', discrepancy: 'Discrepancy', enteredBy: 'Entered by', owner: 'Task owner', counted: 'Counted', notCounted: 'Not counted', reason: 'Reason',
  exportCsv: 'Export CSV', timer: 'Timer', start: 'Start', pause: 'Pause', resume: 'Resume', stop: 'Stop', task: 'Task', note: 'Note', addSession: 'Add work session',
  recordIdle: 'Record confirmed idle', save: 'Save', complete: 'Complete', needsFix: 'Needs fixing', coverageGaps: 'Coverage gaps', issues: 'Issues', noData: 'No data for this selection.',
  subtaskOf: 'Subtask of', recordedWork: 'Tasks with recorded work', forbidden: 'You do not have access to this page.', notFound: 'Not found',
  invalidLogin: 'Email or password is incorrect.', setPassword: 'Set your password', inviteInvalid: 'This link is invalid, expired or already used.',
  minLength: 'Use at least 12 characters.', week: 'Week', previousWeek: 'Previous week', highlights: 'Highlights', generateDrafts: 'Generate drafts for this week',
  minutes: 'min', people: 'Roster', users: 'Users & access', mode: 'Data mode', schedule: 'Schedule', asana: 'Asana connection', enabled: 'Enabled',
  liveLatency: 'Last live update', sessions: 'Sessions', readOnlyAsana: 'Asana writes are disabled (read-only).', assistantOff: 'Assistant is off.',
  minutesShort: 'm', hoursShort: 'h', yes: 'Yes', no: 'No', today: 'Today', name: 'Name', role: 'Role', language: 'Language',
  overview: 'Overview', yesterday: 'Yesterday', range: 'Period', people2: 'People', needsReview: 'Needs review', teamsCompare: 'Teams compared',
  syncFetching: 'Importing from Asana', syncProcessing: 'Processing data', syncError: 'Sync error — needs attention', syncStalled: 'Sync is not running',
  phaseRecent: 'yesterday and today', phaseOpen: 'open and upcoming tasks', phaseBackfill: 'earlier completed tasks', tasksSoFar: 'tasks so far',
  partialTitle: 'Numbers are still incomplete', partialRecent: 'Activity since yesterday', partialOpen: 'Open and upcoming tasks', partialBackfill: 'Earlier completed tasks',
  doneMark: 'imported', pendingMark: 'not imported yet', neverSynced: 'No data has been imported from Asana yet.',
  presence: 'Online status', presenceNA: 'not available — Asana does not provide it', verifiedTime: 'Verified time', noDataTime: 'No data',
  rangeNote: 'Totals over the selected days', dueDate: 'Due', upcoming: 'Open tasks',
  f_importance: 'Importance', f_estimated_time: 'Estimated time', f_status: 'Status', f_start_time: 'Start Time', f_end_time: 'End time', f_total_time: 'Total time', taskFields: 'Task fields', valueAsTyped: 'Value as typed',
  fixTip: '{n} tasks need fixing in Asana — click to see which and why', onlyFix: 'Showing only the tasks that need fixing', showAll: 'show all',
  looseSpan: 'Total inside a longer Start→End',
  dayLine: 'The day', workedTime: 'Worked', tillNow: 'Till now', ofTarget: 'Of {h} h', remaining: 'Left', outOf: 'of', lastWork: 'Last work',
  inProgress: 'In progress', estimated: 'estimated', noEstimate: 'no estimate', noStartTime: 'no Start time yet',
  tlHint: 'Point at a block to see the task and its time; click to open it', shiftDay: 'Shift', noTimes: 'without start/end', ofScheduled: 'of scheduled',
  correctedBy: 'later corrected by', comments: 'Comments', commentRanges: 'From the comments', commentPauses: 'Start→End less the pauses in the comments', readAsWork: 'Read as work', readAsPause: 'Read as a pause', readAsMaybe: 'Meeting or waiting (counted only if it agrees with the Total)', readAsStop: 'stopped', readAsBack: 'back', matchesTotal: 'matches the Total', differsFromTotal: 'differs from the Total by', usedAsTotal: 'used as the Total', overShift: 'more than the shift — may include work logged late for other days',
  notProcessed: 'Not processed yet — the import is still running. This is not a data problem.', pendingShort: 'processing…',
} as const;
type Key = keyof typeof en;
const ar: Record<Key, string> = {
  app: 'DigiTell Ops', marketing: 'التسويق', technical: 'الفريق التقني', data: 'البيانات', review: 'مراجعة البيانات', more: 'المزيد', projects: 'المشاريع', tasks: 'المهام',
  journeys: 'الرحلات', weekly: 'الملخص الأسبوعي', settings: 'الإعدادات', logout: 'خروج', login: 'دخول', email: 'البريد الإلكتروني', password: 'كلمة المرور',
  date: 'التاريخ', asOf: 'لحد الساعة (اختياري)', apply: 'تطبيق', from: 'من', to: 'إلى', team: 'الفريق', person: 'الموظف', all: 'الكل',
  scheduled: 'الوقت المجدول لحد دلوقتي', within: 'في وقت ما بين', recorded: 'الوقت المسجل', occupancy: 'الإشغال المؤكد', loggedRatio: 'نسبة الوقت المسجل', worked: 'مهام اشتغل عليها',
  completed: 'مهام خلصت', lastVerified: 'آخر شغل مؤكد', lastTask: 'آخر مهمة', idle: 'خمول مؤكد', uncovered: 'أقل من المطلوب',
  demo: 'بيانات تجريبية (Fixtures)', live: 'بيانات Asana حقيقية', connected: 'متصل', reconnecting: 'بيعيد الاتصال…', lastSync: 'آخر مزامنة مع Asana', never: 'لسه',
  beforeShift: 'الوردية لسه ما بدأتش ({start})، علشان كده الوقت المجدول صفر.', prevWorkday: 'اعرض يوم الشغل اللي قبله', nonWorkday: 'اليوم ده مش يوم شغل — الوقت المجدول صفر.',
  future: 'التاريخ ده في المستقبل.', running: 'شغال', notApplicable: 'لا ينطبق', description: 'الوصف الأصلي', workNotes: 'ملاحظات الشغل', timeInRange: 'الوقت (الأيام المختارة)',
  estimate: 'التقدير', status: 'الحالة', source: 'المصدر', openAsana: 'افتح في Asana', rawTotal: 'Total time الخام', parsed: 'بعد التحويل', rawStart: 'Start الخام', rawEnd: 'End الخام',
  interval: 'من البداية للنهاية', discrepancy: 'الفرق', enteredBy: 'سجّله', owner: 'صاحب المهمة', counted: 'محسوب', notCounted: 'مش محسوب', reason: 'السبب',
  exportCsv: 'تصدير CSV', timer: 'المؤقت', start: 'ابدأ', pause: 'وقّف مؤقتًا', resume: 'كمّل', stop: 'إنهاء', task: 'المهمة', note: 'ملاحظة', addSession: 'إضافة جلسة شغل',
  recordIdle: 'تسجيل خمول مؤكد', save: 'حفظ', complete: 'مكتمل', needsFix: 'محتاج تصليح', coverageGaps: 'فجوات التغطية', issues: 'المشاكل', noData: 'مافيش بيانات للاختيار ده.',
  subtaskOf: 'مهمة فرعية من', recordedWork: 'مهام عليها وقت مسجل', forbidden: 'مش مسموح لك تفتح الصفحة دي.', notFound: 'مش موجود',
  invalidLogin: 'البريد أو كلمة المرور غلط.', setPassword: 'اختار كلمة المرور', inviteInvalid: 'اللينك ده غلط أو انتهى أو اتستخدم قبل كده.',
  minLength: 'استخدم 12 حرف على الأقل.', week: 'الأسبوع', previousWeek: 'الأسبوع اللي فات', highlights: 'أهم الملاحظات', generateDrafts: 'اعمل مسودات الأسبوع ده',
  minutes: 'دقيقة', people: 'قائمة الموظفين', users: 'المستخدمين والصلاحيات', mode: 'نوع البيانات', schedule: 'المواعيد', asana: 'ربط Asana', enabled: 'مفعّل',
  liveLatency: 'آخر تحديث مباشر', sessions: 'الجلسات', readOnlyAsana: 'الكتابة على Asana مقفولة (قراءة بس).', assistantOff: 'المساعد مقفول.',
  minutesShort: 'د', hoursShort: 'س', yes: 'أيوه', no: 'لأ', today: 'النهارده', name: 'الاسم', role: 'الدور', language: 'اللغة',
  overview: 'نظرة عامة', yesterday: 'امبارح', range: 'الفترة', people2: 'الموظفين', needsReview: 'محتاج مراجعة', teamsCompare: 'مقارنة الفرق',
  syncFetching: 'جاري السحب من Asana', syncProcessing: 'جاري معالجة البيانات', syncError: 'خطأ في المزامنة — محتاج تدخل', syncStalled: 'المزامنة واقفة',
  phaseRecent: 'امبارح والنهارده', phaseOpen: 'المهام المفتوحة والجاية', phaseBackfill: 'المهام المكتملة الأقدم', tasksSoFar: 'مهمة لحد دلوقتي',
  partialTitle: 'الأرقام لسه ناقصة', partialRecent: 'النشاط من امبارح', partialOpen: 'المهام المفتوحة والجاية', partialBackfill: 'المهام المكتملة الأقدم',
  doneMark: 'اتسحب', pendingMark: 'لسه ما اتسحبش', neverSynced: 'لسه مفيش بيانات اتسحبت من Asana.',
  presence: 'حالة الاتصال', presenceNA: 'غير متاح — Asana مش بيوفرها', verifiedTime: 'وقت مؤكد', noDataTime: 'لا توجد بيانات',
  rangeNote: 'الإجمالي على الأيام المختارة', dueDate: 'الاستحقاق', upcoming: 'مهام مفتوحة',
  f_importance: 'Importance', f_estimated_time: 'Estimated time', f_status: 'Status', f_start_time: 'Start Time', f_end_time: 'End time', f_total_time: 'Total time', taskFields: 'خانات التاسك', valueAsTyped: 'القيمة زي ما اتكتبت',
  fixTip: '{n} تاسكات محتاجة تصليح في Asana — اضغط عشان تشوف هي إيه وليه', onlyFix: 'ظاهر التاسكات اللي محتاجة تصليح بس', showAll: 'اعرض الكل',
  looseSpan: 'وقت التاسك جوه Start→End أطول منه',
  dayLine: 'اليوم', workedTime: 'اشتغل', tillNow: 'لحد دلوقتي (Till now)', ofTarget: 'من {h} ساعات', remaining: 'الباقي', outOf: 'من', lastWork: 'آخر شغل',
  inProgress: 'قيد التنفيذ', estimated: 'المتوقع', noEstimate: 'من غير وقت متوقع', noStartTime: 'لسه من غير Start time',
  tlHint: 'قف على أي جزء عشان تشوف التاسك ووقتها، واضغط عشان تفتحها', shiftDay: 'الوردية', noTimes: 'من غير بداية ونهاية', ofScheduled: 'من المجدول',
  correctedBy: 'اتصحّح بعدين من', comments: 'الكومنتات', commentRanges: 'من الكومنتات', commentPauses: 'من البداية للنهاية ناقص التوقفات', readAsWork: 'اتقرا كشغل', readAsPause: 'اتقرا كتوقف', readAsMaybe: 'ميتنج أو انتظار (بيتحسب بس لو متوافق مع الـ Total)', readAsStop: 'وقف', readAsBack: 'رجع', matchesTotal: 'مطابق للـ Total', differsFromTotal: 'مختلف عن الـ Total بـ', usedAsTotal: 'اتحسب كـ Total', overShift: 'أكتر من الوردية — ممكن يكون فيه شغل أيام تانية اتسجل متأخر',
  notProcessed: 'لسه ما اتعالجتش — السحب لسه شغال. دي مش مشكلة في البيانات.', pendingShort: 'جاري المعالجة…',
};
export type T = (k: Key, vars?: Record<string, string>) => string;
export function translator(lang: Lang): T {
  const d: Record<string, string> = lang === 'ar' ? ar : en;
  return (k, vars) => {
    let s = d[k] ?? en[k];
    for (const [a, b] of Object.entries(vars ?? {})) s = s.replace(`{${a}}`, b);
    return s;
  };
}
export const REASON_AR: Record<string, string> = {
  ok: 'محسوب لصاحب المهمة في يوم إدخاله.', zero: 'Total time صفر فعلاً.', blank_total: 'Total time فاضي.', invalid_total: 'Total time مكتوب بشكل مش مفهوم.',
  no_attribution: 'المهمة مالهاش صاحب (assignee): الوقت بيتحسب لصاحب المهمة بس — اعملها assign في Asana.',
  no_date: 'Asana مسجّلش إمتى القيمة دي اتكتبت والمهمة لسه مفتوحة. هتتحسب على يوم ما المهمة تتقفل.',
  superseded_by_native_entries: 'فيه إدخالات وقت أصلية في Asana لنفس الشخص على المهمة دي، فالـ Total time مش هيتحسب مرتين.',
  native_no_duration: 'إدخال الوقت الأصلي من غير مدة.', native_no_attribution: 'إدخال الوقت الأصلي مش منسوب لحد.', native_no_date: 'إدخال الوقت الأصلي من غير تاريخ.',
};
