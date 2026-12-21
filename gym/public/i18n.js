/* الترجمة الإنجليزية: المفتاح هو النص العربي كما يظهر في الواجهة.
   translate(s) ترجع النص كما هو إذا لم تجد له ترجمة، فبيانات الصالة (الأسماء وغيرها) تبقى كما كُتبت. */
const EN = {
  // عام
  'برنامج الصالات الرياضية': 'Gym Manager', 'حفظ': 'Save', 'إلغاء': 'Cancel', 'إغلاق': 'Close', 'حذف': 'Delete', 'تعديل': 'Edit', 'خروج': 'Log out',
  'الكل': 'All', 'اليوم': 'Today', 'يوم': 'days', 'أيام': 'days', 'عضو': 'members', 'مدرب': 'Coach', 'متدرب': 'Trainee', 'مالك': 'Owner', 'مالك الصالة': 'Gym owner',
  'ر.س': 'SAR', 'كجم': 'kg', 'من': 'of', 'إلى': 'to', 'اختياري': 'Optional', 'حدث خطأ': 'Something went wrong', '،': ',',
  'صباح الخير': 'Good morning', 'مساء الخير': 'Good evening',
  'السبت': 'Saturday', 'الأحد': 'Sunday', 'الاثنين': 'Monday', 'الثلاثاء': 'Tuesday', 'الأربعاء': 'Wednesday', 'الخميس': 'Thursday', 'الجمعة': 'Friday',
  'يناير': 'Jan', 'فبراير': 'Feb', 'مارس': 'Mar', 'أبريل': 'Apr', 'مايو': 'May', 'يونيو': 'Jun', 'يوليو': 'Jul', 'أغسطس': 'Aug', 'سبتمبر': 'Sep', 'أكتوبر': 'Oct', 'نوفمبر': 'Nov', 'ديسمبر': 'Dec',
  // الدخول
  'أهلاً بعودتك': 'Welcome back', 'سجّل دخولك برقم الجوال': 'Sign in with your mobile number', 'سجّل صالتك': 'Register your gym', 'أنشئ حساب الصالة وابدأ في دقيقة': 'Create your gym account and start in a minute',
  'اسم الصالة': 'Gym name', 'اسمك': 'Your name', 'المدينة': 'City', 'رقم الجوال': 'Mobile number', 'كلمة السر': 'Password', 'دخول': 'Sign in', 'إنشاء حساب الصالة': 'Create gym account',
  'عندك حساب؟': 'Already have an account?', 'صاحب صالة جديد؟': 'New gym owner?', 'سجّل الدخول': 'Sign in', 'جرّب الصالة التجريبية بضغطة واحدة': 'Try the demo gym in one tap',
  'اشتراكات، حضور، مدربين، برامج تمرين وأكل، وتطبيق لكل متدرب.': 'Memberships, attendance, coaches, workout and diet plans, and an app for every member.',
  'اشتراكات ومدفوعات': 'Memberships & payments', 'حضور بالـ QR': 'QR check-in', 'برامج تمرين': 'Workout plans', 'متابعة التقدم': 'Progress tracking',
  // القائمة
  'الرئيسية': 'Home', 'الأعضاء': 'Members', 'الحضور': 'Attendance', 'المدربين': 'Coaches', 'الحصص': 'Classes', 'المالية': 'Finance', 'المزيد': 'More',
  'متدربيني': 'My trainees', 'حسابي': 'Account', 'برنامجي': 'My plan', 'الأكل': 'Diet', 'تقدمي': 'Progress',
  // لوحة المالك
  'ابحث عن عضو أو جوال': 'Search member or mobile', 'عضو جديد': 'New member', 'حضروا اليوم': 'Checked in today', 'أعضاء باشتراك ساري': 'Active members', 'حضور اليوم': 'Check-ins today',
  'تنتهي خلال أسبوع': 'Expiring this week', 'لا توجد مبالغ معلّقة': 'No outstanding payments', 'مبالغ لم تُحصّل': 'Unpaid', 'الدخل الشهري': 'Monthly revenue', 'آخر 6 شهور': 'Last 6 months',
  'حالة الاشتراكات': 'Membership status', 'كل الأعضاء': 'All members', 'ساري': 'Active', 'قرب ينتهي': 'Expiring soon', 'منتهي': 'Expired', 'الحضور آخر 7 أيام': 'Attendance, last 7 days',
  'حصص اليوم': "Today's classes", 'كل الحصص': 'All classes', 'لا توجد حصص اليوم': 'No classes today', 'تحتاج تجديد': 'Needs renewal', 'الأكثر التزاماً هذا الشهر': 'Most consistent this month',
  'لا اشتراكات تنتهي قريباً': 'Nothing expiring soon', 'كل الاشتراكات سارية': 'All memberships are active', 'لا يوجد حضور بعد': 'No check-ins yet', 'بدون اشتراك': 'No membership', 'بدون مدرب': 'No coach',
  // الأعضاء
  'بحث بالاسم أو الجوال': 'Search by name or mobile', 'العضو': 'Member', 'الباقة': 'Plan', 'الاشتراك': 'Membership', 'المدرب': 'Coach', 'آخر حضور': 'Last visit', 'حضور': 'Check in',
  'لا يوجد أعضاء': 'No members', 'يبدأ قريباً': 'Starts soon', 'تعديل بيانات العضو': 'Edit member', 'الاسم': 'Name', 'رقم الجوال (يدخل به التطبيق)': 'Mobile number (used to sign in)',
  'كلمة سر جديدة (اتركها فارغة لعدم التغيير)': 'New password (leave empty to keep)', 'النوع': 'Gender', 'ذكر': 'Male', 'أنثى': 'Female', 'الهدف': 'Goal', 'مثال: تخسيس 5 كيلو': 'e.g. lose 5 kg',
  // ملف العضو
  'رجوع للقائمة': 'Back to list', 'إيقاف': 'Deactivate', 'في الصالة اليوم': 'In the gym today', 'التمارين': 'Workouts', 'التقدم': 'Progress', 'الاشتراك الحالي': 'Current membership',
  'يوم باقي': 'days left', 'لا يوجد اشتراك ساري.': 'No active membership.', 'لا يوجد اشتراك ساري': 'No active membership', 'تجديد الاشتراك': 'Renew membership', 'اشتراك جديد': 'New membership',
  'تحصيل الباقي': 'Collect balance', 'تسجيل حضور': 'Check in', 'بيانات العضو': 'Member details', 'الجوال': 'Mobile', 'حضور هذا الشهر': 'Visits this month', 'تمارين آخر 7 أيام': 'Workouts, last 7 days',
  'سجل الاشتراكات': 'Membership history', 'السعر': 'Price', 'المدفوع': 'Paid', 'الباقي': 'Due', 'برنامج التمرين الأسبوعي': 'Weekly workout plan', 'تمرين': 'Workout', 'لم يُكتب برنامج تمرين بعد': 'No workout plan yet',
  'النظام الغذائي (كل وجبة في سطر، مثل: الفطور: بيض وشوفان)': 'Diet plan (one meal per line, e.g. Breakfast: eggs and oats)', 'كتابة النظام': 'Write plan', 'النظام الغذائي': 'Diet plan', 'كل وجبة في سطر': 'One meal per line',
  'لا يوجد نظام غذائي بعد': 'No diet plan yet', 'الوزن': 'Weight', 'قياس': 'Measurement', 'قياس جديد': 'New measurement', 'سجل القياسات': 'Measurement log', 'التاريخ': 'Date', 'الدهون': 'Body fat', 'ملاحظة': 'Note',
  'سجّل قياسين على الأقل ليظهر الرسم': 'Log at least two measurements to see the chart', 'تسجيل قياس جديد': 'Log a measurement', 'الوزن (كجم)': 'Weight (kg)', 'نسبة الدهون % (اختياري)': 'Body fat % (optional)',
  'المبلغ المدفوع الآن (اتركه فارغاً إذا دفع كامل السعر)': 'Amount paid now (leave empty if paid in full)', 'طريقة الدفع': 'Payment method', 'تأكيد الاشتراك': 'Confirm membership', 'المبلغ': 'Amount',
  'نقدي': 'Cash', 'شبكة': 'Card', 'تحويل': 'Transfer', 'تحويل بنكي': 'Bank transfer', 'تغيير الصورة': 'Change photo', 'تمرين جديد': 'New workout', 'تعديل التمرين': 'Edit workout', 'اسم التمرين': 'Workout name',
  'مثال: صدر وترايسبس': 'e.g. Chest & triceps', 'أي يوم': 'Any day', 'الصورة': 'Photo', 'التمرين': 'Exercise', 'جولات': 'Sets', 'عدّات': 'Reps', 'تم اليوم': 'Done today', 'لا يوجد تمارين': 'No exercises',
  'خلّصت التمرين': 'Mark as done', 'خلّصته اليوم': 'Done today', 'صدر': 'Chest', 'ظهر': 'Back', 'أرجل': 'Legs', 'ذراعين': 'Arms', 'أكتاف': 'Shoulders', 'بطن': 'Core', 'كارديو': 'Cardio', 'كروس فت': 'CrossFit', 'يوغا': 'Yoga', 'جماعي': 'Group',
  // الحضور
  'مسح رمز العضو': 'Scan member code', 'تسجيل حضور بالاسم': 'Check in by name', 'اكتب اسم العضو أو جواله': 'Type a name or mobile', 'الحاضرون اليوم': 'Checked in today', 'لم يحضر أحد بعد': 'No one has checked in yet',
  'حاضر': 'Here', 'لا يوجد عضو بهذا الاسم': 'No member with that name', 'الرمز': 'Code', 'تسجيل الحضور': 'Check in',
  'المسح بالكاميرا غير مدعوم في هذا المتصفح. اكتب الرمز أو استخدم البحث بالاسم.': 'Camera scanning is not supported in this browser. Type the code or search by name.',
  'لم يُسمح باستخدام الكاميرا. اكتب الرمز يدوياً.': 'Camera access was denied. Type the code instead.',
  // المدربين والمالية والحصص
  'مدرب جديد': 'New coach', 'التخصص': 'Specialty', 'مثال: كمال أجسام': 'e.g. Bodybuilding', 'إيقاف الحساب': 'Deactivate', 'لم تضف مدربين بعد': 'No coaches yet',
  'الباقات والمدفوعات': 'Plans and payments', 'باقة جديدة': 'New plan', 'الشهر الماضي': 'Last month', 'الباقات': 'Plans', 'آخر المدفوعات': 'Recent payments', 'الطريقة': 'Method', 'لا يوجد مدفوعات': 'No payments',
  'اسم الباقة': 'Plan name', 'مثال: 6 شهور': 'e.g. 6 months', 'المدة بالأيام': 'Duration in days', 'شهر': '1 month', '3 شهور': '3 months', 'سنة': '1 year', 'اشتراكات سابقة': 'Earlier memberships',
  'الحصص الجماعية': 'Group classes', 'جدول الأسبوع': 'Weekly schedule', 'حصة جديدة': 'New class', 'محجوزة': 'Booked', 'مكتملة': 'Full', 'احجز مكانك': 'Book a spot', 'إلغاء الحجز': 'Cancel booking',
  'لا يوجد حصص في الجدول': 'No classes scheduled', 'اسم الحصة': 'Class name', 'مثال: كروس فت': 'e.g. CrossFit', 'الوقت': 'Time', 'أقصى عدد': 'Capacity',
  'إضافة المدربين ومتابعتهم': 'Add and manage coaches', 'جدول الحصص الجماعية': 'Group class schedule', 'الصورة، كلمة السر، شكل التطبيق': 'Photo, password, appearance',
  // المدرب
  'متدربوك في الصالة الآن': 'Your trainees in the gym now', 'كل متدربيك عندهم برنامج تمرين': 'All your trainees have a workout plan', 'في الصالة': 'In the gym', 'بدون هدف محدد': 'No goal set',
  'تمارين هذا الأسبوع': 'Workouts this week', 'الوزن كجم': 'Weight (kg)', 'التغيّر': 'Change', 'برامج': 'Plans', 'لم يُسند لك متدربون بعد': 'No trainees assigned yet',
  // المتدرب
  'رمز الدخول': 'Entry code', 'اعرض الرمز على الاستقبال لتسجيل حضورك': 'Show this code at reception to check in', 'مدربك لم يكتب البرنامج بعد': 'Your coach has not written a plan yet', 'خطة الوجبات': 'Meal plan',
  'ابدأ التمرين': 'Start workout', 'عرض التمرين': 'View workout', 'يوم راحة': 'Rest day', 'لا يوجد تمرين في برنامجك اليوم': 'No workout scheduled today', 'برنامجي كامل': 'Full plan', 'اشتراكك': 'Your plan',
  'لم يبدأ': 'Not started', 'راجع الاستقبال للتجديد': 'See reception to renew', 'سجّلت حضورك اليوم': 'You checked in today', 'سجّل حضوري الآن': 'Check me in now', 'أسبوعك': 'Your week',
  'منذ البداية': 'since start', 'أيام متتالية': 'day streak', 'حصص قريبة': 'Upcoming classes', 'مدربك': 'Your coach', 'اتصال': 'Call',
  // الحساب
  'شكل التطبيق': 'Appearance', 'داكن رياضي': 'Dark athletic', 'فاتح أنيق': 'Light elegant', 'جريء ملوّن': 'Bold colour', 'اللغة': 'Language', 'تغيير كلمة السر': 'Change password', 'تسجيل الخروج': 'Log out',
  'كلمة السر الحالية': 'Current password', 'كلمة السر الجديدة': 'New password', 'رجوع للرئيسية': 'Back to home',
  // رسائل
  'تم الحفظ': 'Saved', 'تم تحديث الصورة': 'Photo updated', 'تعذر قراءة الصورة': 'Could not read the image', 'تم تسجيل الحضور': 'Checked in', 'مسجل حضوره اليوم من قبل': 'Already checked in today',
  'تم الإيقاف': 'Deactivated', 'تم الحجز': 'Booked', 'تم إلغاء الحجز': 'Booking cancelled', 'تم الإلغاء': 'Undone', 'عاش يا بطل': 'Great work, champ', 'تم تغيير كلمة السر': 'Password changed',
  'تم تسجيل حضورك، تمرين موفق': 'You are checked in. Have a great workout', 'أضف باقة أولاً من صفحة المالية': 'Add a plan first from the Finance page',
  'إيقاف حساب المدرب؟ متدربوه سيبقون بدون مدرب.': 'Deactivate this coach? Their trainees will be left without a coach.', 'حذف الباقة؟ الاشتراكات الحالية لا تتأثر.': 'Delete this plan? Existing memberships are not affected.',
  'حذف الحصة؟': 'Delete this class?', 'حذف التمرين؟': 'Delete this workout?', 'إيقاف حساب العضو؟ سجله المالي يبقى محفوظاً.': 'Deactivate this member? Their payment history is kept.',
  // أخطاء السيرفر
  'سجّل الدخول أولاً': 'Please sign in first', 'غير مسموح': 'Not allowed', 'غير موجود': 'Not found', 'محاولات كثيرة، حاول بعد ربع ساعة': 'Too many attempts. Try again in 15 minutes',
  'رقم الجوال أو كلمة السر غير صحيحة': 'Wrong mobile number or password', 'رقم الجوال غير صحيح': 'Invalid mobile number', 'رقم الجوال مسجل من قبل': 'This mobile number is already registered',
  'كلمة السر 6 أحرف على الأقل': 'Password must be at least 6 characters', 'كلمة السر الحالية غير صحيحة': 'Current password is wrong', 'اكتب اسم الصالة واسمك': 'Enter the gym name and your name',
  'اكتب اسم العضو': 'Enter the member name', 'اكتب اسم المدرب': 'Enter the coach name', 'اكتب اسم الباقة': 'Enter the plan name', 'اكتب اسم التمرين': 'Enter the workout name', 'اكتب اسم الحصة واليوم': 'Enter the class name and day',
  'اكتب الوزن أو نسبة الدهون': 'Enter weight or body fat', 'العضو غير موجود': 'Member not found', 'المدرب غير موجود': 'Coach not found', 'الاشتراك غير موجود': 'Membership not found', 'التمرين غير موجود': 'Workout not found',
  'الحصة غير موجودة': 'Class not found', 'الحصة مكتملة': 'This class is full', 'اختر باقة': 'Choose a plan', 'السعر غير صحيح': 'Invalid price', 'المبلغ غير صحيح': 'Invalid amount', 'المبلغ المدفوع غير صحيح': 'Invalid paid amount',
  'عدد الأيام غير صحيح': 'Invalid number of days', 'العدد غير صحيح': 'Invalid capacity', 'الوقت غير صحيح': 'Invalid time', 'الوزن غير صحيح': 'Invalid weight', 'نسبة الدهون غير صحيحة': 'Invalid body fat',
  'التمارين غير صحيحة': 'Invalid exercises', 'الصورة غير صحيحة': 'Invalid image', 'حجم الصورة كبير': 'Image is too large', 'لا توجد صورة': 'No photo', 'الرمز غير معروف في هذه الصالة': 'This code is not known in this gym',
  'حدث خطأ، حاول مرة أخرى': 'Something went wrong. Please try again',
};

/* بيانات الصالة التجريبية فقط، حتى تظهر النسخة الإنجليزية من العرض كاملة */
const EN_DEMO = {
  'نادي القمة': 'Peak Fitness Club', 'الرياض': 'Riyadh', 'صدر وترايسبس': 'Chest & Triceps', 'ظهر وبايسبس': 'Back & Biceps', 'أرجل وأكتاف': 'Legs & Shoulders',
  'بنش برس': 'Bench press', 'تجميع دمبل': 'Dumbbell fly', 'ضغط ترايسبس بالحبل': 'Rope pushdown', 'سحب أمامي': 'Lat pulldown', 'تجديف بار': 'Barbell row', 'بايسبس دمبل': 'Dumbbell curl',
  'سكوات': 'Squat', 'دفع أرجل': 'Leg press', 'ضغط أكتاف': 'Shoulder press', 'لياقة جماعية': 'Group fitness', 'تحمّل وكارديو': 'Endurance & cardio', 'كمال أجسام': 'Bodybuilding', 'لياقة وتخسيس': 'Fitness & weight loss',
  'زيادة كتلة عضلية': 'Build muscle', 'تنشيف': 'Cutting', 'تخسيس 8 كيلو': 'Lose 8 kg', 'لياقة عامة': 'General fitness', 'قوة': 'Strength', 'تخسيس': 'Weight loss', 'شد الجسم': 'Toning', 'زيادة عضل': 'Muscle gain',
  'الفطور': 'Breakfast', 'الغداء': 'Lunch', 'العشاء': 'Dinner', 'قبل التمرين': 'Pre-workout', 'ماء': 'Water', '3 بيضات + شوفان': '3 eggs + oats', 'صدر دجاج + رز + سلطة': 'Chicken breast + rice + salad',
  'موزة + قهوة': 'Banana + coffee', 'تونة + خبز بر': 'Tuna + wholewheat bread', '3 لتر يومياً': '3 litres a day',
};
const EN_NAMES = {
  'خالد': 'Khalid', 'العتيبي': 'Al-Otaibi', 'سلطان': 'Sultan', 'الحربي': 'Al-Harbi', 'ريم': 'Reem', 'القحطاني': 'Al-Qahtani', 'فهد': 'Fahad', 'الدوسري': 'Al-Dosari', 'عبدالله': 'Abdullah', 'الشهري': 'Al-Shehri',
  'نورة': 'Noura', 'السبيعي': 'Al-Subaie', 'سارة': 'Sara', 'المطيري': 'Al-Mutairi', 'ماجد': 'Majed', 'الغامدي': 'Al-Ghamdi', 'يوسف': 'Yousef', 'الزهراني': 'Al-Zahrani', 'هند': 'Hind', 'العنزي': 'Al-Anazi', 'تركي': 'Turki', 'البقمي': 'Al-Baqami',
  'سعد': 'Saad', 'بندر': 'Bandar', 'نايف': 'Naif', 'ريان': 'Rayan', 'أنس': 'Anas', 'زياد': 'Ziyad', 'مشعل': 'Mishal', 'وليد': 'Waleed', 'هاني': 'Hani', 'سامي': 'Sami', 'لمى': 'Lama', 'جود': 'Joud', 'دانة': 'Dana', 'رهف': 'Rahaf',
  'غادة': 'Ghada', 'طلال': 'Talal', 'راكان': 'Rakan', 'عمر': 'Omar', 'حمد': 'Hamad', 'ثامر': 'Thamer', 'ليان': 'Layan', 'شهد': 'Shahad', 'بسام': 'Bassam', 'مازن': 'Mazen', 'فيصل': 'Faisal', 'نواف': 'Nawaf', 'عادل': 'Adel', 'يزيد': 'Yazeed',
  'القرني': 'Al-Qarni', 'العمري': 'Al-Amri', 'الشمري': 'Al-Shammari', 'الجهني': 'Al-Juhani', 'البلوي': 'Al-Balawi', 'العسيري': 'Al-Asiri', 'السلمي': 'Al-Sulami', 'الرشيدي': 'Al-Rashidi', 'الحازمي': 'Al-Hazmi', 'الثبيتي': 'Al-Thubaiti',
};
const DEMO_ON = () => typeof state !== 'undefined' && state.gym?.name === 'نادي القمة';

function translate(s) {
  if (!s) return s;
  if (EN[s] !== undefined) return EN[s];
  const colon = s.endsWith(':') ? s.slice(0, -1) : null;
  if (colon && EN[colon] !== undefined) return EN[colon] + ':';
  if (!DEMO_ON()) return s;
  if (EN_DEMO[s] !== undefined) return EN_DEMO[s];
  // وزن مثل "60 كجم"
  const kg = /^([\d.]+) كجم$/.exec(s);
  if (kg) return kg[1] + ' kg';
  // أسماء الصالة التجريبية، مع بقاء أي نص إنجليزي حولها كما هو
  let hit = s.includes('نادي القمة');
  const out = s.replace('نادي القمة', EN_DEMO['نادي القمة']).replace(/[\u0600-\u06FF]+/g, (w) => { if (EN_NAMES[w]) { hit = true; return EN_NAMES[w]; } return w; });
  return hit ? out : s;
}
