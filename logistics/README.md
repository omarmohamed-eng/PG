# دربك: سيستم لوجستيات (اسم مؤقت)

برنامج واحد يتابع الشحنة من المصدر حتى التسليم والتحصيل، بنسختين: مصر والسعودية. كل شركة لها بياناتها المنفصلة.


## Roles and types of work

The start screen asks two questions: what is your business (parcel delivery, trucking, warehousing, customs, or all) and who are you. A company keeps its own answer in `companies.kinds` and can change it in settings. In the demo the choice is kept in the browser only.

| Role | `role` / `job` | Main screens |
| --- | --- | --- |
| Owner | `admin` | tasks for now, daily report, profit, every screen |
| Dispatcher | `ops` / `dispatch` | who is busy or free, pickups, move a courier's work |
| Warehouse manager | `warehouse` / `whmanager` | truck slots, incoming goods, counts, shortages, damage, team |
| Warehouse worker | `warehouse` | one pick round sorted by shelf, tasks, receiving |
| Courier | `courier` | count shipments first, partial delivery, ready messages, earnings |
| Driver | `driver` | truck check before departure, waiting time, advance, papers |
| Accountant | `ops` / `accounts` | who owes what, costs, team pay, monthly profit |
| Customer service | `ops` / `support` | find a shipment and reply, today's calls |
| Fleet manager | `ops` / `fleet` | repairs, cost per km, licences |
| Customs broker | `ops` / `customs` | container steps, missing documents, late fines |
| Merchant | `client` | pickups, decision on failed deliveries, store performance |

Permissions are enforced in `work.js` (`jobAllowed`), not only in the menus. An `ops` user without a job keeps all office permissions. Customs steps are for internal tracking: nothing is sent to Nafeza or Fasah.

## الاستخدام السهل

- **السائق والمندوب من غير تحميل ولا كلمة سر:** من الرحلة أو صفحة الفريق اضغط "ابعت الرابط"، فيوصله رابط `/d/<token>` على واتساب. يفتحه ويضغط "ابدأ" فيشتغل الـ GPS وتظهر رحلته. الرابط للسائق والمندوب فقط، صالح 60 يوم، وبيتوقف من "إيقاف الروابط" أو بإيقاف الحساب. القاعدة فيها بصمة الرابط فقط.
- **حدود المتصفح:** المكان بيوصل طول ما الصفحة مفتوحة والشاشة شغالة. تطبيق الأندرويد اختياري لمن يحتاج الإرسال والشاشة مقفولة.
- **الصق رسالة العميل:** `lib/message.js` يستخرج الاسم والجوال والمدينة والحي والمبلغ بقواعد ثابتة (من غير خدمة خارجية)، والموظف يراجع قبل الحفظ. الصوت يعتمد على خدمة المتصفح (كروم وسفاري).
- **رابط الطلبات** `/o/<key>`: العميل يكتب طلباته بنفسه، والشركة تقبلها من الرئيسية.
- **اعمل ده دلوقتي:** `/api/todo` يرتب المطلوب، وكل مهمة بزر. **الرحلة السريعة** تختار الشحنات والشاحنة والسائق.
- **عندي مشكلة** و**صورة التسليم** في شاشة السائق والمندوب.
- الشركة الجديدة تبدأ بأسعار مبدئية وعميل عام، ولازم تراجع الأسعار.

## التشغيل
يحتاج Node 22.13 أو أحدث.

```
npm ci
DEMO=1 npm start      # http://localhost:3000 ببيانات تجريبية ودخول بزر لكل دور
npm start             # نسخة فارغة: افتح حساب شركة من شاشة الدخول
npm test
```

| متغير | معناه |
|---|---|
| `PORT` | المنفذ، الافتراضي 3000 |
| `LOGISTICS_DB` | مكان قاعدة البيانات، الافتراضي `data/logistics.db` |
| `DEMO=1` | يضيف شركتين تجريبيتين لو القاعدة فارغة ويفتح الدخول بزر. لا تستخدمه مع بيانات حقيقية |
| `TRUST_PROXY=1` | عند التشغيل خلف Caddy أو Nginx |
| `MAP_TILES`, `MAP_ATTR` | رابط صور الخريطة ونص الحقوق. الافتراضي OpenStreetMap، وهو مناسب للتجربة وليس مضموناً للبيع: استخدم مزوداً مدفوعاً |
| `NODE_ENV=production` | يجعل الكوكي عبر HTTPS فقط |

## الأدوار
مدير، موظف عمليات، موظف مستودع، سائق، مندوب، تاجر. والمستلم يفتح رابط تتبع بدون حساب.

## الفرق بين النسختين (`lib/countries.js`)
| | مصر | السعودية |
|---|---|---|
| العملة والضريبة | جنيه، 14% | ريال، 15% |
| الدفع | كاش، إنستاباي، محفظة، بطاقة | كاش، مدى، Apple Pay، STC Pay |
| يمنع خروج الشحنة | حاوية بدون رقم ACID | طرد بدون عنوان وطني، ورحلة بدون رقم وثيقة نقل |
| الفاتورة | عادية | رمز QR للمرحلة الأولى من هيئة الزكاة عند إدخال الرقم الضريبي |
| بدون ضريبة (لكل شحنة) | بضاعة ترانزيت تحت إشراف الجمارك | نقل دولي كامل |
| الرقم الضريبي | أرقام فقط | 15 رقم يبدأ وينتهي بـ 3 |
| الإجازة المبدئية | الجمعة | الجمعة والسبت |
| ورقة الرحلة | بوليصة النقل (اختياري) | وثيقة النقل (لازم) |

- الجوال: أي رقم مصري أو سعودي يدخل في النسختين، بكود الدولة أو من غيره.
- بطاقة تشغيل الشاحنة وترخيص شركة النقل: تنبيه قبل الانتهاء، والبطاقة المنتهية توقف الرحلة الجديدة.
- رقم الفاتورة الرسمي (منظومة الضرائب أو منصة فاتورة) يُكتب يدوي، ولا يوجد ربط مباشر.
- الإجازة المبدئية تتغير من الإعدادات. والقواعد الضريبية محتاجة مراجعة محاسب قبل البيع.

## تتبع GPS
المكان يصل من هذه المصادر، وجهاز الشاحنة له الأولوية على موبايل السائق:
1. برنامج السائق أو المندوب وهو مفتوح. النقاط تُحفظ لو النت قطع وتُرسل بعدها.
2. تطبيق الأندرويد (`mobile/`): نفس البرنامج، ومعاه خدمة تبعت المكان والشاشة مقفولة. السائق يدخل ويوافق مرة واحدة، والخدمة تقف لوحدها بعد نص ساعة من غير رحلة أو توصيلات، أو عند الخروج. البناء والتجربة على محاكي في `.github/workflows/logistics-android.yml`، والناتج في release باسم `logistics-android`. ضع الملف في `public/download/darbak.apk` ليظهر زر التحميل.
3. (اختياري) تطبيق Traccar Client: ضع رابط الشاحنة `/api/gps/<مفتاح الشاحنة>` في Server URL.
4. جهاز تتبع في الشاحنة: سجّل رقمه (IMEI) ووجّه سيرفر الأجهزة إلى `/api/gps/<مفتاح الشركة>`.

الصيغ المقبولة: OsmAnd (`lat, lon, speed` بالعقدة, `timestamp, bearing, batt`)، و JSON من Traccar Client 9، و JSON من Traccar forward. السرعة في JSON الخاص بـ Traccar Client مفترضة بالمتر في الثانية. المواقع تُحذف بعد 60 يوماً. المستلم يرى المندوب فقط لما يكون قبله 3 عملاء أو أقل.

في وضع التجربة الشاحنات تتحرك بمحاكاة على طرق تقريبية، والشركتان التجريبيتان ترجعان لحالتهما الأولى كل يوم.

## البلتات
كل بلتة لها كود `PLT-` وملصق QR: بلتات شحنة نقل (1 من 18)، بلتات تجمع طرود، وبلتات مخزون. الرحلة لا تتحرك بنقص إلا بموافقة المدير أو العمليات. ملصقات الرفوف تبدأ بـ `BIN:`. الكاميرا تقرأ QR على كل المتصفحات (jsQR)، والباركود العادي حيث يدعمه المتصفح.

## غير موجود حتى الآن
- ربط مباشر مع نافذة أو بوابة نقل أو الفاتورة الإلكترونية في البلدين. الأرقام تُكتب يدوياً.
- إرسال واتساب أو SMS تلقائي. الأزرار تفتح واتساب برسالة جاهزة.
- دفع إلكتروني داخل البرنامج، وربط سلة وزد وشوبيفاي.
- نسخ احتياطي تلقائي، والعمل بدون إنترنت.
- ربط مباشر مع منصة وصل السعودية للتتبع. يحتاج مزود أجهزة مرخص.
- تطبيق آيفون: يحتاج حساب Apple Developer. لحد ما يتعمل، الآيفون يبعت المكان والصفحة مفتوحة فقط.
- مفتاح توقيع ثابت للأندرويد: النسخة الحالية للتجربة، والنشر على Google Play يحتاج مفتاح وحساب.

المبالغ مخزنة بأصغر وحدة (قرش أو هللة). الصور من Unsplash، والأيقونات من Lucide، والخرائط بمكتبة Leaflet (BSD-2) وصور © OpenStreetMap، وقراءة QR بمكتبة jsQR (Apache-2.0).
