# عقود المشروع القديم (Legacy Contracts)

مستخرجة من `D:\Glary-printers\www` (للقراءة فقط). كل معلومة هنا مرفقة بمصدرها في الكود.
ما لم يوجد في الكود مذكور صراحة في قسم [أسئلة مفتوحة](#10-أسئلة-مفتوحة-تحتاج-إجابتك) ولن يُخمَّن.

---

## 1. تسجيل الدخول

المصدر: `app/Http/Controllers/LoginController.php`، `config/app.php:30`، `.env`، `resources/views/login.blade.php`.

### رابط الـ API
| المصدر | القيمة |
|---|---|
| `.env` → `API_URL` (الفعّال حالياً) | `https://testing.glary.sa/api` |
| `.env` (معلّق) | `http://new-admin.test/api` |
| `config/app.php` (الافتراضي لو غاب المتغير) | `https://a.glary.sa/api` |

### الطلب 1 — الدخول
```
POST {API_URL}/login
Content-Type: application/x-www-form-urlencoded | json   (Laravel Http::post → JSON)
Body: { "email": "...", "password": "..." }
```
لا ترويسات إضافية، ولا حقول غير `email` و`password`.

### الرد المتوقع عند النجاح (الحقول التي يقرأها الكود فقط)
```json
{
  "access_token": "<JWT>",
  "user": {
    "id": 35594,
    "site_id": 2,
    "store_id": 263,
    "name": "...",
    "email": "..."
  },
  "message": "..."          // اختياري، تعرضه الواجهة إن وُجد
}
```
- النجاح يُحدَّد بوجود `access_token` فقط.
- **شكل رد الفشل غير موثّق في الكود**: الـ controller يعيد رد السيرفر كما هو، والواجهة تقرأ `res.data.message` فقط. (سؤال مفتوح رقم 3)

### الطلب 2 — بيانات الفرع (بعد نجاح الدخول)
```
GET {API_URL}/stores/{user.store_id}?token={access_token}
```
الرد: `{ "store": { ... } }`. يُحذف منه قبل الحفظ:
`pos_settings, accounts, pos_slides, updated_at, deleted_at, logo, pos_logo, cities`.
الحقول المستخدمة من `store` في القوالب: `ar_name, name, ar_address, en_address, tax_number, commercial_num`.

### القيم المحفوظة (كانت كوكيز — في الجديد تُحفظ في store)
| القديم (cookie) | القيمة |
|---|---|
| `jwt_token` | `access_token` |
| `site_id` | `user.site_id` |
| `store_id` | `user.store_id` |
| `employee_id` | `user.id` |
| `info` | `{ name: user.name, email: user.email }` |
| `store` | كائن الفرع بعد التنقية |

مدة الكوكيز: `999900` دقيقة (~694 يوماً). لا يوجد refresh للتوكن ولا تحقق من انتهائه.

### الخروج
مسح كل القيم أعلاه محلياً فقط — لا يوجد طلب logout للسيرفر.

### عيوب القديم (لا تُنقل)
- `login.blade.php`: `await axios.post` بلا `try/catch` → الزر يبقى "Signing in…" عند أي خطأ.
- يعرض "Login successful!" ويحوّل للرئيسية حتى لو لم يرجع `access_token`.

---

## 2. جلب الفئات (Categories)

المصدر: `PrintersController::syncCatToLocal`.
```
GET {API_URL}/categories-selection?type=product
Authorization: Bearer {access_token}
```
الرد: `{ "categories": [ { "id": 5993, "name": "قسم 1", ... } ] }`
- يُحذف كل محتوى الجدول المحلي `categories` ثم يُدرج `id` و`name` فقط.
- المزامنة يدوية (رابط `cats_sync`)، ليست تلقائية.

---

## 3. إعدادات Reverb

المصدر: `resources/js/websockets-config.js`، `.env`، والحزمة المبنية `public/js/app.js`.

```js
new Echo({
  broadcaster: "reverb",
  key:     MIX_REVERB_APP_KEY,
  wsHost:  MIX_REVERB_HOST,
  wsPort:  MIX_REVERB_PORT ?? 80,
  wssPort: MIX_REVERB_PORT ?? 443,
  forceTLS: (MIX_REVERB_SCHEME ?? "https") === "https",
  enabledTransports: ["ws", "wss"],
})
```

| الإعداد | القيمة |
|---|---|
| host | `sokiets.glary.sa` |
| port | `443` |
| scheme | `https` (→ `wss`, `forceTLS: true`) |
| key (المستخدم فعلياً في الواجهة) | `09bb5338f9cc114dd69a` |

> ⚠️ **تعارض في `.env`**: `REVERB_APP_KEY=8ce8e98c204b6b767624` بينما `MIX_REVERB_APP_KEY=09bb5338f9cc114dd69a`، وهذه الأخيرة مطابقة لقيمة `REVERB_APP_SECRET`. الحزمة المبنية `public/js/app.js` تستخدم `09bb…` فعلاً. (سؤال مفتوح رقم 1)

### نوع القنوات: **Public**
`MainApp.vue` يستخدم `window.Echo.channel(...)` (ليس `private` ولا `join`).
لا يوجد `authEndpoint` ولا ترويسة `Authorization` في إعداد Echo، و`routes/channels.php` لا يعرّف هذه القنوات. **لا حاجة لأي auth للاشتراك.**

الإعداد الأقدم (Pusher على `websockets.glary.sa:6001` بمفتاح `GLARY_APP_KEY_123`) أُزيل ولا يُستخدم.

---

## 4. القنوات والأحداث

المصدر: `resources/js/MainApp.vue` → `mounted()`.

```js
let channelName = "local-invoice-" + siteId + "-" + storeId
let eventName   = ".load-invoice-" + storeId
if (forCurrentUserOnly) {            // خيار "المستخدم الحالي فقط"
    channelName += "-" + employeeId
    eventName   += "-" + employeeId  // ← اللاحقة تُضاف للحدث أيضاً
}
let multipleEvent = ".multiple-invoices-" + siteId
```

| | الوضع العادي | "المستخدم الحالي فقط" |
|---|---|---|
| القناة | `local-invoice-{site}-{store}` | `local-invoice-{site}-{store}-{employee}` |
| حدث فاتورة واحدة | `.load-invoice-{store}` | `.load-invoice-{store}-{employee}` |
| حدث عدة فواتير | `.multiple-invoices-{site}` | `.multiple-invoices-{site}` (بلا لاحقة) |

- النقطة في أول اسم الحدث = اسم مخصّص بلا namespace (سلوك Echo).
- مثال بقيم العينة: القناة `local-invoice-2-263`، الحدثان `.load-invoice-263` و`.multiple-invoices-2`.
- `forCurrentUserOnly` ثابت في `layout.blade.php` وقيمته الحالية `false`.

### معالجة الأحداث في القديم
- `.load-invoice-*` → يُحفظ الحدث **فقط إذا** `event.cats && event.inv`، ثم بعد ثانية تبدأ الطباعة.
- `.multiple-invoices-*` → الحدث نفسه **مصفوفة** عناصرها `{ cats, inv }`؛ تُحفظ كلها في transaction واحدة ثم تُطبع بالتتابع.

---

## 5. شكل البيانات الواردة (Payload)

عينة حقيقية كاملة (من `storage/logs/laravel.log` بتاريخ 2024-07-29) محفوظة في
[`samples/load-invoice-event.sample.json`](samples/load-invoice-event.sample.json).

### الهيكل العام
```jsonc
// .load-invoice-{store}
{ "cats": [ CatTicket, ... ], "inv": Invoice }

// .multiple-invoices-{site}
[ { "cats": [...], "inv": {...} }, ... ]
```

### `cats[]` — تذكرة لكل فئة (هذه هي التي تُطبع فعلياً)
```json
{
  "category": "قسم 1",
  "ar_category": "قسم 1",
  "en_category": null,
  "cat_id": 5993,
  "customer_name": "arabic customer name",
  "order_type": null,
  "invoice_no": 916,
  "invoice_date": "2024-07-29 13:15:14",
  "products": [
    {
      "ar_name": "محدد زجاج فضي",
      "name": "محدد زجاج فضي",
      "en_name": null,
      "count": 1,
      "product_options": null,
      "printed": null
    }
  ]
}
```
حقول يقرأها القالب وغير ظاهرة في العينة (من الكود فقط، لا عينة حقيقية لها):
- `products[].id` (مفتاح `v-for`)، `products[].price` (يُعرض فقط لو `showPrice`).
- `products[].product_options[]`: `{ ar_text, en_text, option_name }`.
- `order_type`: `"pickUpOrder"` | `"deliveryOrder"` | أي قيمة أخرى/`null` = محلي.

### `inv` — الفاتورة الكاملة
الحقول الرئيسية (القائمة الكاملة في ملف العينة):
```json
{
  "id": 916, "invoice_no": 916, "uuid": "c1f5dbe6-a048-445b-9890-2d5e42c31664",
  "type": "order", "type_print": "order", "component": "quotation", "coming_from": "POS",
  "site_id": 2, "store_id": 263, "employee_id": 35594, "customer_id": 10943,
  "sub_total": 12.173913043478262, "total": "14.00", "full_total": 14,
  "tax": 1.8260869565217392, "tax_rate": 15, "discount": 0,
  "invoice_date": "2024-07-29 13:15:13",
  "employee_note": null, "table": null,
  "products": [ { "id": 68738, "product_id": 68738, "count": 1, "price": 4,
                  "barcode": "7647167362065", "ar_name": "...", "en_name": null,
                  "cat_id": 5993, "product_options": null,
                  "categories": [ { "id": 5993, "father_id": 0, "ar_name": "قسم 1" } ] } ],
  "customer": { "id": 10943, "name": "...", "phone": "966512345678", "ar_address": "...", "tax_number": 399911999900003 }
}
```
ملاحظات:
- `total` يأتي **نصاً** (`"14.00"`) و`full_total` رقماً.
- التواريخ بصيغة `YYYY-MM-DD HH:mm:ss` بلا منطقة زمنية.
- `inv.type` غائب أحياناً → القديم يفترض `"invoice"` (`$invoice['type'] ?? 'invoice'`).

### ما يُعرض في جدول الرئيسية القديم
`invoice.id`، `customer.name`، `invoice.total`، `invoice.invoice_date` (بصيغة `MM/D hh:mm A`)، وحالة `printed`.

---

## 6. التخزين المحلي (الجداول)

المصدر: `database/migrations/*`، `app/Models/*`.

### `printers`
| العمود | النوع | ملاحظة |
|---|---|---|
| `id` | bigint PK | |
| `name` | string | مطلوب |
| `ip` | string nullable | مطلوب في التحقق: `ipv4` و**فريد** |
| `type` | string nullable | غير مستخدم |
| `category_name` | string nullable | متروك (legacy) |
| `print_inv` | boolean default 0 | "اطبع نسخة الفاتورة الكاملة على هذه الطابعة" |
| `status` | tinyint default 1 | غير مستخدم فعلياً |
| `category_id` | bigint | يُخزَّن فيه نص `"16309,16310,…"` — متروك، الربط الحقيقي عبر الـ pivot |

### `categories`
`id` (نفس معرّف السيرفر)، `name`. تُستبدل بالكامل عند كل مزامنة.

### `printer_categories` (الربط الفعلي many-to-many)
`printer_id` → `printers.id` (cascade)، `category_id` → `categories.id` (cascade).

### `save_requests`
| العمود | القيمة |
|---|---|
| `status` | boolean default 0 — غير مستخدم |
| `printed` | boolean default 0 |
| `type` | `inv.type ?? 'invoice'` |
| `order_id` | `inv.id` |
| `cats` | JSON = `event.cats` |
| `invoice` | JSON = `event.inv` |
| `invoice_products` | JSON = `inv.products` |
| `customer` | JSON = `inv.customer` |

### منطق ربط الطابعات بالفئات
المصدر: `PrintImageController::printCats`.
```php
Printer::with('categories')
  ->when($cat_id != 'all', fn($q) =>
      $q->whereHas('categories', fn($q) => $q->where('categories.id', $cat_id)))
  ->get();
```
- لكل عنصر في `cats[]`: تُطبع تذكرته على **كل** طابعة مرتبطة بـ `cats[i].cat_id` في `printer_categories`.
- `cat_id = 'all'` (وضع `onCat`) = كل الطابعات بلا فلترة.
- لا طابعة مطابقة → رد `printer-not-found` بصمت (لا خطأ).
- خيار "استخدم لكل الفئات" (`use_for_all`) = ربط الطابعة بكل الفئات الموجودة **لحظة الحفظ** (ليس علماً دائماً؛ الفئات الجديدة لا تُضاف).
- عيب قديم: `store()` (الإضافة) لا يكتب في `printer_categories` — الربط يُحفظ عند `update()` فقط.

### منطق "مطبوعة / غير مطبوعة"
- الفاتورة تُعلَّم `printed = 1` **قبل** محاولة الاتصال بالطابعة (`changeInvoiceStatus` يُستدعى أولاً)، ولا تُرجَع عند الفشل → فاتورة قد تُعلَّم مطبوعة وهي لم تُطبع.
- لا يوجد فحص تكرار: نفس الحدث مرتين = صفّان وطباعتان.
- الطابور: `waitingForPrint` = غير المطبوعة مرتبة تصاعدياً بـ `id`، تُطبع واحدة ثم ينتظر 3 ثوانٍ للتالية.
- الواجهة تحمّل آخر 10 فقط (`?limit=10`) → الأقدم من ذلك لا يُطبع أبداً.
- "حذف الكل" يحذف المطبوعة فقط (`where printed = 1`).
- لا إعادة محاولة تلقائية؛ الفشل = `alert(message)`.

---

## 7. القالب المطبوع

### الإعدادات الفعّالة حالياً (`layout.blade.php`)
```js
onCat = false                    // true = تذكرة واحدة تجمع كل الفئات لكل الطابعات
activeInvoiceScreenShot = false  // true = طباعة الفاتورة الكاملة أيضاً
showOrderType = true
showPrice = false
forCurrentUserOnly = false
currency = 'SAR'
styleSettings = { customerSize:'25px', orderTypeSize:'30px', categorySize:'30px',
                  orderSize:'70px', productSize:'20px' }
```

> **مهم:** بهذه الإعدادات، ما يُطبع فعلياً هو **تذكرة الفئة (تذكرة المطبخ) فقط**. قالب الفاتورة الكاملة `SimpleInvoicePrint.vue` (QR، باركود، مجاميع) **لا يُرسم أصلاً**. والتفقيط (`tafgeetjs` في `PrinterModules.js` → getter `arabicAmount`) معرّف لكنه **غير مستخدم في أي قالب**. (سؤال مفتوح رقم 4)

### 7.أ تذكرة الفئة — المطبوعة فعلياً
المصدر: `MainApp.vue` (`.print-this#cat-{index}`) + `ProductNameAndOptions.vue` + `invoice/OrderType.vue`.

- عرض العنصر: **400px**، `text-align: right`، `padding: 10px 0`، لون أسود.
- الخط: `"Tajawal"` (عربي) / `"Inter"` (إنجليزي) من Google Fonts، ثم `"Effra-Bold"` (`public/fonts/new-font/RB-Bold.woff2`).
- الترتيب من أعلى لأسفل:
  1. `#{invoice_no}` — وسط، LTR، حجم `70px`.
  2. صف: اسم الفئة `{lang}_category ?? ar_category` (عريض، `30px`) ← يقابله التاريخ `MM/D hh:mm A` (moment).
  3. صف: `customer_name` (`25px`، إن وُجد) ← يقابله نوع الطلب: أيقونة 100×100 (`bag.png` للسفري/التوصيل، `dinein.png` للمحلي) + النص: `سفري` / `توصيل` / `محلي`.
  4. جدول بحدود `2px solid #000`:
     - الأعمدة: `Product` (80%) | `السعر` (فقط لو `showPrice`) | `الكمية`.
     - خلية المنتج: `ar_name` ثم سطر `en_name` إن وُجد (`20px`)، ثم صندوق الخيارات: لكل خيار له نص → `option_name:` (عريض، فقط لو طوله > 3) + `ar_text || en_text` مع `white-space: pre-line`.
     - السعر والكمية: عريض `30px`.
- لا باركود ولا QR ولا مجاميع في هذه التذكرة.

### 7.ب الفاتورة الكاملة — موجودة في الكود لكنها معطّلة
المصدر: `invoice/SimpleInvoicePrint.vue`، `invoice/Store/PrinterModules.js`، `invoice/Style/design-0.scss`.
- العرض الأقصى: `377.95px` (= 10cm)، خطوط `Effra` / `Effra-Bold` / `efframedium`.
- تُطبع فقط على الطابعات التي `print_inv = 1`، ويسبقها شعار `public/glary-logo.png`.
- الترتيب: نوع المستند (فاتورة ضريبية مبسطة / ضريبية / عرض سعر / إشعار دائن / مدين) → اسم الفرع → رقم الفاتورة → العنوان → VAT و C.R → بيانات العميل والدفع والطاولة والتاريخ (`Y-MM-DD HH:mm`) → جدول المنتجات (المنتج، الكمية، السعر، [المجموع]) → إجمالي الكمية والمجاميع (فرعي، خصم، توصيل، ضريبة) → الإجمالي `full_total` + `SAR` → البائع والملاحظة → QR → باركود → شكر.
- **QR**: ZATCA TLV (اسم البائع `store.name`، `store.tax_number`، الوقت بإزاحة +180 دقيقة، `total + wanted_amount`، `tax`)، عرض `150px`.
- **الباركود**: `JsBarcode("#simple-invoice-code", invoice.invoice_no, { lineColor: '#000000' })` (الافتراضي CODE128)، عرض 71%، ارتفاع أقصى 60px.
- تنسيق الأرقام (`priceFix`): منزلتان عشريتان، وتُحذف `.00` للعملات SAR/QAR/AED/BHD.
- عيب: مع `activeInvoiceScreenShot=false` يُرسل `inv: false` لـ `/api/print-inv`؛ لو وُجدت طابعة `print_inv=1` يفشل الطلب بـ 500.

---

## 8. منطق الطباعة

المصدر: `MainApp.vue` (`takeScreenShotFromDiv`, `sendDivToPrinter`)، `PrintImageController.php`، `vendor/mike42/escpos-php`.

### من جهة الواجهة
1. `html2canvas(element)` → `canvas.toDataURL("image/jpeg")` (data URL base64).
2. تذكرة الفئة: `POST /api/print-image { image, cat_id, invoice_id }` — لكل عنصر في `cats` بعد 500ms.
3. الفاتورة الكاملة: `POST /api/print-inv { inv, eventId }`.

### من جهة PHP — تذكرة الفئة (`printCats`)
لكل طابعة مطابقة، بالتتابع داخل `try` واحد (فشل طابعة يوقف الباقي):
| الخطوة | التفصيل | البايتات |
|---|---|---|
| الاتصال | `NetworkPrintConnector(ip, 9100)` — TCP خام، بلا مهلة مخصّصة | |
| تهيئة | مُنشئ `Printer` يرسل initialize | `ESC @` → `1B 40` |
| صافرة | `beep(3, 5)` (دالة مضافة يدوياً داخل vendor) | `ESC B 3 5` → `1B 42 03 05` |
| الصورة | Intervention: `resize(575, '100%')` ثم `encode('jpg', 75)` وتُحفظ `public/print-test-{cat_id}.jpg` | العرض **575px** |
| الإرسال | `EscposImage::load` ثم `bitImage($img)` | `GS v 0 m xL xH yL yH` → `1D 76 30 00 …` (raster، `m=0`) دفعة واحدة |
| القص | `cut()` الافتراضي: `CUT_FULL=65`، `lines=3` | `GS V 65 3` → `1D 56 41 03` |
| الإغلاق | `close()` | |

- تحويل 1-bit: عتبة `EscposImage` الافتراضية (بلا dithering).
- لا إعدادات أخرى للطابعة: لا codepage، لا density، لا line spacing. لا فتح للدرج.

### الفاتورة الكاملة (`printInv`)
نفس الاتصال، ثم: `ESC a 1` (توسيط) → شعار → صورة الفاتورة (`resize(575)`, PNG) → `cut()`. بلا صافرة.

### الطباعة التجريبية (`tryConnection`)
9 أسطر نصية `"{name} Glary Test \n"` → `feed()` → `cut()`. (نص خام، لا عربي.)

### غير موجود في القديم (جديد كلياً في مشروع Tauri)
عرض الورق 58mm، فحص الحالة `DLE EOT`، البحث في الشبكة، الطابعة البديلة، الطوابير المستقلة، إعادة المحاولة.

---

## 9. ملخص ما يُنقل وما يُصلَح

| الجانب | يُنقل كما هو | يُصلَح في الجديد |
|---|---|---|
| الدخول | الرابط، الحقول، قراءة `access_token`/`user` | catch، رسائل خطأ، store بدل الكوكيز |
| Reverb | host/port/key، قنوات public، أسماء القنوات والأحداث | عرض الحالة، إعادة الاتصال |
| التخزين | حقول `save_requests`، جداول الطابعات والفئات | حالات 4، محاولات، منع التكرار، لا حد 10 |
| الربط | `cats[i].cat_id` ↔ `printer_categories` | الحفظ عند الإضافة أيضاً |
| القالب | تذكرة الفئة 7.أ بنفس الترتيب والأحجام | — |
| الطباعة | `ESC @`، `GS v 0`، `GS V 65 3`، منفذ 9100 | 576/384px، تقسيم لأجزاء، `printed` بعد النجاح فقط، طابور لكل طابعة |

---

## 10. أسئلة مفتوحة (تحتاج إجابتك)

1. **مفتاح Reverb**: الواجهة القديمة تتصل بـ `09bb5338f9cc114dd69a` (وهي نفسها قيمة `REVERB_APP_SECRET`)، بينما `REVERB_APP_KEY=8ce8e98c204b6b767624`. أيهما الصحيح للتطبيق الجديد؟
2. **رابط الـ API للإنتاج**: `https://testing.glary.sa/api` (الحالي في `.env`) أم `https://a.glary.sa/api` (الافتراضي في config)؟ وهل تريده قابلاً للتغيير من الإعدادات؟
3. **شكل رد فشل الدخول**: ما الـ HTTP status والحقل الذي يحمل الرسالة عند كلمة مرور خاطئة (`message`؟ `error`؟ `errors{}`؟) — غير موجود في الكود القديم.
4. **الفاتورة الكاملة والتفقيط والباركود**: معطّلة في القديم (`activeInvoiceScreenShot=false`) والتفقيط غير مستخدم في أي قالب. هل أبني تذكرة الفئة فقط (المطابق للسلوك الفعلي)، أم تريد أيضاً الفاتورة الكاملة (مع QR/باركود) لطابعات `print_inv`، وهل تريد إضافة التفقيط فيها؟
5. **معرّف منع التكرار**: القديم لا يمنع التكرار. المتاح في الـ payload: `inv.id`، `inv.uuid`، `inv.type`. هل أعتمد `inv.uuid`، أم `(inv.type, inv.id)`؟ (هل يمكن أن يتشابه `id` بين `order` و`invoice`؟ وهل `uuid` موجود دائماً؟)
6. **خيارات القالب** (`showPrice`, `showOrderType`, `onCat`, `forCurrentUserOnly`, أحجام الخطوط): كانت ثوابت في الكود. هل أجعلها كلها في صفحة الإعدادات؟
7. **الصافرة `ESC B 3 5`** قبل كل تذكرة: أبقيها (كخيار لكل طابعة)؟
8. **صلاحية التوكن**: لا يوجد refresh في القديم. ماذا يرجع الـ API عند انتهاء التوكن (401؟) حتى أعيد المستخدم لشاشة الدخول عند فشل جلب الفئات؟
