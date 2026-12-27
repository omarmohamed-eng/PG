# تطبيق الجوال (App Store و Google Play)

هذا المجلد غلاف [Capacitor](https://capacitorjs.com) يفتح البرنامج داخل تطبيق حقيقي للجوال.
التطبيق يتصل بالسيرفر المرفوع عليه البرنامج، فأي تحديث على السيرفر يظهر في التطبيق بدون رفع نسخة جديدة للمتجر.

## ملف أندرويد الجاهز (APK)
كل ما يتغير مجلد `gym/mobile` على الفرع، GitHub Actions (`.github/workflows/gym-android.yml`) يبني ملف APK
ويرفعه في الإصدار `gym-android` في المستودع. انسخ الملف على السيرفر في `public/download/gym.apk`
وهيظهر زرار "حمّل تطبيق أندرويد" في صفحة الدخول وفي "حسابي".

جوه التطبيق: شاشة بداية وأيقونة، زرار الرجوع في أندرويد، اهتزاز خفيف، لون شريط الحالة حسب الشكل،
وتذكيرات على الموبايل للمتدرب (نهاية الاشتراك، الحصة المحجوزة قبلها بساعة، تمرين اليوم الساعة 5).
الكود في `public/native.js` وبيشتغل بس جوه التطبيق.

معرّف التطبيق الحالي `co.digitell.gym` واسمه "صالتي"؛ غيّرهم قبل أول رفع للمتجر لو حابب.

## قبل البناء
1. ارفع البرنامج (`gym/`) على سيرفر برابط HTTPS.
2. في `capacitor.config.json` غيّر:
   - `server.url` إلى رابط السيرفر.
   - `appId` إلى معرّف خاص بك (مثل `com.yourcompany.gym`). لا يمكن تغييره بعد النشر.
   - `appName` إلى اسم التطبيق.

## Android (Google Play)
يلزم Android Studio وحساب Google Play Console (25 دولار مرة واحدة).
```
npm install
npm run add:android
npm run sync
npm run android      # يفتح Android Studio، ثم Build > Generate Signed Bundle (AAB)
```

## iOS (App Store)
يلزم جهاز Mac عليه Xcode وحساب Apple Developer (99 دولار في السنة).
```
npm install
npm run add:ios
npm run sync
npm run ios          # يفتح Xcode، ثم Product > Archive
```

## الأيقونة
`store-icon-1024.png` هي أيقونة المتجر. لتوليد كل المقاسات: `npx @capacitor/assets generate`.

## ملاحظة عن مراجعة Apple
Apple ترفض أحياناً التطبيقات التي هي مجرد موقع داخل تطبيق (بند 4.2). لتقوية فرص القبول يُفضّل إضافة
خصائص خاصة بالجوال قبل الرفع، مثل الإشعارات (تذكير بانتهاء الاشتراك وموعد الحصة) وتسجيل الحضور بمسح QR.
كذلك تطلب Apple و Google رابط سياسة خصوصية وطريقة لحذف الحساب من داخل التطبيق.
