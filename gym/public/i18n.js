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
  // مزايا يناير
  "أقصى أيام تجميد لكل اشتراك": "Max freeze days per plan",
  "أوقات الرجال والسيدات": "Men's & women's hours",
  "أوقات الرجال والسيدات، التجميد، المكافآت": "Men's & women's hours, freezes, rewards",
  "إعدادات الصالة": "Gym settings",
  "إنهاء التجميد": "End freeze",
  "ابعت دعوة": "Send an invite",
  "ابعتها على واتساب": "Send on WhatsApp",
  "اتبعتت": "Sent",
  "اتبعتلهم رسالة": "Messaged",
  "اسم صاحبك": "Friend's name",
  "اشتراكي": "My plan",
  "اشترك": "Joined",
  "اشتركوا": "Joined",
  "اطلب التجديد": "Request renewal",
  "اطلب التجميد": "Request a freeze",
  "الإعدادات": "Settings",
  "التجميد، الغياب، هات صاحبك، وأوقات الأقسام": "Freezes, absences, referrals and section hours",
  "الدعوة غير موجودة": "Invite not found",
  "السبب": "Reason",
  "الطلبات": "Requests",
  "العضو يطلب من التطبيق، وأنت توافق": "Members request in the app, you approve",
  "الغايبين ورسالة واتساب جاهزة": "Absent members with a ready WhatsApp message",
  "بطلوا ييجوا": "Stopped coming",
  "تأكيد ودفع": "Confirm & pay",
  "تتضاف لاشتراك صاحب الدعوة لما صاحبه يشترك": "Added to the referrer's plan when their friend joins",
  "تجميد": "Freeze",
  "تجميد الاشتراك": "Freeze plan",
  "تجميد وتجديد ودعوات": "Freezes, renewals and invites",
  "تسجيل عضو من دعوة": "Register member from invite",
  "تغيير المدة": "Change threshold",
  "تنبيه الغياب بعد كام يوم": "Absence alert after (days)",
  "جدّد اشتراكك": "Renew your plan",
  "جه يوم مجاني": "Used free day",
  "حفظ الإعدادات": "Save settings",
  "دعوات": "Invites",
  "دعوات هات صاحبك": "Bring-a-friend invites",
  "دعواتي": "My invites",
  "رفض": "Decline",
  "رقم جواله": "Their phone number",
  "سجّله": "Register",
  "صاحب الدعوة هياخد المكافأة أول ما العضو يشترك": "The referrer gets the reward as soon as this member subscribes",
  "طلبات التجديد من التطبيق": "Renewal requests from the app",
  "طلبات التجميد": "Freeze requests",
  "طلباتي": "My requests",
  "قسم الرجال": "Men's section",
  "قسم السيدات": "Women's section",
  "كام يوم": "How many days",
  "لسه ما اتكلمناش معاهم": "Not contacted yet",
  "لسه ما بعتش رسائل": "No messages sent yet",
  "ما طلبتش تجميد قبل كده": "No freeze requests yet",
  "مثال: سفر، إصابة": "e.g. travel, injury",
  "مثال: سفر، إصابة، امتحانات": "e.g. travel, injury, exams",
  "مجمّدين دلوقتي أو قريب": "Frozen now or soon",
  "محتاجين رسالة النهارده": "Need a message today",
  "مستني الموافقة": "Awaiting approval",
  "مكافأة هات صاحبك (أيام)": "Referral reward (days)",
  "من يوم": "Starting",
  "موافقة": "Approve",
  "نسخ الرابط": "Copy link",
  "هات صاحبك": "Bring a friend",
  "واتساب": "WhatsApp",
  "يظهر في \"بطلوا ييجوا\" مع رسالة جاهزة": "Shows in \"Stopped coming\" with a ready message",
  "تسجيل الحضور رغم ذلك؟": "Check in anyway?",
  "رفض طلب التجميد؟": "Decline this freeze request?",
  "إنهاء التجميد النهارده؟ الأيام اللي ما استخدمهاش هتتشال من آخر الاشتراك.": "End the freeze today? Unused days will be removed from the end of the plan.",
  "رفض طلب التجديد؟": "Decline this renewal request?",
  "تم الرفض": "Declined",
  "انتهى التجميد": "Freeze ended",
  "تم حفظ الإعدادات": "Settings saved",
  "وصل طلبك للاستقبال": "Your request reached reception",
  "اتلغى الطلب": "Request cancelled",
  "وصل طلب التجميد للصالة": "Freeze request sent to the gym",
  "اتعملت الدعوة": "Invite created",
  "اتنسخ الرابط": "Link copied",
  "انسخ الرابط": "Copy the link",
  "اتسجل العضو واتربط بالدعوة": "Member registered and linked to the invite",
  "اتجمد الاشتراك واتمد تاريخه": "Plan frozen and end date extended",
  "إلغاء الطلب": "Cancel request",
  "مفيش طلبات جديدة": "No new requests",
  "مفيش طلبات تجميد": "No freeze requests",
  "مفيش طلبات تجديد": "No renewal requests",
  "مفيش أعضاء مجمّدين": "No frozen members",
  "لسه مفيش دعوات": "No invites yet",
  "كلمت كل الغايبين": "You contacted everyone absent",
  "كل الأعضاء بييجوا بانتظام": "Everyone is coming regularly",
  "لسه ما بعتش دعوات": "No invites sent yet",
  "التجميد متاح لما يكون عندك اشتراك ساري": "Freezing is available with an active plan",
  "تعذر فتح الدعوة": "Could not open the invite",
  "تاريخ بداية التجميد غير صحيح": "Invalid freeze start date",
  "عدد أيام التجميد غير صحيح": "Invalid number of freeze days",
  "لا يوجد اشتراك في هذا التاريخ": "No plan on that date",
  "استخدمت كل أيام التجميد في هذا الاشتراك": "You used all freeze days for this plan",
  "يوجد تجميد آخر في نفس الفترة": "Another freeze overlaps this period",
  "عندك طلب تجميد ينتظر الموافقة": "You already have a freeze request pending",
  "الطلب غير موجود": "Request not found",
  "تم الرد على هذا الطلب من قبل": "This request was already answered",
  "التجميد غير ساري": "This freeze is not active",
  "عندك طلب تجديد ينتظر الاستقبال": "You already have a renewal request pending",
  "الطلب غير موجود أو تم الرد عليه": "Request not found or already answered",
  "اكتب اسم صاحبك": "Enter your friend's name",
  "صاحبك مشترك في الصالة بالفعل": "Your friend is already a member",
  "هذا الرقم عنده دعوة من قبل": "This number already has an invite",
  "وصلت للحد الأقصى: 10 دعوات في الشهر": "Limit reached: 10 invites a month",
  "الدعوة غير معروفة في هذه الصالة": "Invite not recognised at this gym",
  "صاحب الدعوة اشترك بالفعل": "This guest already joined",
  "اليوم المجاني استُخدم من قبل": "The free day was already used",
  "حدد نوع العضو (رجال أو سيدات) في بياناته أولاً": "Set the member's section (men or women) first",
  "هذا ليس وقت قسم السيدات": "It's not women's section hours now",
  "هذا ليس وقت قسم الرجال": "It's not men's section hours now",
  "أيام التجميد بين 0 و 180": "Freeze days must be 0–180",
  "أيام الغياب بين 3 و 60": "Absence days must be 3–60",
  "أيام المكافأة بين 0 و 60": "Reward days must be 0–60",
  "بيانات الأوقات غير صحيحة": "Invalid hours",
  "المتجر": "Shop", "المبيعات والمتابعة": "Sales & follow-up", "عملاء محتملين": "Leads", "التحديات": "Challenges", "الفريق والتشغيل": "Team & operations", "قوالب التمارين": "Workout templates", "الأجهزة": "Equipment", "الإدارة": "Management", "التقارير": "Reports", "النهارده": "Today", "تهنئة": "Greet", "التنبيهات": "Notifications", "بيع سريع ومخزون": "Quick sale & stock", "منتج جديد": "New product", "مبيعات النهارده": "Today's sales", "مبيعات الشهر": "Sales this month", "الأكثر مبيعاً": "Best seller", "قرب يخلص": "Running low", "المخزون تمام": "Stock is fine", "بيع سريع": "Quick sale", "الفاتورة": "Bill", "دوس على أي منتج يتضاف هنا": "Tap any product to add it here", "المخزون": "Stock", "المنتج": "Product", "بيع الشهر": "Sold this month", "آخر المبيعات": "Recent sales", "استلام بضاعة": "Receive stock", "لسه مفيش مبيعات": "No sales yet", "ضيف منتجات للمتجر": "Add products to the shop", "الدخل والباقات": "Income & plans", "المصروفات والربح": "Expenses & profit", "التدريب الشخصي": "Personal training", "أكواد الخصم": "Discount codes", "تدريب شخصي": "Personal training", "فاتورة": "Invoice", "الدخل والمصاريف وصافي الربح": "Income, costs and net profit", "مصروف": "Expense", "المصاريف": "Costs", "صافي الربح": "Net profit", "هامش الربح": "Profit margin", "الدخل": "Income", "الشهر ده بالتفصيل": "This month in detail", "الاشتراكات": "Memberships", "تكلفة بضاعة المتجر": "Shop cost of goods", "عمولات المدربين": "Coach commissions", "مصروفات الشهر": "This month's expenses", "نظافة": "Cleaning", "تسويق": "Marketing", "كهرباء ومياه": "Utilities", "رواتب": "Salaries", "إيجار": "Rent", "صيانة": "Maintenance", "أجهزة": "Equipment", "أخرى": "Other", "مفيش مصروفات الشهر ده": "No expenses this month", "باقات التدريب الشخصي وعمولة المدرب": "PT packages and coach commission", "باقة تدريب": "PT package", "دخل التدريب الشخصي الشهر ده": "PT income this month", "عمولات المدربين الشهر ده": "Coach commissions this month", "عدد الباقات": "Packages", "ضيف أول باقة تدريب شخصي": "Add your first PT package", "أكواد خصم للعروض والمواسم": "Discount codes for offers and seasons", "كود جديد": "New code", "ضيف أول كود خصم": "Add your first discount code", "إيقاف الكود؟": "Disable this code?", "حذف الباقة؟": "Delete this package?", "حذف المصروف؟": "Delete this expense?", "حذف المنتج؟": "Delete this product?", "حذف المنتج": "Delete product", "تعديل المنتج": "Edit product", "العملاء المحتملين": "Leads", "عميل جديد": "New lead", "جديد": "New", "اتكلمنا معاه": "Contacted", "جه يجرب": "Trial visit", "اشترك": "Joined", "ما اشتركش": "Lost", "سجّله عضو": "Register as member", "ملاحظة وموعد": "Note & follow-up", "واتساب": "WhatsApp", "اتغيرت الحالة": "Status updated", "زيارة": "Walk-in", "إنستجرام": "Instagram", "سناب شات": "Snapchat", "تيك توك": "TikTok", "جوجل": "Google", "صاحب عضو": "Member referral", "صاحبة عضوة": "Member referral", "جه منين؟": "Source", "موعد المتابعة الجاية": "Next follow-up", "متابعة العميل": "Lead follow-up", "التحديات ولوحة الأبطال": "Challenges & leaderboard", "تحدي جديد": "New challenge", "أبطال الشهر": "Champions of the month", "إزاي تجمع نقاط": "How to earn points", "كل زيارة للصالة": "Every gym visit", "كل تمرين تخلصه من برنامجك": "Every workout you finish", "كل حصة جماعية تحضرها": "Every class you attend", "مفيش تحديات دلوقتي": "No challenges right now", "خلص": "Ended", "حذف التحدي؟": "Delete this challenge?", "اسم التحدي": "Challenge name", "بيتحسب بإيه": "Counted by", "أيام الحضور": "Visit days", "التمارين اللي خلصها": "Workouts finished", "الهدف (عدد)": "Goal (count)", "الجايزة": "Reward", "مثال: 20 يوم حضور في الشهر": "e.g. 20 visits this month", "مثال: أسبوع مجاني": "e.g. One free week", "إجمالي الدخل": "Total income", "نسبة التجديد": "Renewal rate", "أزحم وقت": "Busiest time", "أعضاء جدد": "New members", "الدخل حسب النوع": "Income by type", "طرق الدفع": "Payment methods", "ساعات الذروة": "Peak hours", "الباقات الأكثر مبيعاً": "Top-selling plans", "العدد": "Count", "أداء المدربين": "Coach performance", "متدربين": "Trainees", "زيارات متدربينه": "Trainee visits", "حصص خاصة": "PT sessions", "التقييم": "Rating", "الزيارات والأعضاء الجدد": "Visits per month", "تصدير Excel": "Export to Excel", "المدفوعات": "Payments", "مبيعات المتجر": "Shop sales", "المصروفات": "Expenses", "مفيش مدفوعات": "No payments", "مفيش اشتراكات في الفترة دي": "No plans sold in this period", "مكتبة قوالب التمارين": "Workout template library", "اكتب البرنامج مرة، ووزعه على متدربين كتير بضغطة": "Write a plan once, assign it to many trainees in one tap", "قالب جديد": "New template", "وزّعه على متدربين": "Assign to trainees", "لسه مفيش قوالب": "No templates yet", "حذف القالب؟": "Delete this template?", "اسم القالب": "Template name", "مثال: يوم أرجل للمبتدئين": "e.g. Beginner leg day", "اليوم في البرنامج": "Day in the plan", "المتدربين": "Trainees", "اختار الكل": "Select all", "توزيع": "Assign", "الأجهزة والصيانة": "Equipment & maintenance", "جهاز جديد": "New machine", "عطلان": "Broken", "شغال": "Working", "في الصيانة": "In maintenance", "آخر صيانة": "Last service", "الصيانة الجاية": "Next service", "اتصلح": "Fixed", "بلّغ عن عطل": "Report a fault", "سجّل صيانة": "Log service", "بلاغ عطل": "Fault report", "صيانة دورية": "Routine service", "تصليح": "Repair", "ضيف أجهزة الصالة": "Add your gym machines", "اسم الجهاز": "Machine name", "المكان": "Area", "صيانة كل كام يوم": "Service every (days)", "الكارديو، الأوزان": "Cardio, weights", "التفاصيل": "Details", "التكلفة (بتتسجل في المصروفات)": "Cost (added to expenses)", "إيه المشكلة؟": "What's wrong?", "القواعد والأوقات": "Rules & hours", "بيانات الصالة": "Gym details", "العقد": "Contract", "الموظفين": "Staff", "سجل العمليات": "Activity log", "الرقم الضريبي (15 رقم)": "VAT number (15 digits)", "نص عقد الاشتراك": "Membership contract text", "أسئلة الإقرار الصحي": "Health form questions", "حفظ العقد": "Save contract", "هل عندك مشاكل في القلب أو الضغط؟": "Any heart or blood pressure problems?", "هل عندك سكر؟": "Do you have diabetes?", "هل عندك إصابة أو عملية في آخر 12 شهر؟": "Any injury or surgery in the last 12 months?", "هل عندك ربو أو مشاكل في التنفس؟": "Asthma or breathing problems?", "هل بتاخد أدوية بشكل منتظم؟": "Do you take regular medication?", "موظف استقبال": "Receptionist", "استقبال": "Reception", "موظف استقبال جديد": "New receptionist", "إيقاف حساب الموظف؟": "Disable this staff account?", "تعديل الإعدادات": "Settings changed", "تجميد اشتراك": "Freeze", "بيع من المتجر": "Shop sale", "اشتراك أو تجديد": "Plan or renewal", "بيع تدريب شخصي": "PT sold", "حصة تدريب شخصي": "PT session", "تعديل عضو": "Member edited", "تعديل المتجر": "Shop edited", "تحصيل أو تجديد": "Payment or renewal", "باقات وعروض": "Plans & offers", "الفريق": "Team", "عميل محتمل": "Lead", "برامج التمرين": "Workout plans", "دخول وخروج": "Sign in / out", "عملية": "Action", "لسه مفيش عمليات": "No activity yet", "رجوع": "Back", "طباعة / PDF": "Print / PDF", "متابعة اللي سألوا ولسه ما اشتركوش": "Follow up people who asked but haven't joined", "لوحة الأبطال والجوايز": "Leaderboard and rewards", "ساعات الذروة، التجديد، تصدير Excel": "Peak hours, renewals, Excel export", "برامج جاهزة توزعها بضغطة": "Ready plans you assign in one tap", "الأعطال ومواعيد الصيانة": "Faults and service dates", "الأوقات، العقد، الموظفين، الرقم الضريبي": "Hours, contract, staff, VAT number", "بيانات الصالة والرقم الضريبي": "Gym details and VAT number", "أعياد ميلاد النهارده": "Birthdays today", "أجهزة محتاجة صيانة": "Machines need service", "متابعة عملاء محتملين النهارده": "Lead follow-ups today", "منتج قرب يخلص": "Product running low", "جهاز عطلان": "Machine broken", "طلب تجميد جديد": "New freeze request", "طلب تجديد جديد": "New renewal request", "مفيش تنبيهات": "No notifications", "متدرب جديد في التدريب الشخصي": "New PT client", "اشتركت في التدريب الشخصي": "You joined personal training", "تمرين جديد في برنامجك": "New workout in your plan", "متدرب عنده ملاحظة صحية": "Trainee has a health note", "اتفتح لك مكان في الحصة": "A class spot opened for you", "تم تفعيل اشتراكك": "Your plan is active", "اشتراكك قرب يخلص": "Your plan ends soon", "كل سنة وأنت طيب 🎉": "Happy birthday 🎉", "الصالة كلها بتتمنالك سنة مليانة إنجازات": "The whole gym wishes you a year of wins", "اتوافق على التجميد": "Freeze approved", "اترفض طلب التجميد": "Freeze declined", "صاحبك اشترك وكسبت هدية": "Your friend joined, you earned a gift", "اسم المنتج": "Product name", "القسم": "Category", "سعر البيع": "Price", "التكلفة": "Cost", "الكمية": "Quantity", "نبهني لما يوصل لـ": "Alert me at", "مكملات، مشروبات، إكسسوارات": "Supplements, drinks, accessories", "الكمية اللي وصلت": "Quantity received", "العضو (اختياري)": "Member (optional)", "الإجمالي": "Total", "تأكيد البيع": "Confirm sale", "مسح": "Clear", "مصروف جديد": "New expense", "باقة تدريب شخصي": "PT package", "عدد الحصص": "Sessions", "عمولة المدرب %": "Coach commission %", "مثال: 12 حصة": "e.g. 12 sessions", "كود خصم جديد": "New discount code", "الكود (حروف إنجليزي وأرقام)": "Code (letters and digits)", "نوع الخصم": "Discount type", "نسبة %": "Percent %", "مبلغ ثابت": "Fixed amount", "القيمة": "Value", "أقصى عدد مرات (0 = مفتوح)": "Max uses (0 = unlimited)", "ينتهي يوم (اختياري)": "Expires on (optional)", "تاريخ الميلاد": "Birthday", "حصة باقية": "sessions left", "سجّل حصة النهارده": "Log today's session", "الباقة خلصت": "Package used up", "مفيش تدريب شخصي": "No personal training", "العضل": "Muscle", "الماء": "Water", "الوسط": "Waist", "دهون حشوية": "Visceral fat", "صورة جديدة": "New photo", "صوّر نفسك كل شهر وشوف الفرق": "Take a photo every month and see the change", "حذف الصورة؟": "Delete this photo?", "اتضافت الصورة": "Photo added", "تأكيد": "Confirm", "تسجيل حصة": "Log session", "اتمرنتوا على إيه؟": "What did you train?", "كود خصم (اختياري)": "Discount code (optional)", "تاريخ الميلاد (اختياري، عشان نهنيه)": "Birthday (optional, so we can greet them)", "ضيف باقات التدريب الشخصي من المالية": "Add PT packages in Finance first", "القوالب": "Templates", "حصص خاصة الشهر ده": "PT sessions this month", "عمولتك الشهر ده": "Your commission this month", "تقييم المتدربين": "Trainee rating", "عقد الاشتراك": "Membership contract", "شروط الاشتراك": "Membership terms", "الإقرار الصحي": "Health form", "لا": "No", "نعم": "Yes", "أي ملاحظة صحية للمدرب": "Any health note for your coach", "توقيعك": "Your signature", "أوافق وأوقّع": "I agree and sign", "ارسم توقيعك الأول": "Please draw your signature first", "شكراً، اتسجل توقيعك": "Thanks, your signature is saved", "محتاج توقيع": "Needs signing", "موقّع": "Signed", "ملاحظة صحية": "Health note", "1. الاشتراك شخصي ولا يجوز التنازل عنه لشخص آخر.": "1. Membership is personal and cannot be transferred to anyone else.", "2. المبالغ المدفوعة لا تُسترد بعد بداية الاشتراك، ويمكن تجميد الاشتراك حسب سياسة الصالة.": "2. Payments are not refundable once the plan starts; plans can be frozen under the gym policy.", "3. يلتزم العضو بتعليمات المدربين واستخدام الأجهزة بالطريقة الصحيحة.": "3. Members follow the coaches' instructions and use equipment correctly.", "4. الصالة غير مسؤولة عن الأغراض الشخصية التي تُترك خارج الخزائن.": "4. The gym is not responsible for personal items left outside the lockers.", "5. يقر العضو بأن المعلومات الصحية التي قدمها صحيحة، وأنه سيبلغ المدرب بأي تغيير في حالته الصحية.": "5. Members confirm their health information is correct and will tell their coach about any change.", "إرسال": "Send", "اكتب رأيك (اختياري)": "Write a comment (optional)", "شكراً على تقييمك": "Thanks for your rating", "اختار من 1 لـ 5 نجوم": "Pick 1 to 5 stars", "وقّع عقد الاشتراك": "Sign your membership contract", "خطوة واحدة من موبايلك": "One step from your phone", "اتسجلت حصة تدريب شخصي": "PT session logged", "كود خصم (لو معاك)": "Discount code (if you have one)", "تطبيق": "Apply", "اطلب التجديد": "Request renewal", "وصل طلبك للاستقبال": "Your request reached reception", "الحاضرين": "Roster", "قائمة الانتظار": "Waitlist", "اتشالت من قائمة الانتظار": "Removed from the waitlist", "مفيش حجوزات": "No bookings", "قياسات InBody (اختياري)": "InBody measurements (optional)", "كتلة العضل (كجم)": "Muscle mass (kg)", "نسبة الماء %": "Water %", "محيط الوسط (سم)": "Waist (cm)", "الدهون الحشوية": "Visceral fat", "نسبة الدهون %": "Body fat %", "فواتيري": "My invoices", "اشتراك": "Membership", "تم البيع": "Sold", "تم الحذف": "Deleted", "التدريب الشخصي (المتدرب)": "Personal training", "تحدي جديد: ": "New challenge: ", "قريباً": "Soon", "الأوائل": "Leaders", "دي كانت آخر حصة في الباقة": "That was the last session in the package",
  "مكتبة التمارين": "Exercise library", "الأسبوع ده": "This week",
};

/* بيانات الصالة التجريبية فقط، حتى تظهر النسخة الإنجليزية من العرض كاملة */
const EN_DEMO = {
  'سفر عمل': 'Business trip', 'إصابة في الركبة': 'Knee injury', 'نادي القمة': 'Peak Fitness Club', 'الرياض': 'Riyadh', 'صدر وترايسبس': 'Chest & Triceps', 'ظهر وبايسبس': 'Back & Biceps', 'أرجل وأكتاف': 'Legs & Shoulders',
  'بنش برس': 'Bench press', 'تجميع دمبل': 'Dumbbell fly', 'ضغط ترايسبس بالحبل': 'Rope pushdown', 'سحب أمامي': 'Lat pulldown', 'تجديف بار': 'Barbell row', 'بايسبس دمبل': 'Dumbbell curl',
  'سكوات': 'Squat', 'دفع أرجل': 'Leg press', 'ضغط أكتاف': 'Shoulder press', 'لياقة جماعية': 'Group fitness', 'تحمّل وكارديو': 'Endurance & cardio', 'كمال أجسام': 'Bodybuilding', 'لياقة وتخسيس': 'Fitness & weight loss',
  'زيادة كتلة عضلية': 'Build muscle', 'تنشيف': 'Cutting', 'تخسيس 8 كيلو': 'Lose 8 kg', 'لياقة عامة': 'General fitness', 'قوة': 'Strength', 'تخسيس': 'Weight loss', 'شد الجسم': 'Toning', 'زيادة عضل': 'Muscle gain',
  'الفطور': 'Breakfast', 'الغداء': 'Lunch', 'العشاء': 'Dinner', 'قبل التمرين': 'Pre-workout', 'ماء': 'Water', '3 بيضات + شوفان': '3 eggs + oats', 'صدر دجاج + رز + سلطة': 'Chicken breast + rice + salad',
  'موزة + قهوة': 'Banana + coffee', 'تونة + خبز بر': 'Tuna + wholewheat bread', '3 لتر يومياً': '3 litres a day',
  "مياه 600 مل": "Water 600 ml", "إكسسوارات": "Accessories", "سناكس": "Snacks", "مشروبات": "Drinks", "مكملات": "Supplements", "شيكر": "Shaker", "قفازات تمرين": "Training gloves", "منشفة الصالة": "Gym towel", "بار بروتين": "Protein bar", "مشروب طاقة": "Energy drink", "كرياتين 300 جم": "Creatine 300 g", "واي بروتين 2 كجم": "Whey protein 2 kg", "8 حصص": "8 sessions", "12 حصة": "12 sessions", "24 حصة": "24 sessions", "اتصل يسأل عن المواعيد": "Called asking about hours", "سأل عن باقة 3 شهور": "Asked about the 3-month plan", "هيجي يجرب يوم الأحد": "Coming for a trial on Sunday", "محتاج تدريب شخصي": "Wants personal training", "جربت حصة اليوغا وعجبتها": "Tried the yoga class and liked it", "السعر عالي عليها": "Found the price too high", "تحدي 20 يوم حضور": "20-visit challenge", "شيكر + أسبوع مجاني": "Shaker + one free week", "خلّص 10 تمارين من برنامجك": "Finish 10 workouts from your plan", "بار بروتين لكل واحد يكمل": "A protein bar for everyone who finishes", "كارديو حرق 30 دقيقة": "30-minute cardio burn", "مشي سريع مائل": "Incline brisk walk", "دراجة فترات": "Bike intervals", "حبل مقاومة": "Battle ropes", "يوم أرجل قوي": "Strong leg day", "رفعة رومانية": "Romanian deadlift", "طعنات دمبل": "Dumbbell lunges", "سمانة واقف": "Standing calf raise", "ضغط علوي للمبتدئين": "Beginner upper push", "ضغط دمبل مائل": "Incline dumbbell press", "تفتيح كيبل": "Cable fly", "جهاز مشي 2": "Treadmill 2", "جهاز مشي 1": "Treadmill 1", "الكارديو": "Cardio", "كيبل كروس": "Cable crossover", "الأوزان": "Weights", "جهاز سحب أمامي": "Lat pulldown machine", "جهاز ضغط الأرجل": "Leg press machine", "دراجة ثابتة": "Stationary bike", "تكييف الصالة الرئيسية": "Main hall air conditioning", "عام": "General", "السير بيقف فجأة": "Belt stops suddenly", "ممتاز بس يا ريت متابعة أكتر للأكل": "Great, but I wish there was more diet follow-up", "كابتن سلطان محترم جداً وبيتابع معايا كل تمرين": "Coach Sultan is very respectful and follows every workout with me", "كارديو وبطن": "Cardio & core", "3 شهور": "3 months",
};
const EN_NAMES = {
  'خالد': 'Khalid', 'محمد': 'Mohammed', 'عبدالرحمن': 'Abdulrahman', 'سلمان': 'Salman', 'العتيبي': 'Al-Otaibi', 'سلطان': 'Sultan', 'الحربي': 'Al-Harbi', 'ريم': 'Reem', 'القحطاني': 'Al-Qahtani', 'فهد': 'Fahad', 'الدوسري': 'Al-Dosari', 'عبدالله': 'Abdullah', 'الشهري': 'Al-Shehri',
  'نورة': 'Noura', 'السبيعي': 'Al-Subaie', 'سارة': 'Sara', 'المطيري': 'Al-Mutairi', 'ماجد': 'Majed', 'الغامدي': 'Al-Ghamdi', 'يوسف': 'Yousef', 'الزهراني': 'Al-Zahrani', 'هند': 'Hind', 'العنزي': 'Al-Anazi', 'تركي': 'Turki', 'البقمي': 'Al-Baqami',
  'سعد': 'Saad', 'بندر': 'Bandar', 'نايف': 'Naif', 'ريان': 'Rayan', 'أنس': 'Anas', 'زياد': 'Ziyad', 'مشعل': 'Mishal', 'وليد': 'Waleed', 'هاني': 'Hani', 'سامي': 'Sami', 'لمى': 'Lama', 'جود': 'Joud', 'دانة': 'Dana', 'رهف': 'Rahaf',
  'غادة': 'Ghada', 'طلال': 'Talal', 'راكان': 'Rakan', 'عمر': 'Omar', 'حمد': 'Hamad', 'ثامر': 'Thamer', 'ليان': 'Layan', 'شهد': 'Shahad', 'بسام': 'Bassam', 'مازن': 'Mazen', 'فيصل': 'Faisal', 'نواف': 'Nawaf', 'عادل': 'Adel', 'يزيد': 'Yazeed',
  'القرني': 'Al-Qarni', 'العمري': 'Al-Amri', 'الشمري': 'Al-Shammari', 'الجهني': 'Al-Juhani', 'البلوي': 'Al-Balawi', 'العسيري': 'Al-Asiri', 'السلمي': 'Al-Sulami', 'الرشيدي': 'Al-Rashidi', 'الحازمي': 'Al-Hazmi', 'الثبيتي': 'Al-Thubaiti',
  "منصور": "Mansour", "بدر": "Badr", "المالكي": "Al-Maliki", "سعود": "Saud", "أسماء": "Asma", "القرشي": "Al-Qurashi", "رنا": "Rana", "منى": "Mona",
};
const DEMO_ON = () => typeof state !== 'undefined' && state.gym?.name === 'نادي القمة';

function translate(s) {
  if (!s) return s;
  if (EN[s] !== undefined) return EN[s];
  const colon = s.endsWith(':') ? s.slice(0, -1) : null;
  if (colon && EN[colon] !== undefined) return EN[colon] + ':';
  if (DEMO_ON() && EN_DEMO[s] !== undefined) return EN_DEMO[s];
  // نصوص مركبة: نترجم كل جزء لوحده
  const PRE = [['متجر: ', 'Shop: '], ['تدريب شخصي: ', 'PT: '], ['تحدي جديد: ', 'New challenge: '], ['− ', '− '], ['· ', '· '], ['باقي ', '']];
  for (const [ar, en] of PRE) if (s.startsWith(ar) && s.length > ar.length) { const rest = s.slice(ar.length), t = translate(rest); if (ar === 'باقي ' && /^\d+$/.test(rest)) return rest + ' left'; if (t !== rest) return en + t; }
  if (s.endsWith(' ·')) { const t = translate(s.slice(0, -2)); if (t !== s.slice(0, -2)) return t + ' ·'; }
  for (const sep of [' · ', ' × ', ', ', '، ', ' + ']) if (s.includes(sep)) { const parts = s.split(sep), out = parts.map((x) => translate(x)); if (out.some((x, i) => x !== parts[i])) return out.join(sep === '، ' ? ', ' : sep); }
  let m = /^(\d+) (حصة|حصص)$/.exec(s); if (m) return `${m[1]} session${m[1] === '1' ? '' : 's'}`;
  m = /^(\d+) (د|ث)$/.exec(s); if (m) return m[1] + (m[2] === 'د' ? ' min' : ' sec');
  m = /^(.+) \((.+)\)$/.exec(s); if (m) { const t = translate(m[1]); if (t !== m[1]) return `${t} (${m[2]})`; }
  if (!DEMO_ON()) return s;
  // وزن مثل "60 كجم"
  const kg = /^([\d.]+) كجم$/.exec(s);
  if (kg) return kg[1] + ' kg';
  // أسماء الصالة التجريبية، مع بقاء أي نص إنجليزي حولها كما هو
  let hit = s.includes('نادي القمة');
  const out = s.replace('نادي القمة', EN_DEMO['نادي القمة']).replace(/[\u0600-\u06FF]+/g, (w) => { if (EN_NAMES[w]) { hit = true; return EN_NAMES[w]; } return w; });
  return hit ? out : s;
}
