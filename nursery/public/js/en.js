// النص العربي هو المفتاح: كل سطر "عربي|English". علامة # مكان أي رقم، و{} مكان اسم أو قيمة ({2} لتبديل الترتيب)
window.EN = {}; window.EN_RULES = [];
// قاموس من سطور، ونفس الطريقة لصياغة السعودية في sa.js
window.readDict = (text, map, rules) => {
  const list = [];
  for (const line of text.split('\n')) {
    const i = line.indexOf('|'); if (i < 1) continue; const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    if (!k.includes('{}')) { map[k] = v; continue; }
    // {} أي نص، و# رقم بس. الجملة اللي فيها سؤال ما بتاكلش سؤال تاني معاها
    const any = k.includes('؟') ? '([^؟]+?)' : '(.+?)', kinds = k.match(/\{\}|#/g), re = new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\}|#/g, (m) => (m === '#' ? '(\\d[\\d,.]*)' : any))}$`);
    list.push([k.replace(/\{\}/g, '').length, [re, (t, ...a) => { const w = a.filter((_, x) => kinds[x] === '{}'), d = a.filter((_, x) => kinds[x] === '#'); let n = 0, m = 0; return v.replace(/\{(\d?)\}|#/g, (x, o) => (x === '#' ? d[m++] ?? '' : t(w[o ? o - 1 : n++] ?? ''))); }]]);
  }
  rules.push(...list.sort((a, b) => b[0] - a[0]).map((x) => x[1])); // الأطول أدق
};
// بيترجم جملة: الجملة كلها، وبعدها أجزائها حوالين ·، وبعدها القوالب، وبعدها الفواصل
window.sayWith = (text, en) => {
  const map = en ? window.EN : window.SA, rules = en ? window.EN_RULES : window.SA_RULES, ar = /[\u0600-\u06FF]/, s = text.trim(), put = (v) => text.replace(s, () => v), t = (x) => (ar.test(x) ? window.sayWith(x, en) : x);
  // الجزء اللي يفضل عربي (اسم أو فصل) يتعزل اتجاهه جوه الجملة الإنجليزي
  const parts = (sep, to) => put(s.split(sep).map(t).map((p) => (en && ar.test(p) ? `\u2068${p}\u2069` : p)).join(to));
  if (map[s]) return put(map[s]);
  if (s.includes(' · ')) return parts(' · ', ' · ');
  const nums = [], k = s.replace(/\d[\d,.]*/g, (m) => { nums.push(m); return '#'; });
  if (map[k]) return put(map[k].replace(/#/g, () => nums.shift() ?? ''));
  for (const [re, f] of rules) { const m = re.exec(s); if (m) return put(f(t, ...m.slice(1))); }
  for (const [sep, to] of [[' ← ', ' → '], ['. ', '. '], [': ', ': '], ['، ', ', ']]) if (s.includes(sep)) return parts(sep, en ? to : sep);
  window.MISS?.add(k); return text;
};
readDict(`
مفيش نت دلوقتي|No internet right now
حصلت مشكلة، جرّب تاني|Something went wrong, please try again
من غير مدرسة|no teacher
مدرسة واحدة|one teacher
مدرستين|two teachers
# مدرسات|# teachers
طفل واحد|one child
طفلين|2 children
# طفل|# children
# أطفال|# children
طفل|child
أطفال|children
سنة|1 year
سنتين|2 years
# سنين|# years
شهر|1 month
شهرين|2 months
شهور|months
# شهور|# months
# شهر|# months
# و# شهور|# and # months
# و# شهر|# and # months
# وشهر|# and 1 month
# وشهرين|# and 2 months
إغلاق|Close
حفظ|Save
إلغاء|Cancel
كمّل الخانات المطلوبة|Please fill in the required fields
اتحفظ|Saved
تأكيد|Confirm
الصورة دي مش مدعومة، جرّب JPG أو PNG|This picture type is not supported, try JPG or PNG
الصورة|Picture
الجهاز ده مش بيدعم التسجيل|This device cannot record sound
اسمح للتطبيق يستخدم الميكروفون|Allow the app to use the microphone
اتدفع|Paid
لسه في الميعاد|Not due yet
اتدفع جزء|Part paid
متأخر|Late
ملغية|Cancelled
إيجار|Rent
مرتبات|Salaries
أكل|Food
أدوات وألعاب|Supplies and toys
كهرباء ومياه ونت|Power, water, internet
صيانة|Repairs
دعاية|Marketing
حاجة تانية|Other
الأم|Mother
الأب|Father
الجدة|Grandmother
الجد|Grandfather
العم أو الخال|Uncle
العمة أو الخالة|Aunt
السواق|Driver
حد تاني|Someone else
الشهر اللي قبله|Previous month
الشهر اللي بعده|Next month
من غير فصل|No class
مفيش|None
تحويل مستني|Transfer pending
دفعة|Payment
الحساب|Account
الطفل|Child
ولي الأمر|Parent
المستحق|Due
مفيش أطفال بالبحث ده|No children match this search
صورة التحويل|Transfer picture
رفض|Reject
تنزيل المطالبات|Create the fees
تحويلات محتاجة تأكيد|Transfers to confirm
الكل|All
عليه فلوس|Owes money
المتأخرين|Late
الإخوات|Siblings
لسه مفيش دفعات|No payments yet
ابحث بالاسم أو الموبايل|Search by name or mobile
بحث|Search
اتحصل|Collected
كل طفل وشهوره|Every child, month by month
في الحضانة دلوقتي|In the nursery now
آخر الدفعات|Latest payments
المزيد|More
تذكير المتأخرين|Remind late parents
هيوصل إشعار لأهل كل طفل متأخر. اللي اتبعت له في آخر # ساعة مش هيتبعت له تاني.|Every parent with a late fee gets a notification. Anyone reminded in the last # hours is skipped.
إرسال|Send
اتبعت التذكير|Reminder sent
اتبعت له تذكير قريب، جرّب بكرة|Reminded recently, try again tomorrow
اتأكد، والإيصال وصل لولي الأمر|Confirmed, and the parent has the receipt
رفض التحويل|Reject the transfer
السبب|Reason
المبلغ ما وصلش الحساب|The money did not reach the account
تسجيل دفعة|Record a payment
تسجيل وطباعة الإيصال|Record and print the receipt
اكتب اسم الطفل|Type the child's name
بيدفع لحد شهر|Paying up to
المستحق بس|What is due only
طريقة الدفع|Payment method
رقم العملية|Reference number
لو تحويل|For a transfer
تاريخ الدفع|Payment date
ملاحظة|Note
اختار الطفل من القايمة|Pick the child from the list
مفيش مستحقات دلوقتي|Nothing due right now
التاريخ|Date
الفصل|Class
الإجمالي|Total
إلغاء الدفعة|Cancel the payment
المبلغ هيرجع مستحق على الطفل، والإيصال هيفضل محفوظ ومكتوب عليه ملغي.|The amount becomes due again, and the receipt is kept and marked as cancelled.
اتلغت|Cancelled
تعديل|Edit
مؤكدة|Confirmed
مستنية تأكيد|Waiting for confirmation
مرفوضة|Rejected
من غير اشتراك|No plan
مفيش مطالبات|No fees
المطالبات|Fees
الدفعات|Payments
ميعاد الدفع|Due date
إلغاء المطالبة|Cancel the fee
الاشتراك والخصم|Plan and discount
بيتطبق على المطالبات الجديدة. خصم الإخوات بيتحسب لوحده.|Applies to new fees. The sibling discount is worked out by itself.
الاشتراك|Plan
نوع الخصم|Discount type
من غير خصم|No discount
نسبة %|Percent %
مبلغ ثابت|Fixed amount
الخصم|Discount
سبب الخصم|Reason for the discount
مطالبة إضافية|Extra fee
إضافة وإشعار الأهل|Add and notify parents
لمين|For whom
كل الأطفال|All children
عن إيه|What for
زي الحضانة|Nursery uniform
مسح|Delete
مفيش مصروفات في الشهر ده|No expenses this month
المصروفات|Expenses
الفلوس راحت فين|Where the money went
مصروف جديد|New expense
النوع|Type
اليوم|Day
مسح المصروف|Delete the expense
المصروف هيتمسح من حسابات الشهر.|It will be removed from this month's accounts.
دخل الخزنة|Money in
الصافي|Net
متأخرات كل الشهور|Late, all months
مفيش دفعات|No payments
مفيش مصروفات|No expenses
اللي دخل واللي خرج في الشهر|What came in and went out this month
آخر # شهور|Last # months
دخل|Income
مصروف|Expense
التحصيل حسب الفصل|Collected by class
طرق الدفع|Payment methods
التفاصيل|Details
عرض الكل ({})|Show all ({})
# من غير مطالبة للشهر ده|# with no fee this month
{}، آخر ميعاد {}|{}, last day {}
{}، منهم {} من شهور فاتت|{}, of which {} from past months
تحصيل {}|{} fees
{} مطالبة، والمتوقع {}|{} fees, expected {}
{}% من {}|{}% of {}
{} من {}|{} of {}
# فصول و# مدرسات|# classes and # teachers
نزلت # مطالبة|# fees created
الاشتراكات والخصومات|Plans and discounts
تنزيل كشف الشهر (Excel)|Download the month sheet (Excel)
مطالبة إضافية (زي، رحلة، كتب)|Extra fee (uniform, trip, books)
تقرير الشهر|Month report
المبلغ ({})|Amount ({})
إيصال رقم {}|Receipt no. {}
الإيصال ده ملغي|This receipt is cancelled
المبلغ شامل ضريبة {}%: {}|Includes {}% VAT: {}
باقي عليه {}|Still owes {}
سجّله: {}|Recorded by {}
طباعة|Print
خصم {} ({})|{} discount ({})
خصم {}|{} discount
الميعاد {}، {}|Due {}, {}
الميعاد {}|Due {}
باقي {}|{} left
إيصال {}|Receipt {}
{}، {} في الشهر|{}, {} a month
إخواته: {}|Siblings: {}
أهلاً {}، تذكير بمصاريف {}: {} {}. شكراً لحضرتك.|Hello {}, a reminder about the fees for {}: {} {}. Thank you.
واتساب|WhatsApp
تذكير في التطبيق|Remind in the app
آخر تذكير {}|Last reminder {}
مطالبة|Fee
خصم على المطالبة دي ({})|Discount on this fee ({})
فصل {}|{} class
اتضافت لـ {}|Added for {}
مرتبات الشهر المتسجلة للموظفات {}، ولسه ما اتسجلتش مصروف.|This month's salaries come to {} and are not recorded as an expense yet.
{} في {}|{} in {}
# دفعة|# payments
الخصومات في الشهر ده {}|Discounts this month: {}
تقرير {}|{} report
الأرقام تحت الأعمدة بالألف {}|Figures under the bars are in thousands of {}
الفطار|Breakfast
الغدا|Lunch
سناك|Snack
خلصه كله|All of it
أغلبه|Most of it
شوية|A little
ما أكلش|Did not eat
مبسوط|Happy
هادي|Calm
تعبان|Unwell
زعلان|Sad
مبلول|Wet
اتغير|Changed
ناشف|Dry
راح الحمام|Used the toilet
في الحضانة|In the nursery
خرج|Left
غايب|Absent
لسه ما وصلش|Not here yet
تذكير|Remind
فتح|Open
مفيش حاجة مستنياك دلوقتي|Nothing is waiting for you
أهل في الطريق|Parents on the way
النهارده|Today
بكرة|Tomorrow
أعياد ميلاد الأسبوع|Birthdays this week
محتاج قرارك|Needs your decision
الفصول دلوقتي|Classes right now
تعديل الفصل|Edit the class
(إجازة)|(on leave)
(مش موجودة)|(not here)
{} (إجازة)|{} (on leave)
{} (مش موجودة)|{} (not here)
فتح الفصل|Open class
الفصول|Classes
فصل جديد|New class
اسم الفصل|Class name
عدد الأماكن|Places
السن من (شهر)|Age from (months)
لحد (شهر)|To (months)
مدرسة لكل كام طفل|Children per teacher
لو العدد زاد بيوصلك تنبيه|You get an alert when there are too many
الرسمة|Picture
اللون|Colour
المدرسات (الأولى هي مدرسة الفصل)|Teachers (the first is the class teacher)
قفل الفصل|Close the class
الفصل اتقفل|Class closed
ما وصلش|Not here
وصل|Arrived
نوم|Nap
المزاج|Mood
صور|Photos
الحمام|Toilet
حرارة|Temperature
رضعة|Bottle
نجمة|Star
بلاغ|Incident
اختار طفل أو أكتر وسجّل اللي حصل|Pick one or more children and record what happened
كل الحاضرين|Everyone here
الملف|Profile
إلغاء التحديد|Clear
لسه مفيش فصل متسجل ليك. كلّم المديرة.|You have no class yet. Please speak to the manager.
خطة الأسبوع|This week's plan
قياس تاني|Measure again
اتاخد|Given
تسليم|Hand over
تسجيل غياب|Mark absent
اتسجل|Recorded
متسجلين حضور قبل كده|Already checked in
لو معروف|If known
نام دلوقتي|Asleep now
صحي|Woke up
درجة الحرارة|Temperature
الكمية (مل)|Amount (ml)
إرسال للأهل|Send to parents
حصل إيه|What happened
إرسال النجمة|Send the star
على إيه|What for
ساعد زميله|Helped a friend
عدد النجوم|Number of stars
اختار طفل واحد للبلاغ|Pick one child for an incident
بيوصل فوراً لأهله وللمديرة.|The parents and the manager get it at once.
الساعة|Time
المكان|Place
الحديقة|Garden
اتعمل إيه|What was done
تأكيد الدوا|Confirm the medicine
رجوع|Back
مفيش أطفال جوه الحضانة|No children in the nursery
مفيش حد هنا|Nobody here
ما وصلوش|Not arrived
خرجوا|Left
موافقة|Approve
منع|Block
أشخاص جداد مستنيين موافقتك|New people waiting for your approval
ابحث عن طفل|Find a child
الاستلام|Pickup
الطفل ما يخرجش غير مع حد أهله ضافوه والمديرة وافقت عليه|A child leaves only with someone the parents added and the manager approved
اتسجل الوصول|Arrival recorded
رجوع في التسجيل|Undo
اتوافق عليه|Approved
ممنوع من الاستلام|Not allowed to pick up
ممنوع من الاستلام، {}|Not allowed to pick up, {}
اتشال|Removed
الطفل مش متسجل جوه الحضانة|This child is not checked in
النهارده بس|Today only
هو ده|This is them
لسه مستني موافقة المديرة|Still waiting for the manager
كود الاستلام (# أرقام)|Pickup code (# digits)
كود الاستلام|Pickup code
تأكيد بالكود|Confirm with code
الكود ظاهر في تطبيق ولي الأمر، وبيتغير كل يوم.|The code is in the parent's app and changes every day.
تسليم بالكود|Hand over with a code
الكود بيبقى في تطبيق ولي الأمر، ولكل مستلم كود مختلف كل يوم.|The code is in the parent's app. Each person has a different code every day.
الكود|Code
طلبات دوا مستنية|Medicine requests waiting
إضافة|Add
لسه|Not yet
مفيش دوا متسجل النهارده|No medicine today
مفيش حالات متسجلة|No cases recorded
أهله شافوه|Seen by parents
أهله لسه ما شافوش|Not seen by parents yet
مفيش بلاغات|No incidents
الأسبوع اللي قبله|Previous week
الأسبوع اللي بعده|Next week
الأكل والصحة|Food and health
القايمة والحساسية والدوا والبلاغات|Menu, allergies, medicine and incidents
قايمة الأكل|Menu
دوا النهارده|Medicine today
الحساسية والحالات|Allergies and conditions
البلاغات|Incidents
من شاشة الفصل أو ملف الطفل|From the class screen or the child's profile
اتوافق، والمواعيد نزلت عند المدرسة|Approved, the teacher now has the times
الأكل|Food
مكرونة وفراخ|Pasta and chicken
فيه إيه بيعمل حساسية|Allergens in it
اتنسخت للأسبوع الجاي|Copied to next week
حرف {}|Letter {}
تعميم للأهالي|Message to all parents
# غايبين و# خرجوا|# absent and # left
من غير فصل: {}|No class: {}
من {} لحد {} شهر|{} to {} months
{} مع {}، والمطلوب مدرسة لكل {}|{} with {}, one teacher per {} is needed
{} طفل في الحضانة من {}|{} of {2} children here
أهلاً {}|Hello {}
رقم {}|Number {}
تصوير وإرسال للأهل|Take photos for parents
لعبة للفصل|Class game
حرارته {}، وأهله اتبلغوا|has {}°, parents were told
عنده حساسية {}، و{} النهارده {}|is allergic to {}, and today's {} is {}
{} الساعة {}|{} at {}
في الطريق لاستلام {}، {}|is coming for {}, {}
لسه ما اتسجلوش: {}|Not checked in yet: {}
{} حاضرين من {}|{} of {} here
اتسجل. ما اتسجلش لـ {}|Recorded. Not recorded for {}
وصل {}|Arrived {}
غياب {}|{}: absent
أكل {}|{}: food
نوم {}|{}: nap
مزاج {}|{}: mood
حرارة {}|{}: temperature
من {} وطالع بيوصل تنبيه فوري لأهله وللمديرة.|From {} up, the parents and the manager are alerted at once.
رضعة {}|{}: bottle
ملاحظة عن {}|Note about {}
نجمة لـ {}|A star for {}
بلاغ عن {}|Incident: {}
{}، ميعاد {}. أكد إن الجرعة اتاخدت دلوقتي.|{}, due {}. Confirm that the dose was given now.
خرج {} مع {}|Left {} with {}
{} في الطريق، {}|{} on the way, {}
جوه ({})|Inside ({})
يوم {} بس|{} only
هيستلم {}|will pick up {}
طلب {}|asked by {}
{} هيرجع متسجل جوه الحضانة.|{} will be checked in again.
مين هيستلم {}؟|Who is picking up {}?
{} خرج مع {}|{} left with {}
{} خرجت مع {}|{} left with {}
حرارته {} الساعة {}، فصل {}|has {}° at {}, {} class
لحد {}|until {}
نسخ للأسبوع الجاي|Copy to next week
اتاخد {}|Given {}
أسبوع {}|Week of {}
شهادة الميلاد|Birth certificate
كارت التطعيمات|Vaccination card
بطاقات الأهل|Parents' IDs
صور شخصية|Passport photos
العقد|Contract
الحروف واللغة|Letters and language
الأعداد|Numbers
الكلام|Speech
الحركة واليد|Movement and hands
التعامل مع الناس|Social skills
الاعتماد على نفسه|Independence
حاضر|Here
مفيش أطفال هنا|No children here
كل الفصول|All classes
مقيدين|Enrolled
متوقفين|Paused
سابوا الحضانة|Left the nursery
ابحث باسم الطفل أو ولي الأمر أو الموبايل|Search by child, parent or mobile
الأطفال|Children
حساسية من|Allergic to
حالة صحية أو دوا دايم|Condition or regular medicine
فصيلة الدم|Blood type
الدكتور ورقمه|Doctor and number
أكل ممنوع أو مش بيحبه|Food to avoid
تعديل بيانات الطفل|Edit the child
طفل جديد|New child
اسم الطفل|Child's name
بنت|Girl
ولد|Boy
تاريخ الميلاد|Date of birth
أول يوم|First day
يتحدد بعدين|Decide later
اسم ولي الأمر|Parent's name
موبايل ولي الأمر|Parent's mobile
صلة القرابة|Relation
ملاحظات للحضانة بس|Notes for staff only
رابط الدخول|Sign-in link
انسخه من الشاشة|Copy it from the screen
اتنسخ|Copied
مسموح|Allowed
مستني الموافقة|Waiting for approval
ممنوع|Blocked
شيل|Remove
وصل الحضانة|Arrived at the nursery
خرج من الحضانة|Left the nursery
نايم دلوقتي|Asleep now
أخد نجمة|Got a star
مع|with
مع {}|with {}
شفت البلاغ|I have read it
لسه مفيش حاجة متسجلة في اليوم ده|Nothing recorded for this day yet
مسح التسجيل|Delete the entry
هيختفي كمان من تطبيق ولي الأمر.|It also disappears from the parent's app.
يومه|Day
بياناته|Details
أهله والاستلام|Family and pickup
التعليم|Learning
الصحة|Health
اليوم اللي قبله|Previous day
اليوم اللي بعده|Next day
السن|Age
المدرسات|Teachers
حضور الشهر|This month
إخواته|Siblings
أهله موافقين على صوره وعلى الصور الجماعية.|The parents agree to photos, including group photos.
أهله موافقين على صوره لوحده بس، من غير صور جماعية.|The parents agree to photos of this child alone, not in a group.
أهله مش موافقين على التصوير، وأي صورة ليه مش هتتنشر.|The parents do not agree to photos, so none will be posted.
مقيد|Enrolled
متوقف مؤقتاً|Paused
ساب الحضانة|Left
حالة الطفل|Status
البيانات|Details
الأوراق|Papers
موافقة التصوير|Photo consent
ولي الأمر هو اللي بيغيرها من تطبيقه.|Only the parent can change this, from their app.
الأساسي|Main
مش بيشوف المصاريف|Cannot see fees
مش بيستلم|Does not pick up
على التطبيق|On the app
رابط دخول|Sign-in link
ضيف ولي أمر عشان يتابع ابنه|Add a parent so they can follow the child
غير أولياء الأمور مفيش حد متضاف.|Nobody added besides the parents.
أولياء الأمور|Parents
مسموح لهم بالاستلام|Allowed to pick up
تغيير الصورة|Change the picture
هيخرج من الفصل والمطالبات الجاية، وسجله هيفضل محفوظ.|They leave the class and future fees. The record is kept.
الصورة اتغيرت|Picture changed
ولي أمر|Parent
الاسم|Name
الموبايل|Mobile
هو اللي بنكلمه الأول|The one we call first
المصاريف|Fees
يشوف ويدفع|Can see and pay
مسموح له يستلم|Can pick up
اتضاف|Added
شيل ولي الأمر|Remove the parent
شخص يستلم الطفل|Pickup person
إرسال للموافقة|Send for approval
الاسم بالكامل|Full name
يوم واحد بس|One day only
سيبها فاضية لو مسموح له دايماً|Leave empty if always allowed
المنع|Block
ممنوع يستلم الطفل|Must not pick up the child
صورته (بتساعد في التأكد عند الباب)|Their picture (helps at the door)
اتبعت للمديرة|Sent to the manager
الصورة جاهزة|Picture ready
الطول|Height
سم|cm
الوزن|Weight
كجم|kg
ساري|Active
مرفوض|Rejected
وقف|Stopped
الحساسية|Allergies
حالة صحية|Condition
مش متسجلة|Not recorded
الدكتور|Doctor
مش متسجل|Not recorded
مفيش ممنوعات|Nothing to avoid
لسه مفيش قياسات|No measurements yet
خلص|Finished
مفيش أدوية|No medicine
شفته|Seen
البيانات الصحية|Health details
الطول والوزن|Height and weight
الدوا|Medicine
قياس النهارده|Today's measurement
الطول (سم)|Height (cm)
الوزن (كجم)|Weight (kg)
المديرة|Manager
الحسابات|Accountant
الاستقبال|Reception
مدرسة|Teacher
موجودة|Here
غايبة|Absent
إجازة|On leave
انصرفت|Gone home
ما سجلتش|Not checked in
غياب أو إجازة|Absence or leave
تسجيل حضور|Check in
المدرسات والموظفات|Teachers and staff
الحالة|Status
غياب|Absence
إضافة للفريق|Add to the team
الصلاحية|Role
المسمى|Title
مدرسة الفصل|Class teacher
أول يوم شغل|First working day
المدرسة بتشوف أطفال فصولها بس، ومن غير أي بيانات مالية. المحاسبة ما بتشوفش البيانات الصحية.|A teacher sees only her own classes and no money. The accountant does not see health details.
وقف الحساب|Stop the account
جديد|New
زيارة|Visit
قايمة انتظار|Waiting list
اشترك|Enrolled
ما كملش|Did not go on
كامل|Full
حجز زيارة|Book a visit
طلبات التقديم|Applications
من أول مكالمة لحد أول يوم في الحضانة|From the first call to the first day
طلب جديد|New application
عرفنا منين|How they found us
فيسبوك|Facebook
المرحلة|Stage
ميعاد المتابعة|Follow-up date
تنزيل الكشف|Download the list
أهلاً {}، ده رابط حسابك في {}: {}|Hello {}, this is your account link for {}: {}
الرابط بيفتح لـ {} صفحة يعمل فيها كلمة سر. بيشتغل مرة واحدة ولمدة أسبوع.|The link lets {} set a password. It works once, for a week.
إرسال واتساب|Send on WhatsApp
نسخ|Copy
نام # دقيقة|Slept # minutes
المزاج: {}|Mood: {}
الحمام: {}|Toilet: {}
الحرارة {}|Temperature {}
رضعة # مل|# ml bottle
أخد {}|Had {}
أخد # نجوم|Got # stars
غايب: {}|Absent: {}
# يوم، وغاب #|# days, absent #
حساسية {}|allergic to {}
رسالة لأهله|Message the parents
{} مش هيقدر يشوف الطفل أو يستلمه.|{} will not be able to see or pick up the child.
اختيار صورة|Choose a picture
من {} لـ|{} to
قياس|Measure
# سم|# cm
# كجم|# kg
طلب دوا|Ask for medicine
حضور {}|In {}
الشهر ده: {} حضور، {} غياب، {} إجازة|This month: {} in, {} absent, {} on leave
{} موجودين من {}|{} of {} here
المرتب ({})|Salary ({})
{} مش هيقدر يدخل السيستم من دلوقتي.|{} can no longer sign in.
فاضل # مكان|# places left
المتابعة {}|Follow up {}
أهلاً {}، مع حضرتك {}.|Hello {}, this is {}.
صورة أو تسجيل|Picture or recording
ابدأ المحادثة|Start the chat
اتشافت|Seen
أكدت إنك قريتها|You confirmed reading it
قريتها|I have read it
كل محادثة عن طفل، بينك وبين مدرسته|Each chat is about one child, between you and the teacher
كل محادثة عن طفل واحد، بين أهله ومدرسته والإدارة|Each chat is about one child, with the parents, the teacher and the office
رسايل من الحضانة للأهل|Messages from the nursery to parents
ملف الطفل|Child's profile
صورة|Picture
تسجيل صوت|Voice message
اكتب رسالتك|Write your message
رسالتك|Your message
الرسايل دي من الحضانة. للرد افتح محادثة طفلك.|These messages are from the nursery. To reply, open your child's chat.
اختار محادثة|Choose a chat
الرسايل|Messages
بيسجل. اضغط تاني للإرسال|Recording. Tap again to send
اتأكدت|Confirmed
مين قرا الرسالة|Who read it
أكد|Confirmed
كل الأهالي|All parents
الرسالة|Message
تأكيد القراية|Read receipt
كل ولي أمر يضغط إنه قراها|Every parent taps to confirm
التعميم وصل للأهالي|Sent to the parents
فن ورسم|Art
لعب حر|Free play
محتاج تعديل|Needs changes
نشر للأهل|Post to parents
طلب تعديل|Ask for changes
عجبني|Like
أول نشاط بصوره هيظهر هنا|The first activity with photos will show here
الأنشطة والصور|Activities and photos
كل صورة بتوصل لأهل الأطفال اللي فيها بس|Each photo reaches only the parents of the children in it
وصل للأهل|Sent to parents
التعديل المطلوب|What to change
مسح النشاط|Delete the activity
النشاط وصوره هيتمسحوا من عند الأهل كمان.|The activity and its photos also disappear for the parents.
ضيف فصل الأول|Add a class first
من غير تصوير|No photos
لوحده بس|Alone only
{} (من غير تصوير)|{} (no photos)
{} (لوحده بس)|{} (alone only)
مين في الصور|Who is in the photos
نشاط جديد|New activity
صوّر أو اختار صور (لحد #)|Take or choose photos (up to #)
اسم النشاط|Activity name
لوّنّا حرف الباء|We coloured the letter B
عملوا إيه|What they did
النشاط بينمي إيه|What it develops
من غير تحديد|Not set
اتبعت للمديرة توافق عليه|Sent to the manager for approval
رحلة|Trip
حفلة|Party
اجتماع|Meeting
مناسبة|Event
اللي جاي في الحضانة، وموافقتك على الرحلات|What is coming up, and your consent for trips
الموافقات والاشتراكات بتتجمع لوحدها|Consents and payments are collected by themselves
بيتضاف على حساب اللي يوافق|Added to the account of whoever agrees
موافق|Yes
مش هيروح|Not going
مفيش مناسبات جاية|Nothing coming up
المناسبات والرحلات|Events and trips
ردك وصل|Your answer was sent
مسح المناسبة|Delete the event
هتختفي من عند الأهالي.|It disappears for the parents.
مناسبة جديدة|New event
رحلة حديقة الحيوان|Zoo trip
لحد يوم|Until
لو أكتر من يوم|If more than one day
موافقة ولي الأمر|Parent's consent
مطلوبة|Needed
لفصول محددة (سيبها فاضية للكل)|For certain classes (leave empty for all)
أكدها {}|Confirmed by {}
تعميم|Announcement
مواعيد الرد من {} لحد {}. رسالتك هتوصل، والرد أول ما يبدأ اليوم.|Replies are from {} to {}. Your message will arrive and be answered when the day starts.
أهلاً {}، في تعميم مهم من {} على التطبيق.|Hello {}, there is an important message from {} in the app.
# أكدوا، و# لسه|# confirmed, # to go
# إعجاب|# likes
الاشتراك {}|Price {}
{} و# كمان|{} and # more
لسه ما ردوش: {}|No answer yet: {}
# موافق|# yes
# معتذر|# no
# لسه|# to go
الاشتراك ({})|Price ({})
بيحاول|Trying
قرّب|Almost
عرفه|Got it
الحروف|Letters
اسمع واختار|Listen and pick
اكتب الحرف|Write the letter
كام واحدة؟|How many?
مين أكتر؟|Which has more?
كمّل الشكل|Finish the pattern
الألوان|Colours
مين ده؟|Who is this?
مين الغريب؟|Odd one out
الذاكرة|Memory
حاسس بإيه؟|How do they feel?
برافو! أهله وصلهم الخبر|Well done! The parents were told
في البيت|At home
لسه ما لعبش|Has not played yet
لسه مفيش تقارير|No reports yet
بيتقدم في إيه|Progress by area
حروف عرفها من اللعب|Letters learned by playing
الأخضر عرفه، والأصفر بيحاول فيه. بيتحسب من ألعاب الحروف.|Green is learned, yellow is in progress. Worked out from the letter games.
آخر الألعاب|Latest games
التقارير|Reports
المهارات|Skills
تقرير جديد|New report
المهارات والحروف والحضور بيتضافوا لوحدهم. اكتب بس اللي ما يبانش من الأرقام.|Skills, letters and attendance are added by themselves. Write only what the numbers do not show.
العنوان|Title
بيتميز في إيه|What they are good at
هنشتغل على إيه|What we will work on
التقرير وصل لأهله|The parents have the report
حضر|Came
غاب|Absent
حروف عرفها|Letters known
التقدم|Progress
التقييم|Assessment
مستوى الفصل|Class level
صوت المدرسة|Teacher's voice
المهارة|Skill
كتابة الخطة|Write the plan
الموضوع|Theme
حرف ورقم الأسبوع|Letter and number of the week
ألعاب الأسبوع|Games of the week
الأهل شايفين الخطة، وحرف الأسبوع بيظهر أكتر في ألعاب الأطفال.|Parents can see the plan, and the letter of the week shows up more in the games.
لسه مفيش خطة للأسبوع ده|No plan for this week yet
ما لعبش|Not played
مين محتاج مساعدة في إيه|Who needs help, and with what
لعب الأسبوع|Played this week
التعليم والألعاب|Learning and games
التقييم، وخطة الأسبوع، ونتايج الألعاب|Assessment, weekly plan and game results
النباتات حوالينا|Plants around us
حرف الأسبوع|Letter of the week
رقم الأسبوع|Number of the week
كل يوم هنعمل إيه|What we do each day
تعديل المهارات|Edit skills
المجال|Area
مهارة جديدة|New skill
اتشالت|Removed
أهلاً يا بطل|Hello champion
برافو!|Well done!
جرّب تاني|Try again
خلصت اللعبة!|You finished!
سجّل الحروف بصوتك|Record the letters in your voice
الأطفال بيتعلموا أحسن من صوت مدرستهم. اضغط الميكروفون وقول "ألف، أرنب"، واضغط تاني للحفظ. اللي ما اتسجلش بينطقه صوت الجهاز.|Children learn best from their teacher's voice. Tap the microphone, say "alef, arnab", and tap again to save. The device speaks any letter that is not recorded.
كلام التشجيع|Words of praise
الصوت اتحفظ|Recording saved
# نجمة|# stars
# يوم|# days
# مرة، # دقيقة|# times, # minutes
سماع {}|Play {}
تسجيل {}|Record {}
اسمع، واختار الحرف|Listen, then pick the letter
اسمع تاني|Listen again
فين الأقل؟|Which has less?
فين الأكتر؟|Which has more?
إيه اللي بعده؟|What comes next?
مين صاحب الضل؟|Whose shadow is it?
مين الغريب بينهم؟|Which one does not belong?
دفتر الملصقات|Sticker book
وقت اللعب خلص النهارده|Play time is over for today
نكمل بكرة، وشوف دفتر الملصقات بتاعك.|See you tomorrow. Have a look at your sticker book.
لعبة الأسبوع|Game of the week
خروج|Sign out
للكبار بس|Grown-ups only
ملصق|Sticker
اللعبة دي محتاجة صوت المدرسة. سجّلوه من التعليم والألعاب|This game needs the teacher's voice. Record it in Learning and games
اسمع|Listen
اللي بعده|Next
افتح كارتين زي بعض|Open two matching cards
شاطر!|Good job!
محاولة حلوة!|Nice try!
لعبة تانية|Another game
مين هيلعب؟|Who is playing?
لو اخترت طفل، النتيجة بتتسجل في ملفه.|If you pick a child, the result goes into their profile.
إيه اللي بيبدأ بحرف {}؟|What starts with {}?
كام {}؟|How many: {}?
فين اللون ال{}؟|Where is {}?
فين حاجة لونها {}؟|Find something {}
مين {}؟|Who is {}?
{}. حاسس بإيه؟|{}. How do they feel?
# نجوم|# stars
{} = كام؟|{} = ?
كل {} نجوم بملصق جديد|Every {} stars gets a new sticker
السؤال {} من {}|Question {} of {}
اكتب حرف {}|Write the letter {}
من الأول|Start again
كارت {}|Card {}
معاك {} نجمة|You have {} stars
تاني|Again
الفصل كله على الشاشة|The whole class on the screen
لسه مفيش طفل على حسابك. كلّم الحضانة.|No child on your account yet. Please contact the nursery.
غايب النهارده|Absent today
أنا في الطريق|On my way
تعديل الغياب|Edit the absence
مش جاي|Not coming
الموافقة|Consent
متأخر عليك|Overdue
ادفع|Pay
أكل النهارده|Today's food
الأسبوع|Week
هتوصل بعد قد إيه؟|When will you arrive?
دقيقة|minutes
المدرسة هتجهزه، وتفتح شنطته قبل ما توصل.|The teacher will get your child ready before you arrive.
المدرسة عرفت إنك في الطريق|The teacher knows you are on your way
من يوم|From
تعبان شوية|A bit unwell
المدرسة عرفت|The teacher was told
الكود بتاعك النهارده|Your code for today
كل شخص ليه كود لوحده، وبيتغير كل يوم. ابعت لكل واحد الكود بتاعه بس.|Each person has their own code, and it changes every day. Send each person only their own.
الحضانة عرفت إنك شفته|The nursery knows you have seen it
المصاريف عند ولي الأمر الأساسي|The main parent handles the fees
المستحق عليك|You owe
مفيش حاجة عليك، شكراً|Nothing to pay, thank you
مفيش مستحقات|Nothing due
بيانات التحويل|Transfer details
الدفعات والإيصالات|Payments and receipts
إثبات الدفع|Proof of payment
إرسال للحضانة|Send to the nursery
حوّل على بيانات الحضانة، وبعدها ابعت رقم العملية أو صورتها. الإيصال هيوصلك أول ما تتأكد.|Transfer to the nursery's account, then send the reference number or a picture. You get the receipt once it is confirmed.
وصل للحضانة|The nursery has it
أقصى وقت|Daily limit
الألعاب|Games
فاضل من وقت النهارده|Left for today
إعدادات اللعب|Game settings
أقصى وقت في اليوم|Daily limit
الألعاب الظاهرة|Games shown
لعب إيه|What was played
من تقييم مدرسته ونتايج ألعابه|From the teacher's assessment and the games
أول صورة هتظهر هنا|The first photo will show here
الصور دي مش ظاهرة غير لأهل الأطفال اللي فيها|Only the parents of the children in these photos can see them
التصوير|Photos
أي شخص جديد لازم المديرة توافق عليه الأول، وبعدها يبقى ليه كود لوحده.|The manager must approve any new person first. Then they get their own code.
إنت اللي بتقرر، وتقدر تغير رأيك في أي وقت. الصور ما بتظهرش غير لأهل الأطفال اللي فيها.|You decide, and you can change your mind any time. Only the parents of the children in a photo can see it.
تتصور في الأنشطة وتوصلك إنت بس|Photos during activities, sent only to you
صور جماعية|Group photos
توصل كمان لأهل الأطفال اللي معاه في الصورة|Also reach the parents of the other children in the photo
أي تغيير في الحساسية أو الحالة بيوصل فوراً لمدرسته وللمديرة.|Any change to allergies or conditions reaches the teacher and the manager at once.
سلّم الدوا للحضانة في علبته الأصلية ومكتوب عليها اسمه.|Hand the medicine over in its original box with the child's name on it.
اسم الدوا|Medicine
الجرعة|Dose
# مل|# ml
المواعيد|Times
#:#، #:#|#:#, #:#
بعد الأكل|After food
في الحضانة من {}|In the nursery since {}
خرج مع {} {}|Left with {} {}
هتوصل {}|Arriving {}
{} النهارده فيه حاجة عنده حساسية منها، والمدرسة شايفة التنبيه|Today's {} has something your child is allergic to. The teacher has the alert
لسه ما وافقتش على تصوير {}، فمش هتوصلك صور|You have not agreed to photos of {} yet, so you will not get any
من {}، {}|by {}, {}
مدرسته|Teacher
كود استلام النهارده من {}: {}|Today's pickup code for {}: {}
إضافة شخص للاستلام|Add a pickup person
متأخر {}|Overdue {}
تحويل {} مستني تأكيد الحضانة|Your transfer of {} is waiting for the nursery
# دقيقة|# minutes
ألعاب بتعلم الحروف والأعداد والتفكير، على مستوى {}|Games for letters, numbers and thinking, at {}'s level
يلا نلعب|Let's play
تقدم {}|{}'s progress
ألبوم {}|{}'s album
مين يستلم {}|Who can pick up {}
إضافة شخص|Add a person
أكواد النهارده|Today's codes
صور {}|Photos of {}
ألعاب الأطفال|Children's games
حضور الموظفات|Staff attendance
نسبة الحضور|Attendance
الأماكن المشغولة|Places taken
أولياء أمور على التطبيق|Parents on the app
بنات وأولاد|Girls and boys
مفيش غياب متكرر|No repeated absence
أقل من سنة|Under 1
لسه مفيش لعب|No games played yet
آخر # يوم|Last # days
الحضور كل يوم|Attendance by day
غيابهم كتير|Often absent
أعمار الأطفال|Ages
الألعاب الأكتر لعب|Most played games
الحضانة|Nursery
الشكل|Look
القواعد|Rules
حسابات الأهالي|Parent accounts
سجل التعديلات|Activity log
اسم الحضانة|Nursery name
جملة تحت الاسم|Line under the name
بتفتح|Opens
بتقفل|Closes
أقسام السيستم اللي محتاجينها|Parts of the system you need
السعودية|Saudi Arabia
مصر|Egypt
شعار الحضانة|Nursery logo
بيظهر في القايمة والإيصالات وتطبيق الأهل|Shown in the menu, receipts and the parents' app
لون السيستم|System colour
واقف|Stopped
آخر يوم للدفع في الشهر|Last day to pay each month
خصم الأخ التاني %|Second child discount %
ضريبة القيمة المضافة %|VAT %
لو الحضانة مسجلة. راجع محاسبك.|If the nursery is registered. Ask your accountant.
تنزل لوحدها أول كل شهر|Created by themselves each month
اللي الأهل هيحوّلوا عليه|Where parents send the money
الاشتراكات|Plans
ما يتمش غير بالكود|Only with a code
الصور|Photos
المديرة توافق قبل ما توصل للأهل|The manager approves them before parents see them
حرارة التنبيه|Fever alert from
وقت اللعب في اليوم (دقيقة)|Daily play time (minutes)
الرد على الأهل من|Replies to parents from
لحد|To
الإشعارات العادية تقف من|Quiet hours from
وترجع|Until
الحرارة والبلاغات والاستلام بتوصل في أي وقت، حتى في وقت الهدوء.|Fever, incidents and pickup always get through, even in quiet hours.
طلب حذف حسابه|Asked to delete the account
حذف|Delete
رابط جديد|New link
مين عمل إيه|Who did what
الإعدادات|Settings
اشتراك جديد|New plan
يوم كامل|Full day
متاح لأطفال جداد|Open to new children
السعر الجديد بيمشي على المطالبات الجاية بس.|A new price applies to future fees only.
مفيش إشعارات|No notifications
الإشعارات|Notifications
على iPhone ضيف التطبيق للشاشة الرئيسية الأول، وبعدها شغّل الإشعارات|On iPhone, add the app to the Home Screen first, then turn on notifications
الجهاز ده مش بيدعم الإشعارات|This device does not support notifications
الإشعارات مقفولة من إعدادات المتصفح|Notifications are blocked in the browser settings
الإشعارات اشتغلت|Notifications are on
مصاريف ابني|My child's fees
ألعاب ابني|My child's games
إجازة النهارده|On leave today
لسه ما سجلتش حضور|Not checked in yet
تسجيل انصراف|Check out
رجعت الشغل|Back at work
العربية|Arabic
إيقاف|Turn off
تشغيل|Turn on
كلمة السر|Password
تغيير|Change
طلب حذف الحساب|Ask to delete my account
الحساب والشكل|Account and look
اللغة|Language
الوضع الليلي|Dark mode
سياسة الخصوصية|Privacy policy
انصرافك اتسجل|You are checked out
حضورك اتسجل|You are checked in
تغيير كلمة السر|Change password
الحالية|Current
الجديدة|New
# حروف أو أرقام على الأقل|At least # letters or digits
الحضانة هتحذف حسابك وبياناتك الشخصية. سجل الطفل وإيصالاته بتفضل عند الحضانة.|The nursery will delete your account and personal details. The child's record and receipts stay with the nursery.
إرسال الطلب|Send the request
# من #، حضور #%|# of #, #% attendance
# أيام|# days
# غياب|# absent
# إجازة|# leave
# حضور|# in
# مرة|# times
التقرير المالي|Money report
كشف الأطفال|Children list
البلد {}، وعليها العملة وكود الموبايل والتوقيت وأيام الإجازة.|The country is {}. It sets the currency, phone code, time zone and weekend.
رفع شعار|Upload a logo
بيانات {}|{} details
آخر دخول {}|Last seen {}
{} من {} على التطبيق|{} of {} on the app
المبلغ في الشهر ({})|Amount per month ({})
تشغيلها على الجهاز ده|Turn on for this device
يوم {}|{}'s day
انصراف {}|Out {}
الشهر ده # يوم حضور|# days in this month
براعم|Baraem
الحضانة كلها في مكان واحد|Your whole nursery in one place
المصاريف واضحة، ويوم الطفل عند أهله لحظة بلحظة، وألعاب بتعلمه بجد.|Clear fees, each child's day shared with the parents as it happens, and games that really teach.
البلد|Country
جرّب السيستم|Try the system
اختار البلد، وبعدها هتدخل بدور مين. الأسماء والأرقام كلها وهمية.|Pick a country, then a role. All names and numbers are made up.
التجربة بتبدأ #:# الصبح في يوم شغل، والبيانات بترجع لأولها كل # ساعات.|The demo starts at #:# on a working day, and the data resets every # hours.
رقم الموبايل|Mobile number
اختار الحضانة|Choose the nursery
افتح حساب لحضانتك|Open an account for your nursery
دخول|Sign in
نسيت كلمة السر؟ اطلب من الحضانة رابط دخول جديد.|Forgot your password? Ask the nursery for a new sign-in link.
اسم المديرة|Manager's name
كود الاشتراك|Subscription code
البلد بتظبط العملة وكود الموبايل والتوقيت.|The country sets the currency, phone code and time zone.
افتح الحساب|Open the account
عندي حساب|I have an account
كلمة سر جديدة|New password
احفظ وادخل|Save and sign in
التحصيل|Fees
المناسبات|Events
التقرير|Report
التقدم والتقارير|Progress and reports
ألبوم الصور|Photo album
الاستلام وبياناته|Pickup and details
دور تاني|Other role
التقديم|Apply
تنزيل تطبيق أندرويد|Download the Android app
{}. اعمل كلمة سر، وبعدها ادخل برقمك {}.|{}. Set a password, then sign in with your number {}.
طلب غير صحيح|Invalid request
سجّل الدخول الأول|Please sign in first
مش من صلاحياتك|You do not have access to this
محاولات كتير، جرّب بعد ربع ساعة|Too many tries, wait 15 minutes
الشخص|Person
المطالبة|Fee
الدفعة|Payment
المصروف|Expense
التسجيل|Entry
البلاغ|Incident
النشاط|Activity
المناسبة|Event
الطلب|Request
المحادثة|Chat
{}: مش موجود|{}: not found
غير موجود|Not found
اختار حساب|Choose an account
رقم الموبايل أو كلمة السر غلط|Wrong mobile number or password
الرابط ده خلص، اطلب رابط جديد من الحضانة|This link has expired, ask the nursery for a new one
كلمة السر # حروف أو أرقام على الأقل|The password needs at least # letters or digits
فتح حضانة جديدة مقفول في نسخة التجربة|New nurseries cannot be opened in the demo
كود الاشتراك غلط|Wrong subscription code
اكتب اسم الحضانة|Enter the nursery name
اكتب اسمك|Enter your name
مقفول في نسخة التجربة|Not available in the demo
كلمة السر الحالية غلط|The current password is wrong
حساب المديرة بيتحذف مع حساب الحضانة، كلمنا الأول|The manager's account is deleted with the nursery's. Please contact us first
رجع في حذف حسابه|Took back the request to delete the account
الملف كبير زيادة، أقصى حجم # ميجا|The file is too big, the limit is # MB
نوع الملف ده مش مدعوم|This file type is not supported
ارفع الملف تاني|Upload the file again
الملف كبير زيادة|The file is too big
رقم الموبايل ده متسجل لحد تاني في الحضانة|This mobile number belongs to someone else in the nursery
ده متسجل قبل كده|This is already recorded
{} طلب حذف حسابه|{} asked to delete the account
المبلغ|Amount
الرقم|Number
التاريخ غير صحيح|Invalid date
اختيار غير صحيح|Invalid choice
اختار طفل واحد على الأقل|Pick at least one child
العدد كبير زيادة|Too many
رقم الموبايل مش صحيح. اكتبه زي {}|This mobile number is not right. Write it like {}
{} غير صحيح|{} is not valid
بيض|Egg
لبن|Milk
مكسرات|Nuts
فول سوداني|Peanut
سمك|Fish
قمح|Wheat
سمسم|Sesame
صويا|Soy
فراولة|Strawberry
الوقت غير صحيح|Invalid time
اللون غير صحيح|Invalid colour
يوم الاستحقاق|Due day
خصم الإخوات|Sibling discount
نسبة الضريبة|VAT rate
وقت اللعب|Play time
يعرف حروف اسمه|Knows the letters of their name
يميّز # حروف|Knows # letters
يميّز كل الحروف|Knows all the letters
يقول كلمة تبدأ بالحرف|Says a word that starts with a letter
يكتب حروف اسمه|Writes their name
يعد لحد #|Counts to #
يربط الرقم بالعدد|Matches a number to a quantity
يعرف الأكبر والأصغر|Knows bigger and smaller
يجمع على صوابعه|Adds on their fingers
يقول جملة من # كلمات|Says a sentence of # words
يحكي حصل إيه في يومه|Tells what happened in their day
يسمع القصة للآخر|Listens to a whole story
يجاوب على سؤال "ليه"|Answers "why" questions
يمسك القلم صح|Holds a pencil well
يقص على خط|Cuts along a line
يلوّن جوه الحدود|Colours inside the lines
ينط على رجل واحدة|Hops on one foot
يمسك الكورة|Catches a ball
يستنى دوره|Waits their turn
يشارك لعبته|Shares toys
يقول من فضلك وشكراً|Says please and thank you
يعبّر عن زعله بالكلام|Puts feelings into words
ياكل لوحده|Eats alone
يلبس الجزمة لوحده|Puts on shoes alone
يغسل إيده|Washes hands
يستأذن للحمام|Asks for the toilet
يلم ألعابه|Tidies up toys
ج.م|EGP
ر.س|SAR
كاش|Cash
إنستاباي|InstaPay
محفظة موبايل|Mobile wallet
تحويل بنكي|Bank transfer
كارت|Card
مدى|Mada
بطاقة ائتمان|Credit card
مفيش حاجة تتراجع|Nothing to undo
رجع في تسجيل حضور|Undid an attendance entry
الكود ده مش صح النهارده|This code is not right for today
الشخص ده مش في قايمة المسموح لهم|This person is not on the allowed list
اكتب كود الاستلام|Enter the pickup code
سلّم طفل|Handed over a child
الوقت|Time
اسمك مش في قايمة الاستلام|You are not on the pickup list
الأيام غير صحيحة|Invalid days
اكتب السبب|Enter the reason
الوقت ده لسه ما جاش|That time has not come yet
الكمية|Amount
اكتب حصل إيه|Write what happened
اختار الوجبة|Choose the meal
اتقاست دلوقتي في الحضانة|Just measured in the nursery
مفيش تغيير: راجع مين نايم دلوقتي|Nothing changed: check who is asleep now
الأطفال دول مش متسجلين حضور|These children are not checked in
تسجيلات الأيام اللي فاتت ما بتتمسحش|Entries from past days cannot be deleted
مسح تسجيل|Deleted an entry
اختار اليوم|Choose the day
الأسبوع ده فاضي|This week is empty
اكتب المواعيد زي #:# و#:#|Write the times like #:# and #:#
تاريخ النهاية قبل البداية|The end date is before the start
ولي الأمر هو اللي بيطلب الدوا من حسابه|Only the parent can ask for medicine, from their account
اكتب اسم الدوا|Enter the medicine
اكتب الجرعة|Enter the dose
الدوا ده مش سارى النهارده|This medicine is not active today
الجرعة دي اتاخدت قبل كده|This dose was already given
المديرة هي اللي بتوافق|Only the manager can approve
دوا|Medicine
اكتب اتعمل إيه|Write what was done
كتب بلاغ|Wrote an incident
ده ولي أمر|This is a parent
{} مش مقيد دلوقتي|{} is not enrolled now
{} في الحضانة|{} is in the nursery
الوصول {}|Arrived {}
{} حضر النهارده|{} came today
{} حضرت النهارده|{} came today
{} مش متسجل جوه الحضانة|{} is not checked in
الساعة {}|At {}
{} لـ {} ({})|{} to {} ({})
{} مش في الحضانة دلوقتي|{} is not in the nursery now
هيوصل بعد {} دقيقة|Arriving in {} minutes
{} في الطريق لاستلام {}|{} is coming for {}
{} مش هيحضر|{} is not coming
{} مش هتحضر|{} is not coming
{} إلى {}|{} to {}
حرارة {} {}|{} has a temperature of {}
ملاحظة من الحضانة عن {}|A note from the nursery about {}
طلب دوا لـ {}|Medicine request for {}
{} أخد {}|{} had {}
{} أخدت {}|{} had {}
الاستلام والبيانات|Pickup and details
شاطرة!|Well done!
{}، الساعة {}|{}, at {}
هندي {} {} في ميعاده|We will give {} {} on time
طلب الدوا لـ {} ما اتوافقش عليه|The medicine request for {} was not approved
{}، {}، ميعاده {}|{}, {}, due {}
دوا {} اتأخر|Medicine for {} is late
ميعاد دوا {}|Medicine time for {}
خصم|Discount
الشهر غير صحيح|Invalid month
نزّل مطالبات الشهر|Created the month's fees
اختار طريقة الدفع|Choose the payment method
تاريخ الدفع لسه ما جاش|The payment date is in the future
عدد الشهور|Number of months
سجّل دفعة|Recorded a payment
الدفعة دي اتراجعت قبل كده|This payment was already reviewed
اكتب السبب عشان ولي الأمر يعرف|Write the reason so the parent knows
أكد تحويل|Confirmed a transfer
رفض تحويل|Rejected a transfer
الإيصال جاهز|The receipt is ready
الدفعة دي مش متسجلة كدفعة سارية|This payment is not active
اكتب سبب الإلغاء|Write why it is cancelled
لغى دفعة|Cancelled a payment
الدفعة دي لسه من غير إيصال|This payment has no receipt yet
اكتب المطالبة دي عن إيه|Write what this fee is for
أضاف مطالبة|Added a fee
المطالبة دي ملغية|This fee is cancelled
عليها دفعة، الغي الدفعة الأول|It has a payment, cancel the payment first
لغى مطالبة|Cancelled a fee
الخصم أكبر من الباقي|The discount is more than what is left
اكتب سبب الخصم|Write the reason for the discount
عدّل مطالبة|Edited a fee
بعت تذكير|Sent a reminder
اكتب اسم الاشتراك|Enter the plan name
عدّل اشتراك|Edited a plan
عدّل اشتراك طفل|Changed a child's plan
اختار نوع المصروف|Choose the expense type
مسح مصروف|Deleted an expense
مدفوع|Paid
جزء|Part
نزّل كشف الشهر|Downloaded the month sheet
حالة الشهر|Month status
الكاش بيتسجل في الحضانة|Cash is recorded at the nursery
بعت نفس المبلغ قبل كده ومستني التأكيد|You already sent this amount and it is waiting for confirmation
اكتب رقم العملية أو ارفع صورة التحويل|Enter the reference number or upload a picture of the transfer
المبلغ أكبر من المستحق بـ {}. لو دفع مقدم، اختار كام شهر قدام|The amount is {} more than what is due. For an advance payment, choose how many months ahead
وصلت دفعة {}|Payment received for {}
{} {}. الإيصال جاهز|{} {}. The receipt is ready
اتأكد تحويل {}|Transfer for {} confirmed
تحويل {} ما اتأكدش|Transfer for {} was not confirmed
مطالبة جديدة: {}|New fee: {}
{} لـ {}|{} for {}
{}: خصم {}، ميعاد {}|{}: discount {}, due {}
تذكير بمصاريف {}|Reminder: fees for {}
المستحق {} {}|Due: {} {}
تحويل من أهل {}|Transfer from the parents of {}
{} {} محتاج تأكيد|{} {} to confirm
نزّل كشف الأطفال|Downloaded the children list
السن بالشهور|Age in months
تاريخ الدخول|Start date
غيّر الإعدادات|Changed the settings
{} حرارته {}|{} has a temperature of {}
فصل {}، وولي الأمر اتبلغ|{} class, the parent was told
{}، ميعاده {}|{}, due {}
فصل {} محتاج مدرسة|{} class needs a teacher
الأطفال: #، المدرسات: #|Children: #, teachers: #
# طفل ومدرسة واحدة|# children and one teacher
حساسية من أكل النهارده: {}|Allergic to today's food: {}
حد جديد هيستلم {}|A new person will pick up {}
أشخاص جداد للاستلام: #|New pickup people: #
تحويلات محتاجة تأكيد: #|Transfers to confirm: #
أطفال متأخرين في المصاريف: #|Children with late fees: #
أنشطة مستنية موافقتك: #|Activities waiting for you: #
طلبات دوا مستنية: #|Medicine requests waiting: #
طلبات تقديم ميعادها النهارده: #|Applications to follow up today: #
طلبات حذف حساب: #|Account deletion requests: #
اختار المجال|Choose the area
اكتب المهارة|Enter the skill
مهارة جديدة اتعلمها|Learned a new skill
اكتب النجمة دي على إيه|Write what the star is for
اكتب عنوان التقرير|Enter the report title
اكتب بيتميز في إيه|Write what they are good at
اكتب هنشتغل على إيه|Write what to work on
اكتب حرف واحد|Enter one letter
اللعبة مش موجودة|Game not found
اختار ملصق|Choose a sticker
محتاج نجوم أكتر|You need more stars
سجّل الصوت الأول|Record the sound first
نجمة جديدة لـ {}|A new star for {}
تقرير {} جاهز|The report for {} is ready
اكتب اسم الفصل|Enter the class name
عدد الأطفال لكل مدرسة|Children per teacher
اختار مدرسات بس|Choose teachers only
عدّل فصل|Edited a class
أضاف فصل|Added a class
انقل الأطفال لفصل تاني الأول|Move the children to another class first
قفل فصل|Closed a class
تاريخ الميلاد غير صحيح|Invalid date of birth
عدّل ملف طفل|Edited a child
أضاف طفل|Added a child
اكتب الطول أو الوزن|Enter the height or the weight
غيّر موافقة التصوير|Changed the photo consent
غيّر البيانات الصحية|Changed the health details
اكتب اسم ولي الأمر|Enter the parent's name
اختار صلة القرابة|Choose the relation
أضاف ولي أمر|Added a parent
شال ولي أمر|Removed a parent
عمل رابط دخول|Made a sign-in link
اليوم ده فات|That day has passed
اكتب اسم الشخص|Enter the person's name
منع شخص من الاستلام|Blocked a pickup person
أضاف شخص للاستلام|Added a pickup person
اختار الدور|Choose the role
اكتب الاسم|Enter the name
المرتب|Salary
ما ينفعش تشيل صلاحية المديرة من نفسك|You cannot remove your own manager role
عدّل بيانات موظفة|Edited a staff member
أضاف موظفة|Added a staff member
ما ينفعش توقف حسابك|You cannot stop your own account
حساب محذوف|Deleted account
وقف حساب|Stopped an account
فصل {} كامل|{} class is full
حالة طفل: {}|Child status: {}
بيانات {} الصحية اتغيرت|Health details of {} changed
{} يقدر يستلم {}|{} can pick up {}
{} مش هيقدر يستلم {}|{} cannot pick up {}
استلام: {}|Pickup: {}
حساب {} بناءً على طلبه|Account of {}, at their request
اكتب عنوان النشاط|Enter the activity title
نشاط مستني موافقتك|An activity is waiting for you
مسح نشاط|Deleted an activity
النشاط ده اتراجع قبل كده|This activity was already reviewed
تعميم لكل الأهالي|Announcement to all parents
أهل {} ما وافقوش على التصوير|The parents of {} do not agree to photos
أهل {} ما وافقوش على الصور الجماعية|The parents of {} do not agree to group photos
صور جديدة لـ {}|New photos of {}
نشاط جديد لـ {}|New activity for {}
النشاط "{}" محتاج تعديل|The activity "{}" needs changes
رسالة من {}|Message from {}
فصل|Class
المحادثة دي للقراية بس|This chat is read-only
الصور في محادثة الطفل بس|Pictures can be sent only in the child's chat
عليها مطالبات، الغيها الأول|It has fees, cancel them first
مسح مناسبة|Deleted an event
اختار النوع|Choose the type
اكتب اسم المناسبة|Enter the event name
محتاجين موافقتك|We need your consent
أضاف مناسبة|Added an event
المناسبة دي مش محتاجة موافقة|This event needs no consent
المناسبة دي فاتت|This event has passed
الاشتراك مدفوع، كلم الحضانة|It is already paid, contact the nursery
اعتذر عن المناسبة|Declined the event
كام {}|How many: {}
فين {}|Where is {}
برافو|Well done
محاولة حلوة|Nice try
أحمر|red
أصفر|yellow
أخضر|green
أزرق|blue
برتقالي|orange
بنفسجي|purple
بني|brown
أسود|black
أبيض|white
وردي|pink
غضبان|Angry
خايف|Scared
نعسان|Sleepy
تفاحة|apples
موزة|bananas
كورة|balls
سمكة|fish
فراشة|butterflies
نجمة صغيرة|stars
فراولة|strawberries
بالونة|balloons
نحلة|bees
عربية|cars
أخد هدية|They got a present
لعب مع صاحبه|They played with a friend
لعبته اتكسرت|Their toy broke
صاحبه سافر|Their friend went away
حد خد لعبته من غير ما يستأذن|Someone took their toy without asking
# سنين و# شهور|# years, # months
# سنين و# شهر|# years, # months
# سنين وشهر|# years, 1 month
# سنين وشهرين|# years, 2 months
سنة و# شهور|1 year, # months
سنة و# شهر|1 year, # months
سنة وشهر|1 year, 1 month
سنة وشهرين|1 year, 2 months
سنتين و# شهور|2 years, # months
سنتين و# شهر|2 years, # months
سنتين وشهر|2 years, 1 month
سنتين وشهرين|2 years, 2 months
في {}|in {}
# و#|# and #
{}، منهم|{}, of which
من شهور فاتت|from past months
# مطالبة، والمتوقع|# fees, expected
المبلغ شامل ضريبة #%:|Includes #% VAT:
باقي عليه|Still owes
باقي|Left
في الشهر|a month
{}، في الشهر|{}, a month
مرتبات الشهر المتسجلة للموظفات|This month's staff salaries come to
ولسه ما اتسجلتش مصروف.|and are not recorded as an expense yet.
الخصومات في الشهر ده|Discounts this month:
تحويل|Your transfer of
مستني تأكيد الحضانة|is waiting for the nursery
#/#|#/#
الأرنب|Rabbits
النحلة|Bees
الفراشة|Butterflies
السمكة|Fish
العصفور|Birds
السلحفاة|Turtles
النجمة|Stars
النخلة|Palms
نص يوم|Half day
نصف يوم|Half day
يوم كامل بالغدا|Full day with lunch
مساعدة|Assistant
محاسبة|Accountant
استقبال|Reception
مدرسة الفصل|Class teacher
الجيزة|Giza
الرياض|Riyadh
قاعة الحضانة|Nursery hall
اجتماع أولياء الأمور|Parents' meeting
حفلة نص السنة|Mid-year party
تقرير نص الترم|Mid-term report
البحر|The sea
جسمي|My body
البيت|Home
الحيوانات الأليفة|Pets
وسايل المواصلات|Getting around
`, EN, EN_RULES);
EN_RULES.unshift([/^(.+) ·$/, (t, a) => `${t(a)} ·`], [/^· (.+)$/, (t, a) => `· ${t(a)}`], [/^(.+)،$/, (t, a) => `${t(a)},`], [/^، (.+)$/, (t, a) => `, ${t(a)}`], [/^\((.+)\)$/, (t, a) => `(${t(a)})`]);
