# دليل شامل — SOKANY Storefront

مرجع محلي لاستخدام Cursor. يوثّق ميزات المتجر والداشبورد، مسارات الوصول، الملفات الأساسية، وسجل التعديلات.

**الدليل التفصيلي الكامل (للديسكتوب والمساعدين):**
- **HTML (موصى به):** [`docs/SOKANY_HANDBOOK_AR.html`](../docs/SOKANY_HANDBOOK_AR.html) — الديسكتوب: `C:\Users\mm\Desktop\SOKANY_STOREFRONT_دليل.html`
- **Markdown:** [`docs/SOKANY_HANDBOOK_AR.md`](../docs/SOKANY_HANDBOOK_AR.md)

**آخر تحديث:** ديسمبر 2026

**إصدار مقفول: `v1.0.0`** — أي تعديل بعد كده بحساب (تصنيف مجال + build + smoke للمجال المتأثر). راجع `.cursor/rules/post-v1-change-control.mdc`.

---

## روابط الإنتاج

| الخدمة | الرابط |
|--------|--------|
| المتجر (Vercel) | https://sokany-storefront.vercel.app |
| ووردبريس / WooCommerce | https://sokany-eg.com |
| قراءة سعر المنتج لبوت واتساب | `POST/GET /api/bot/product-lookup` |
| GitHub | `mohamad1973/SokanyElmaghraby` — فرع `master` |
| Vercel project | `tooliano-store/sokany-storefront` |

---

## البنية العامة

```
المتصفح
  → Next.js (src/app/) صفحات + API Routes (src/app/api/)
  → src/lib/ منطق الأعمال
       → WooCommerce REST (ووردبريس)
       → بلجن SOKANY WhatsApp OTP (ووردبريس)
       → Prisma / MySQL (شحن، توصيل، إعدادات، wishlist)
```

| الطبقة | المجلد |
|--------|--------|
| صفحات المتجر | `src/app/` |
| مكوّنات UI | `src/components/` |
| API | `src/app/api/` |
| منطق الأعمال | `src/lib/` |
| بلجنات ووردبريس | `wordpress-plugin/` |
| قاعدة البيانات | `prisma/` |
| قواعد Cursor | `.cursor/rules/` |
| خطط سابقة | `.cursor/plans/` |

---

## كيف أوصل للميزة من المتصفح؟

### المتجر (عميل)

| ماذا تريد | افتح |
|-----------|------|
| الصفحة الرئيسية | `/ar` (`/` يحوّل إليها) |
| المتجر / تصنيف | `/ar/shop` أو `/ar/shop?category=slug` |
| منتج | `/ar/product/[slug]` |
| مقارنة | `/ar/compare` |
| حسابي | `/ar/login` |
| تسجيل الدخول | `/ar/account/login` |
| نسيت كلمة المرور (OTP) | `/ar/account/login` → «نسيت كلمة المرور؟» |
| إنشاء حساب | `/ar/account/register` |
| لوحة الحساب | `/ar/account` (بعد الدخول) |
| تغيير كلمة المرور | `/ar/account` → قسم «تغيير كلمة المرور» |
| السلة | `/ar/cart` |
| الدفع | `/ar/checkout` (يتطلب تسجيل دخول) |
| شكر بعد الطلب | `/ar/checkout/thank-you?order=...` |

### الداشبورد (أدمن)

| ماذا تريد | افتح |
|-----------|------|
| دخول الأدمن | `/admin/login` |
| لوحة التحكم | `/admin` |
| الألوان والشعار | `/admin/theme` |
| الهيدر | `/admin/header` |
| الفوتر | `/admin/footer` |
| بانرات الرئيسية + كاروسيل التصنيفات | `/admin/banners` |
| واتساب / سوشيال / موضع الأزرار | `/admin/social-media` |
| قائمة التصنيفات في الهيدر | `/admin/navigation` |
| المنتجات | `/admin/products` |
| التصنيفات | `/admin/categories` |
| الطلبات | `/admin/orders` |
| التقارير (حد الطلب) | `/admin/reports` / `/admin/reports/reorder` |
| إعداد الشحن | `/admin/dispatch/setup` |
| لوحة التوزيع | `/admin/dispatch/board` |
| السائقين | `/admin/dispatch/drivers` |
| المناطق | `/admin/dispatch/zones` |
| تقارير | `/admin/dispatch/reports` |

### السائق

| ماذا تريد | افتح |
|-----------|------|
| دخول السائق | `/driver/login` |
| مسار اليوم | `/driver/today` |
| ترتيب المحطات | `/driver/route` |
| تأكيد تسليم + OTP | `/driver/order/[id]` |

### خدمة العملاء (تأكيد المكالمة)

| ماذا تريد | افتح |
|-----------|------|
| دخول CS | `/cs/login` |
| قائمة الانتظار | `/cs` |
| شيت سيد تميمة (متأخرة فور القفل: مؤجل / لم يسجل) | `/cs/temima` |
| رصيد تميمة | `/cs/settlement/temima-balance` |
| قيمة شحن أوردرات | `/cs/settlement/temima-shipping` |
| تقرير مرتجعات تميمة | `/cs/settlement/returns` |
| تقارير (رقابة عامة + تأكيدات منزل + تقييم/حوافز) | `/cs/reports` · `/cs/reports?tab=home-confirm` · `/cs/reports?tab=staff-performance` |
| التحويلات (مخزون + حد طلب) | `/cs/transfers` |
| الصيانة / مرتجعات اليوم | `/cs/maintenance` |
| مراكز الصيانة (مدير المراكز / أدمن) | `/cs/centers` |
| استقبال مركز الصيانة (عميل حضوري) | `/cs/centers/desk` |
| لوحة بوسطة (رقابة؛ الحفظ من صفحة الأوردر) | `/cs/bosta` |
| شركات الشحن (بوليصة سوكانى) | `/cs/carriers` |
| طباعة بوليصة سوكانى | `/cs/print/sokany-awb/[id]` |
| صفحة سكربت المكالمة | `/cs/orders/[id]` |

دخول CS: يوزرنيم + باسورد (بدون إيميل). أدمن CS/المتجر من متغيرات Vercel (`ADMIN_USERNAME` / `ADMIN_PASSWORD_MM` أو `CS_BOOTSTRAP_ADMIN_PASSWORD`) — بدون كلمات مرور في الوثائق. أدمن CS وحده يغيّر الصلاحيات من `/cs/users`.
أدوار: `agent` (مكالمات فقط) · `supervisor` (توزيع + شحن + تقارير) · `admin`.
تسجيل ذاتي من `/cs/login` ينشئ `agent` فقط (مع rate limit).
داشبورد CS بثيم Black & Gold، فلاتر مدمجة (بحث/حالة/دفع/شحن/تاريخ)، إشعارات متابعة، وتوزيع عادل/قواعد. شركة الشحن يحددها المشرف من القائمة؛ طباعة شيت بوسطة وشيت سيد تميمة للمخزن.

#### تقييم مربوط بحمل الأوردرات (`/cs/reports?tab=staff-performance`)

المنطق في `src/lib/cs/staff-performance.ts` (مش دقائق/أوزان المصفوفة). الواجهة فيها لوحة «ازاي بيتحسب التقييم والحوافز؟».

| الحمل اليومي (`CsOrderConfirmation` بعدد يوم القاهرة) | التصنيف | وزن المتوسط الشهري |
|---|---|---|
| &lt; 150 | هادئ | 0.5 |
| 150–299 | عادي | 1 |
| 300–499 | ضغط | 1.5 |
| ≥ 500 | ذروة | 2 |

- **نصيب:** وحدات جهد الموظف ÷ مجموع زملاء نفس Primary (أو القسم) × 100. الوحدات من KPI التقرير + أوردرات التأكيد المسندة؛ fallback لحالات done/partial.
- **هادئ/عادي + تقرير:** درجة = `75 + (جودة−3)×5` (النصيب للعرض فقط). بدون تقرير: هادئ 70 / عادي 55.
- **ضغط/ذروة + تقرير:** أساس من النصيب النسبي للحصة العادلة × 70؛ مع جودة: 70% أساس + 30% جودة. بدون تقرير: 25 (ويُحقن في المتوسط الشهري).
- **حوافز:** ممتاز +500 / جيد +200 / مقبول 0 / ضعيف −200 عبر `CsIncentiveLedger` (اعتماد أدمن).

### ووردبريس (خارج Next.js)

| ماذا تريد | أين |
|-----------|-----|
| إعدادات OTP (Test Mode + آخر كود) | ووردبريس → **Settings → SOKANY WhatsApp OTP** |
| تثبيت نظيف OTP + lost-password | انظر قسم «تثبيت نظيف من هوستنجر» تحت بلجنات ووردبريس |
| تنسيق Cart/Checkout في Woo فقط | Code Snippets ← `wordpress-plugin/snippets/sokany-cart-checkout-style-v1.3.php` |
| مقارنة منتجات Woo فقط | Code Snippets ← `wordpress-plugin/snippets/sokany-product-compare-v1.1.3.php` |
| ارتباط صور المكتبة (فلتر/CSV) | Code Snippets ← `wordpress-plugin/snippets/sokany-media-usage-badge-v1.2.php` (عطّل v1.1/v1.0) |
| حماية الوصف الطويل وصور الإيديتور من مسح ARP/API | Code Snippets ← `wordpress-plugin/snippets/sokany-protect-long-description-v1.0.php` |
| عملاء / أرقام موبايل | **Users** → حقول `billing_phone`, `phone`, `mobile` |
| JWT Authentication | بلجن JWT في ووردبريس |

---

## المتجر — صفحات العميل (فرونت)

| المسار | الوظيفة | الملف | الحالة |
|--------|---------|-------|--------|
| `/` | رئيسية: هيرو، تصنيفات، أفضل المبيعات | `src/app/page.tsx` | جاهز |
| `/shop` | منتجات + فلتر تصنيف | `src/app/shop/page.tsx` | جاهز |
| `/product/[slug]` | منتج + SEO + مواصفات | `src/app/product/[slug]/page.tsx` | جاهز |
| `/offers` | عروض | `src/app/offers/page.tsx` | جاهز |
| `/compare` | مقارنة (حتى 4 منتجات) | `src/app/compare/page.tsx` | جاهز |
| `/cart` | سلة | `src/app/cart/page.tsx` | جاهز |
| `/checkout` | دفع COD / فوري + Bosta | `src/app/checkout/page.tsx` + `checkout-form.tsx` | جاهز |
| `/checkout/thank-you` | شكر بعد الطلب | `src/app/checkout/thank-you/page.tsx` | جاهز |
| `/account/login` | دخول + OTP واتساب | `src/app/account/login/page.tsx` | جاهز |
| `/account/register` | تسجيل | `src/app/account/register/page.tsx` | جاهز |
| `/account` | طلبات، ولاء، كلمة مرور | `src/app/account/page.tsx` | جاهز |
| `/buyer/login` | دخول مشتري توليانو بموبايل + OTP واتساب | `src/app/[locale]/buyer/login/page.tsx` | جاهز |
| `/buyer` | حجوزات الشراء الجماعي + الوالت | `src/app/[locale]/buyer/page.tsx` | جاهز |
| `/account/orders/[id]` | تفاصيل طلب | `src/app/account/orders/[id]/page.tsx` | جاهز |
| `/about`, `/contact`, `/warranty`, `/return-policy` | محتوى | `src/app/*/page.tsx` | جاهز |

**مكوّنات مشتركة:** `src/components/site-chrome.tsx` — هيدر، فوتر، واتساب، سوشيال، بحث، تنقل سفلي.

**مكوّنات الحساب:**
- `src/components/account-auth-form.tsx` — دخول / تسجيل / OTP
- `src/components/account-change-password-form.tsx` — تغيير كلمة المرور (حالية أو OTP)
- `src/components/account-logout-button.tsx`

---

## المتجر — API العميل (باك)

| المسار | الوظيفة | الملف |
|--------|---------|-------|
| `POST /api/account/login` | دخول بكلمة مرور | `src/app/api/account/login/route.ts` |
| `POST /api/account/logout` | خروج | `src/app/api/account/logout/route.ts` |
| `POST /api/account/register` | تسجيل | `src/app/api/account/register/route.ts` |
| `GET /api/account/me` | بيانات الجلسة | `src/app/api/account/me/route.ts` |
| `POST /api/account/change-password` | تغيير كلمة المرور | `src/app/api/account/change-password/route.ts` |
| `POST /api/account/otp/request` | طلب OTP | `src/app/api/account/otp/request/route.ts` |
| `POST /api/account/otp/login` | دخول بـ OTP | `src/app/api/account/otp/login/route.ts` |
| `POST /api/account/otp/reset-password` | إعادة تعيين كلمة مرور بـ OTP | `src/app/api/account/otp/reset-password/route.ts` |
| `GET/PUT /api/account/wishlist` | المفضلة | `src/app/api/account/wishlist/route.ts` |
| `GET /api/products/search` | بحث | `src/app/api/products/search/route.ts` |
| `GET /api/products/compare` | مقارنة | `src/app/api/products/compare/route.ts` |
| `POST /api/checkout` | إنشاء طلب Woo + redirect COD/فوري | `src/app/api/checkout/route.ts` |
| `POST /api/contact` | فورم تواصل معنا → إيميل SMTP | `src/app/api/contact/route.ts` |
| `GET /api/shipping/bosta/cities` | محافظات Bosta | `src/app/api/shipping/bosta/cities/route.ts` |
| `GET /api/shipping/bosta/districts?cityId=` | مناطق Bosta | `src/app/api/shipping/bosta/districts/route.ts` |
| `GET/POST /api/fawry/callback` | تحديث طلب بعد دفع فوري | `src/app/api/fawry/callback/route.ts` |
| `POST /api/webhooks/woocommerce/order-created` | ويب هوك طلب | `src/app/api/webhooks/woocommerce/order-created/route.ts` |
| `GET/POST /api/bot/product-lookup` | قراءة سعر/رابط منتج سوكاني لبوت واتساب مظبوط | `src/app/api/bot/product-lookup/route.ts` |
| `POST /api/webhooks/bosta/[secret]` | ويب هوك Bosta | `src/app/api/webhooks/bosta/[secret]/route.ts` |

**مكتبات مرتبطة:**
- `src/lib/customer-account.ts` — جلسة العميل، دخول JWT، طلبات، ولاء
- `src/lib/whatsapp-otp.ts` — عميل OTP (يتصل بووردبريس)
- `src/lib/woocommerce.ts` — منتجات وتصنيفات
- `src/lib/product-lists.ts` — wishlist / compare
- `src/lib/compare-utils.ts` — جدول المقارنة

---

## ووردبريس — بلجنات

### SOKANY WhatsApp OTP

- **المسار في المشروع:** `wordpress-plugin/sokany-whatsapp-otp/`
- **كود الريبو (أحدث):** `1.3.6` — يشمل واجهة lost-password داخل البلجن + تنضيف متغيرات واتساب الأوردر
- **التثبيت الموصى به حالياً على السيرفر (مستقر):** `1.2.5` + بلجن صغير منفصل لـ lost-password
- **ZIP إنتاج مستقر:** `dist/sokany-whatsapp-otp-1.2.5.zip` (1.2.4 UTF-8 نظيف + ملخص أوردر `x` و`جنيه` بدل الرموز البايظة)
- **ZIP سابق:** `dist/sokany-whatsapp-otp-1.2.4.zip`
- **ZIP تجريبي أحدث:** `dist/sokany-whatsapp-otp-1.3.6.zip` (ارفعه فقط بعد حذف المجلد القديم بالكامل؛ لا تستبدل به 1.2.5 على السيرفر الحالي)
- **توثيق API:** `wordpress-plugin/sokany-whatsapp-otp/README.md`
- **REST Base:** `https://sokany-eg.com/wp-json/sokany-otp/v1` — **لازم يظهر في** `https://sokany-eg.com/wp-json/` كمفتاح `sokany-otp` وإلا OTP/واتساب الأوردر عاطلان
- **Endpoints (1.2.x):** `/request`, `/verify`, `/login`, `/reset-password`, `/register`, `/change-password`
- **Endpoints إضافية (1.3.x):** `/account-session`, `/lost-password-session`
- **Test Mode (بلجن):** الكود يظهر في Settings → SOKANY WhatsApp OTP
- **v1.3.6 / v1.2.5:** تنضيف `{{3}}`/`{{4}}` قبل MazBot (`x` و`جنيه`) + JSON UTF-8. على sokany-eg.com ارفع `1.2.5` وليس 1.3.x حتى لا يتغير OTP/lost-password.
- **v1.3.3:** واجهة lost-password بموبايل/OTP داخل البلجن + `/lost-password-session` — رفع ZIP من لوحة Plugins
- **v1.3.2:** تحسين `find_user_by_phone` (صيغ مصر + أرقام بفواصل)
- **v1.3.1:** endpoint `/lost-password-session`
- **v1.3.0:** هوك Checkout Blocks + طابور Action Scheduler + OTP في My Account + إعادة إرسال من الأدمن
- **v1.2.4:** نفس 1.2.3 + `find_user_by_phone` الأقوى فقط (إصلاح user_not_found على Woo lost-password بدون لمس هوكات الأوردر)
- **v1.2.3:** ملخص أوردر واتساب بعد اكتمال البنود — بدون إرسال مبكر بـ `woocommerce_new_order`
- **v1.2.2:** إصلاح تسجيل المتجر عبر Woo REST — تمرير `billing.phone` من JSON إلى `$_POST` وإزالة `phone_error` الكاذب

#### تثبيت نظيف من هوستنجر (إصلاح rest_no_route / مطابقة الموبايل)

1. File Manager → احذف بالكامل إن وُجد: `public_html/wp-content/plugins/sokany-whatsapp-otp` (مهم إذا ظهر مجلد متداخل بعد رفع Replace فاشل)
2. ووردبريس → إضافات → ارفع `dist/sokany-whatsapp-otp-1.2.5.zip` → فعّل
3. تحقق: افتح `https://sokany-eg.com/wp-json/sokany-otp/v1` (لازم بدون 404 namespace)
4. Settings → SOKANY WhatsApp OTP: Live + MazBot + Template OTP + Template الأوردر + تفعيل إشعار الأوردر
5. ارفع وفعّل `dist/sokany-lost-password-otp.zip` إن لم يكن مفعّلاً (واجهة نسيت كلمة المرور على Woo)
6. عطّل أي Code Snippet قديم لـ lost-password OTP
7. JWT: تأكد أن **JWT Authentication for WP REST API** Active؛ إن فشل دخول الإيميل راجع `JWT_AUTH_SECRET_KEY` أو كلمة مرور الحساب + Permalinks → Save

هذا يصلح: OTP في Next.js، تأكيد أوردر واتساب، وواجهة `/my-account/lost-password/` بموبايل (بما فيها أرقام محفوظة بمسافات/صيغ مختلفة).

### SOKANY Lost Password OTP (بلجن صغير)

- **المسار:** `wordpress-plugin/sokany-lost-password-otp/`
- **ZIP:** `dist/sokany-lost-password-otp.zip`
- **يعتمد على:** بلجن OTP 1.2.4+ مفضّل (`/request` + `/verify` + `/login`)
- **الوظيفة:** يستبدل فورم الإيميل في نسيت كلمة المرور على ووكومرس بحقل موبايل + OTP ثم جلسة عبر `admin-ajax`

### تنسيق Cart / Checkout في ووردبريس (Code Snippets فقط)

- **الملف الحالي:** `wordpress-plugin/snippets/sokany-cart-checkout-style-v1.3.php`
- **الملفات القديمة:** `...-v1.2.php` و `...-v1.1.php` و `sokany-cart-checkout-style.php` (عطّلها)
- **الوظيفة:** 80vw + عمودين + ملء جدول أوردرك + ترجمة COD/الشروط + إخفاء دعوة المراجعة + إخفاء البلد + Select2 أسود + localStorage
- **مهم:** يعمل على `sokany-eg.com` فقط — لا يلمس Next.js
- **التثبيت:** عطّل الإصدارات الأقدم → أضف v1.3 بدون `<?php` → Run: Only run on site front-end → Activate

### مقارنة المنتجات في ووردبريس (Code Snippets فقط)

- **الملف الحالي:** `wordpress-plugin/snippets/sokany-product-compare-v1.1.3.php`
- **الإصدار السابق:** عطّل أي أقدم من v1.1.3
- **الوظيفة:** أيقونة ظاهرة دائمًا فوق السوشيال (ديسكتوب) + بجوار سوشيال الفوتر (موبايل) + صفحة مقارنة + مزامنة زر الثيم
- **مهم:** ووردبريس فقط — لا يلمس Next.js ولا يحتاج Vercel
- **التثبيت:** عطّل الأقدم → الصق v1.1.3 بدون `<?php` → Activate → Permalinks Save → امسح الكاش

### SOKANY Headless Settings

- **المسار:** `wordpress-plugin/sokany-headless-settings/`
- **REST:** `/wp-json/sokany/v1/theme-settings`, `/wp-json/sokany/v1/menu`

### Meta for WooCommerce (كتالوج + Pixel)

- **الموقع المصدر:** `https://sokany-eg.com` (ووردبريس) — روابط الإعلان حالياً لصفحات Woo وليس Vercel.
- **الحالة:** البلجن Connected/Active تحت Marketing → Facebook.
- **Pixel ID على الموقع:** `1249252143469785` (موجود في HTML مع `fbq` + تلميحات `facebook-for-woocommerce`).
- **أحداث ظاهرة في صفحات المنتج:** `PageView`, `ViewContent`, `AddToCart` (اختبار `Purchase` يتم من طلب حقيقي/تجريبي في Events Manager).
- **سكربتات التدقيق في الريبو:**
  - `node scripts/audit-meta-catalog.mjs` — جودة الكتالوج (صور/أسعار/تصنيفات)
  - `node scripts/audit-air-fryer-set.mjs` — مجموعة «قلايه هوائيه»
  - `node scripts/check-meta-pixel.mjs` — التحقق من Pixel في HTML
  - `node scripts/enable-air-fryer-meta-sync.mjs` — فرض Sync على القلايات الجاهزة
- **نتائج تدقيق 2026-08-16:** 1400 منتج منشور؛ 123 بدون صورة؛ 136 بدون سعر؛ 1027 غير متوفر؛ 0 بدون تصنيف. (يوليو 2026 كان ~1392 / ~123 / ~136 — الأرقام الناقصة لم تتحسن بعد).
- **إنشاء إعلان الفئة (يدوي في Ads Manager):**
  1. Commerce Manager → Catalog → Products / Product sets → تأكد من set «قلايه هوائيه» (أو أنشئ فلتر category).
  2. Marketing → Facebook في WP → View all synced products + مزامنة يدوية إن لزم.
  3. Ads Manager → حملة **Sales** → Catalog → Product set = قلايات → قالب Carousel/Collection/Advantage+.
  4. Business Settings → Domains → وثّق `sokany-eg.com`؛ فعّل Conversions API من إعدادات البلجن إن ظهر الخيار.

### مودريتور بيزنس سوت (كارت منتج + ردود جاهزة)

- **لا تطبيق ردود جديد.** كارت الكتالوج يظهر في **Inbox → Messages** فقط، ليس في رد تعليقات البوست.
- **تعليق على بوست:** رد عام قصير ثم **Send message** ثم كارت المنتج في المحادثة الخاصة. التفاصيل والقوالب: [`docs/MODERATOR_SAVED_REPLIES_AR.md`](../docs/MODERATOR_SAVED_REPLIES_AR.md)
- **قائمة إصلاح صور/أسعار:** [`docs/MODERATOR_CATALOG_ISSUES.md`](../docs/MODERATOR_CATALOG_ISSUES.md)
- **اختبار القبول:** إرسال كارت SK معروف من Inbox يظهر على موبايل العميل بصورة وسعر ورابط — ليس سكرين شوت. كرّر على Messenger وInstagram وللصفحتين.
- **إعادة التدقيق:** `node scripts/audit-meta-catalog.mjs` ثم `node scripts/write-moderator-catalog-issues.mjs`

### بوت واتساب سوكاني على مظبوط

- **التشغيل خطوة بخطوة:** [`docs/mazbot/MAZBOT_SOKANY_SETUP_AR.md`](../docs/mazbot/MAZBOT_SOKANY_SETUP_AR.md) — رفع المعرفة، لصق التعليمات، التحويل لموظف، قياس التوكن، وتأجيل ربط السعر
- **المعرفة والتعليمات:** [`docs/mazbot/SOKANY_WHATSAPP_KNOWLEDGE_AR.txt`](../docs/mazbot/SOKANY_WHATSAPP_KNOWLEDGE_AR.txt) و [`docs/mazbot/SOKANY_WHATSAPP_AGENT_PROMPT_AR.txt`](../docs/mazbot/SOKANY_WHATSAPP_AGENT_PROMPT_AR.txt)
- **قياس التوكن:** [`docs/mazbot/TOKEN_MEASUREMENT_AR.md`](../docs/mazbot/TOKEN_MEASUREMENT_AR.md)
- **فيسبوك/إنستجرام/تيك توك وCS:** [`docs/mazbot/CHANNELS_AND_CS_GATE_AR.md`](../docs/mazbot/CHANNELS_AND_CS_GATE_AR.md)
- **قراءة السعر:** `GET/POST /api/bot/product-lookup` مع `SOKANY_BOT_LOOKUP_SECRET`. بدون CS.

### نقل المتجر إلى هوستنجر (مجلد final)

- **الهدف:** تشغيل نفس فرونت Next بدون Vercel مع الإبقاء على الشكل الحالي.
- **الشرط:** hPanel → **Add Website → Node.js web app** (باقة Business أو Cloud). رفع HTML على `public_html` فقط **لا يكفي**.
- **المجلد:** [`final/`](../final/) — دليل عربي [`final/README_AR.md`](../final/README_AR.md)
- **الإعدادات:** انسخ [`final/config.env.example`](../final/config.env.example) → `.env` واملأ `NEXTAUTH_URL` + `DATABASE_URL` + Woo + أدمن.
- **قاعدة البيانات:** استورد [`final/database/schema.sql`](../final/database/schema.sql) ثم [`final/database/group-buy-schema.sql`](../final/database/group-buy-schema.sql) في MySQL هوستنجر.
- **تجميد v001 قبل الدمج:** [`C:\Users\mm\SokanyElmaghraby\v001-archives`](../../v001-archives) — تاج `v001-sokany` / `v001-tooliano` + ZIP + mirrors + `RESTORE_AR.txt`
- **فيندور / شراء جماعي (فكرة توليانو على فرونت سوكاني):** `/vendor/register`، `/campaign/offer/[id]`، `/admin/group-buy` — Woo يبقى `sokany-eg.com`؛ الدومين المستهدف `tooliano.com`
- **تشغيل الشراء الجماعي:** جداول `Gb*` على Hostinger + `DATABASE_URL`/`CRON_SECRET` على Vercel. مسار التحقق: تسجيل فيندور → موافقة من `/admin/group-buy` → ظهور على الرئيسية → حجز (`PENDING_PAYMENT` بدون خصم كمية) → تأكيد واتساب OTP قبل إظهار الدفع → دفع عربون إنستا/فودافون أو من الوالت → تأكيد الأدمن من `/admin/group-buy` يخصم الكمية (`RESERVED_COD`) ويقفل العربون في الوالت. حساب المشتري: `/buyer`. سكربت فحص الجداول: `node scripts/ensure-group-buy-tables.cjs`
- **عربون الشراء الجماعي (env على Vercel):** `GB_INSTAPAY_URL` (افتراضي رابط mohamad.m.a) و`GB_VODAFONE_CASH_URL` (افتراضي vf.eg QR). الأزرار تفتح الرابط بدون إظهاره؛ QR فودافون في `/payments/vodafone-cash-qr.png`. الحجز يجمع عنوان الشحن؛ تأكيد الأدمن من `/admin/group-buy` (`POST .../confirm-deposit`) يخصم الكمية وينشئ `ToolianoOrder` (COD = المتبقي) في `/admin/orders`؛ `.../cancel` يلغي بدون خصم.
- **التعبئة:** `npm run pack:final` → ينتج `final/app` (`node server.js`). المجلد `final/app` مستثنى من Git لكبر حجمه؛ أعد التعبئة محليًا قبل الرفع.
- **البناء:** `next.config.ts` يستخدم `output: "standalone"`.

### حظر زيارات الصين على `sokany-eg.com` (بدون Cloudflare)

النطاق المستهدف فقط: **`sokany-eg.com`** (WordPress/Woo على Hostinger). لا نلمس `tooliano.com` ولا نثبّت Cloudflare (تغيير nameservers خطر على DNS/SSL).

**1) شوف أكثر الدول زيارة**

1. ادخل [hPanel Hostinger](https://hpanel.hostinger.com) → الموقع `sokany-eg.com`.
2. افتح **Statistics / Analytics / Websites → Analytics** (الاسم يختلف حسب الخطة).
3. راقب توزيع الدول / Countries أو Access logs.
4. بديل: من File Manager → سجلات الوصول `access.log` وابحث عن عناوين IP صينية متكررة.

**2) حظر الصين بدون Cloudflare**

1. في hPanel: **Security → Firewall / IP Manager** (أو Imunify إن وُجد).
2. لو فيه **Country block**: اختر **China (CN)** → Block / Deny.
3. لو مفيش حظر بلد: أضف IPs المتكررة من اللوجات يدويًا إلى **Deny list**.
4. بديل داخل وردبريس (بدون تغيير DNS): إضافة Country Block أو Wordfence → حظر دولة China. أقل كفاءة من حافة الشبكة لكنها آمنة على الـ DNS.

**3) اختبار بعد التفعيل**

- افتح الموقع من مصر: الرئيسية + منتج + إضافة سلة.
- لو حصل كسر: ألغِ قاعدة البلد فورًا من نفس اللوحة.

**ملاحظة:** المتصفح لا يعطي «رقم جهاز» للحظر. المعرّف العملي = **بلد أو IP**. Cloudflare يبقى خيار لاحق لو حابب حماية أقوى بعد ما تطمّن على DNS.

---

## الداشبورد — صفحات الأدمن (فرونت)

| المسار | الوظيفة | مجلد |
|--------|---------|------|
| `/admin` | لوحة رئيسية | `src/app/admin/page.tsx` |
| `/admin/theme` | ألوان، خط، شعار | `src/app/admin/theme/` |
| `/admin/header` | هيدر وبانر علوي | `src/app/admin/header/` |
| `/admin/footer` | فوتر | `src/app/admin/footer/` |
| `/admin/banners` | بانرات + عدد/سرعة كاروسيل التصنيفات | `src/app/admin/banners/` |
| `/admin/social-media` | سوشيال، واتساب، صعود، موضع الأزرار | `src/app/admin/social-media/` |
| `/admin/navigation` | ظهور التصنيفات في القائمة | `src/app/admin/navigation/` |
| `/admin/products` | منتجات + استيراد | `src/app/admin/products/` |
| `/admin/categories` | تصنيفات + استيراد | `src/app/admin/categories/` |
| `/admin/orders` | قائمة طلبات | `src/app/admin/orders/` |
| `/admin/orders/[id]` | تفاصيل + شحن | `src/app/admin/orders/[id]/` |
| `/admin/reports` | فهرس التقارير | `src/app/admin/reports/` |
| `/admin/reports/reorder` | تقرير حد الطلب + PDF | `src/app/admin/reports/reorder/` |
| `/admin/dispatch/setup` | إعداد DB + Bosta | `src/app/admin/dispatch/setup/` |
| `/admin/dispatch/board` | توزيع يومي | `src/app/admin/dispatch/board/` |
| `/admin/dispatch/drivers` | سائقين | `src/app/admin/dispatch/drivers/` |
| `/admin/dispatch/zones` | مناطق القاهرة/الجيزة | `src/app/admin/dispatch/zones/` |
| `/admin/dispatch/reports` | تقارير أداء | `src/app/admin/dispatch/reports/` |

**حفظ إعدادات المظهر:** `src/lib/theme-settings.ts` → Prisma جدول `ThemeSettings`

**قشرة الأدمن:** `src/app/admin/admin-shell.tsx`, `src/app/admin/layout.tsx`

---

## الداشبورد — API الأدمن (باك)

| المسار | الوظيفة |
|--------|---------|
| `GET/POST /api/admin/theme-settings` | إعدادات المظهر |
| `POST /api/admin/upload` | رفع وسائط |
| `GET /api/admin/orders` | طلبات |
| `GET /api/admin/orders/[id]` | طلب واحد |
| `GET/PATCH /api/admin/reports/reorder` | تقرير حد الطلب + حفظ الحد |
| `POST /api/admin/import/products` | استيراد منتجات |
| `POST /api/admin/import/categories` | استيراد تصنيفات |
| `PATCH /api/admin/category-menu-selection/[categoryId]` | إظهار/إخفاء/ترتيب/أب/أيقونة/اسم عرض لتصنيف في القائمة |
| `POST /api/admin/category-menu-selection/bulk` | إضافة عدة تصنيفات للقائمة دفعة واحدة |
| `PUT /api/admin/category-menu-selection/structure` | حفظ هيكل السحب (أب + ترتيب) دفعة واحدة |
| `GET/POST /api/admin/dispatch` | لوحة التوزيع |
| `GET/POST/PATCH/DELETE /api/admin/dispatch/zones` | مناطق |
| `GET/POST/PATCH /api/admin/dispatch/drivers` | سائقين |
| `GET /api/admin/dispatch/reports` | تقارير |
| `GET/POST /api/admin/setup/shipping` | bootstrap شحن |
| `POST /api/admin/shipping/bosta/create` | شحنة Bosta |
| `GET /api/admin/shipping/bosta/track/[trackingNumber]` | تتبع Bosta |

**الحماية:** `src/lib/auth.ts` (NextAuth) + `src/lib/session-guards.ts`

---

## تطبيق السائق

| المسار | الوظيفة |
|--------|---------|
| `/driver/login` | دخول |
| `/driver/today` | ملخص اليوم |
| `/driver/route` | محطات + خرائط |
| `/driver/order/[id]` | تفاصيل + OTP تسليم |

## تطبيق خدمة العملاء

| المسار | الوظيفة |
|--------|---------|
| `/cs/login` | دخول وكيل CS |
| `/cs` | قائمة تأكيد + مزامنة Woo |
| `/cs/transfers` | مخزون الموقع + حد الطلب + تنبيهات |
| `/cs/orders/[id]` | سكربت المكالمة (بنود إلزامية) |
| `/cs/assign` | توزيع CS + شيفت تأكيدات المنزل |

| API | الوظيفة |
|-----|---------|
| `POST /api/cs/sync` | استيراد طلبات جديدة من Woo |
| `POST /api/cs/confirmations/[id]/start` | بدء المكالمة وتعيين الوكيل |
| `PUT /api/cs/confirmations/[id]` | مسودة / تأكيد كامل / تعذر تواصل |

| API | الوظيفة |
|-----|---------|
| `GET /api/driver/today` | مسار اليوم |
| `GET/POST /api/driver/assignments/[id]` | تفاصيل / تحديث حالة |

**مكتبات:** `src/lib/dispatch/*`, `src/lib/security.ts` (OTP)

### دراسة: بوليصة سوكانى داخلية (بدون بوسطة) — تميمة / عيد / مؤمن

**السؤال:** هل يمكن طباعة بوليصة بشكل بوسطة لكن ببيانات سوكانى ورقم تتبّع مستقل، مسجّلة عندنا فقط، لمناديب سيد تميمة وعيد ومؤمن؟

**الجواب:** نعم، ممكن تقنيًا. ده مش بديل فوري لبوليصة بوسطة الحالية؛ ده مسار موازي.

| البند | الوضع الحالي | بوليصة سوكانى الداخلية |
|--------|---------------|-------------------------|
| الطباعة | PDF من API بوسطة (`mass-awb`) | قالب HTML حراري 10×15 سم (مثل شكل بوسطة) |
| رقم التتبع | من بوسطة | تسلسل عندنا مثل `SK-TM-…` / `SK-EID-…` / `SK-MN-…` |
| الحالات | Webhook بوسطة | تحديث من تطبيق المندوب / CS فقط |
| التخزين | `trackingNumber` + `bostaStatus` | نفس جدول التأكيد + حقل `carrier=sokany_desk` أو جدول `DeskShipment` |
| التكلفة / الاعتماد | رسوم بوسطة + تغطية شبكة | بدون بوسطة؛ الاعتماد على المندوب فقط |

**ما نحتاجه لو اتفقنا ننفّذها:**

1. مولّد رقم تتبع فريد + QR يشير لصفحة تتبع عندنا `/track/[code]` أو داخل CS.
2. قالب طباعة (اسم الراسل سوكانى، هاتف، عنوان العميل، وصف الشحنة، COD، استرجاع/استبدال).
3. مسار إنشاء عند حفظ استرجاع/استبدال للمناديب الثلاثة **بدل أو جنب** استدعاء بوسطة (فيتشير فلاج).
4. حالات بسيطة: `created` → `with_courier` → `delivered` / `failed` / `returned`.
5. عدم خلط أرقام بوسطة مع أرقام سوكانى في البحث والتصفية.

**المرحلة 1 (منفَّذة):** منصة `CsCarrier` + `CsSokanyWaybill`، قالب طباعة 10×15 سم `/cs/print/sokany-awb/[id]`، تراك `SK-{CODE}-{order}` (استرجاع `-R1` / استبدال `-X1`)، فاتورة خانة منفصلة، شاشة `/cs/carriers`. تميمة/عيد/مؤمن/بوسطة `waybillProvider=bosta` حتى الاعتماد. شركة جديدة تُضاف من الأدمن وتطبع سوكانى بعد حفظ الأوردر.

**التوصية الحالية:** تجربة الطباعة الحرارية على شركة تجريبية قبل تحويل تميمة/عيد/مؤمن.

---

## أي ملف أعدّل لو أردت تغيير…؟

| التغيير | الملف الأساسي |
|---------|---------------|
| شكل الرئيسية (أقسام، هيرو) | `src/lib/theme-settings.ts` + `src/app/page.tsx` |
| هيدر / قائمة / بحث | `src/components/site-chrome.tsx`, `src/lib/menu.ts` |
| أزرار واتساب / سوشيال / صعود | `src/lib/widget-placement.ts`, `src/lib/widget-button-style.ts` |
| إعدادات من الداشبورد | `src/app/admin/*/settings-form.tsx` |
| منتجات من ووكومرس | `src/lib/woocommerce.ts` |
| دخول عميل / JWT | `src/lib/customer-account.ts` |
| OTP واتساب | `src/lib/whatsapp-otp.ts` + بلجن ووردبريس |
| واجهة دخول / OTP | `src/components/account-auth-form.tsx` |
| تغيير كلمة مرور حسابي | `src/components/account-change-password-form.tsx` |
| مقارنة منتجات | `src/lib/compare-utils.ts`, `src/app/compare/page.tsx` |
| wishlist | `src/lib/product-lists.ts` |
| طلبات أدمن | `src/lib/orders.ts` |
| توزيع / سائقين | `src/lib/dispatch/` |
| Bosta | `src/lib/shipping/bosta-client.ts` |
| إنشاء طلب من المتجر | `src/lib/woocommerce-orders.ts`, `src/app/api/checkout/route.ts` |
| فوري | `src/lib/fawry.ts`, `src/app/api/fawry/callback/route.ts` |
| proxy (حماية admin/driver/cs + بادئة `/ar`) | `src/proxy.ts` |

---

## متغيرات البيئة المهمة

| المتغير | الاستخدام |
|---------|-----------|
| `WOOCOMMERCE_STORE_URL` | عنوان ووردبريس (افتراضي: sokany-eg.com) |
| `WOOCOMMERCE_CONSUMER_KEY` | مفتاح REST API |
| `WOOCOMMERCE_CONSUMER_SECRET` | سر REST API |
| `WOOCOMMERCE_WEBHOOK_SECRET` | ويب هوك الطلبات |
| `NEXTAUTH_SECRET` | جلسات أدمن/سائق + توقيع جلسة العميل |
| `NEXTAUTH_URL` | URL التطبيق (Vercel) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_MM` | دخول الأدمن (اضبطها في Vercel؛ لا تكتب القيم في الوثائق) |
| `CS_BOOTSTRAP_ADMIN_PASSWORD` | باسورد أول إنشاء لوكيل CS الأدمن إن لم يوجد (مرة واحدة فقط؛ لا يعيد الكتابة) |
| `CRON_SECRET` | مطلوب في الإنتاج لطلبات الكرون (`Authorization: Bearer …`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | إرسال فورم تواصل معنا (مثلاً Hostinger) |
| `CONTACT_FROM_EMAIL` | عنوان المرسل في الفورم |
| `CONTACT_TO_EMAIL` | صندوق الاستقبال (افتراضي: `info@sokanyelmaghraby.com`) |
| `DATABASE_URL` | Prisma (شحن، توصيل، theme، wishlist) |
| `BOSTA_API_KEY`, `BOSTA_BASE_URL`, `BOSTA_WEBHOOK_SECRET` | شحن Bosta |
| `GOOGLE_MAPS_API_KEY` | تحسين مسار السائق |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | إشعارات واتساب (متجر) |
| `WHATSAPP_ADMIN_RECIPIENT`, `WHATSAPP_ORDER_TEMPLATE_NAME` | قوالب طلبات |
| `FAWRY_MERCHANT_CODE`, `FAWRY_SECURITY_KEY`, `FAWRY_BASE_URL` | فوري Express Checkout |
| `WOO_FAWRY_PAYMENT_METHOD` | slug طريقة دفع فوري في Woo (افتراضي: `fawry`) |
| `GB_INSTAPAY_PHONE` / `GB_INSTAPAY_URL` | رقم/رابط إنستا باي لعربون الشراء الجماعي (بديل: `NEXT_PUBLIC_GB_*`) |
| `GB_VODAFONE_CASH_PHONE` / `GB_VODAFONE_CASH_URL` | رقم/رابط فودافون كاش لعربون الشراء الجماعي |

**ملاحظة:** لا ترفع `.env` إلى GitHub. إعدادات Vercel: Project → Settings → Environment Variables.

### انقطاع `/cs` ERROR 510461111 — السبب وتجنّبه

**السبب المؤكد (إنتاج):** Vercel Function (`fra1`/`arn1`) ما قدرش يوصل MySQL على Hostinger:

`PrismaClientInitializationError: Can't reach database server at srv1729.hstgr.io:3306`

الرقم على الموبايل (`510461111`) هو digest لنفس الخطأ. مش باج من آخر كوميت؛ Redeploy لوحده ما بيصلحش لو الـ DB لسه مش بترد. الموقع بيرجع لما الاتصال يرجع + Reload.

**ثبّت Remote MySQL (Hostinger hPanel):**

1. Databases → MySQL → القاعدة شغالة وphpMyAdmin بيفتح.
2. Remote MySQL: فعّل الوصول البعيد وخلّي الـ host `%` (Vercel IP ديناميك — متقفلش بعد شغل محلي).
3. متغيّرش يوزر/باسورد من غير تحديث `DATABASE_URL` في Vercel Production ثم Redeploy.
4. تحقق سريع من الجهاز: TCP لـ `srv1729.hstgr.io:3306` + `/cs/login` = 200 وبدون `Can't reach` في Vercel logs.

**لو ERROR 510461111 رجع — قبل أي rollback كود:**

1. Vercel → Logs → ابحث `Can't reach database server` أو `PrismaClientInitializationError`.
2. لو موجودة → المشكلة Hostinger/شبكة/Remote MySQL، مش الكود.
3. hPanel: MySQL شغال + Remote MySQL `%` + phpMyAdmin.
4. بعد رجوع الاتصال: Reload على `/cs` — من غير نشر جديد.
5. لو Remote MySQL مفتوح ولسه `Can't reach`: افتح تذكرة Hostinger بالنص التالي.

**نص تذكرة Hostinger (انسخه):**

> Vercel serverless (regions fra1/arn1) cannot connect to MySQL at `srv1729.hstgr.io:3306`. Prisma error: Can't reach database server. Please confirm the database is running, Remote MySQL allows `%` (or all external clients), and firewall/security is not blocking port 3306 from Vercel egress IPs.

---

## سجل التعديلات (جلسات العمل معاً)

| الموضوع | ماذا فُعل | Commit / ملفات |
|---------|-----------|----------------|
| تقارير الاسترجاع وتكت الاستقبال | تقرير استرجاع واستبدال العملاء كان يعيد تجهيز جداول المسار لكل صف فيتأخر الطلب ويفشل التحميل. بقى التجهيز مرة واحدة ومسار التقرير يتجمع دفعة واحدة. التقريران فيهما طباعة وتصدير PDF. تقرير تكت الاستقبال فيه فلتر منتج يعرض كل تكتات المنتج المختار | `customer-returns-report.ts`, `return-track.ts`, `sc-intake-report.ts`, `customer-returns-report-client.tsx`, `sc-intake-report-client.tsx` |
| تقييم شحن عيد ومؤمن زي تميمة | الأدمن ومنى يختاروا عدد الشحنات من 1 إلى 10 لأوردرات عيد ومؤمن، مع كبير 100 للشحنة الواحدة. أكثر من شحنة = 75 × العدد، والقيمة تظهر في حساب يوم المندوب | `mona-shipping-multiplier.ts`, `mona-shipping-value.ts`, `mona-courier.ts`, `mona-client.tsx`, `temima-shipping-client.tsx` |
| اختيار شركة الشحن في قيمة شحن الأوردرات | الأدمن ويوزر `mona` يختاروا تميمة أو عيد أو مؤمن في قيمة شحن الأوردرات ويعدّلوا الشحن: تميمة كبير وعدد الشحنات، وعيد ومؤمن كبير 75/100. باقي الحسابات على تميمة، وعيد يعدّل تميمة زي ما هو | `temima-shipping-client.tsx`, `temima-shipping/route.ts`, `mona-shipping-value.ts`, `cs-shell.tsx` |
| فصل الأولوية في طباعة الصيانة وإصلاح طباعة البوالص | «طباعة تقرير الصيانة» تطبع الأولوية في ورقة وبدون أولوية في ورقة منفصلة. «طباعة بوالص» تفتح نافذة الطباعة مع الضغطة، فاختفت رسالة منع النافذة الخاطئة اللي سببها `noopener` | `maintenance-client.tsx`, `cs-queue-client.tsx`, `fulfillment-panel.tsx` |
| ثيم توليانو الكحلي والذهبي | ألوان المتجر وداشبورد الأدمن بقت كحلي `#14213D` وذهبي `#FCA311` ورمادي `#E5E5E5`. الثيم يشتغل فقط مع علامة `data-tooliano-theme` في `site-chrome.tsx`، وصفحات `/cs` و`/cst` و`/driver` خارجها. ألوان الإعدادات القديمة تتحول مرة واحدة عند القراءة (`paletteVersion: 2`). بدون CS | `tooliano-theme.css`, `site-chrome.tsx`, `theme-settings.ts`, `admin-shell.tsx` |
| جاليري ووصف وجدول أصناف توليانو | الفيندور يضيف قبل الموافقة حتى 5 صور إضافية وصوراً داخل الوصف وجدول مواصفات للمنتج العادي والشراء الجماعي. الأدمن ينشئ صنفاً باسم «توليانو» ويعدّل محتوى أي صنف من `/admin/group-buy`. التخزين على قاعدة توليانو والعرض في صفحة الصنف وعرض الشراء الجماعي. بدون CS | `product-content.ts`, `admin-products.ts`, `product-content-fields.tsx`, `admin-product-editor.tsx`, `catalog-products.ts` |
| منيو الأب ولاندنج المنتج | ضغط منيو الأب يعرض منتجات الأبناء. صفحة الصنف وعرض الشراء الجماعي رجعت للاندنج الكحلي مع السلة والحجز الحالي. بدون CS | `shop-category-slugs.ts`, `woocommerce.ts`, `product/[slug]/page.tsx`, `campaign/offer/[id]/page.tsx`, `components/landing/*` |
| منتج الفيندور العادي على توليانو فقط | موافقة المنتج العادي تنشره في منيو توليانو من قاعدة المتجر، من غير إنشاء الصنف أو رابطه أو صوره على sokany-eg.com. السلة والدفع يقرآن رقم منتج توليانو. بدون CS | `catalog-products.ts`, `woocommerce.ts`, `admin/group-buy/submissions`, `schema.prisma` |
| عرض باسوردات المستخدمين للأدمن | أدمن توليانو يشوف باسورد حسابات `/admin/users` بزر عين وينسخه ويعدّله. نسخة مشفّرة تُحفظ عند التغيير. مشتري الشراء الجماعي على الباسورد الافتراضي يظهر. الحسابات القديمة المشفّرة تبقى برسالة واضحة. بدون CS وبدون عرض باسورد أدمن المتجر | `customer-password-vault.ts`, `admin-users.ts`, `admin-users-client.tsx` |
| باسورد واحد لأدمن المتجر وCS | دخول `mm` في لوحة المتجر وCS من سجل `StoreAdminCredential` واحد، وتغييره من أي منهما يسري على الاثنين. من CS يغيّره `mm` نفسه فقط | `agents.ts`, `api/cs/agents/route.ts`, `users-client.tsx`, `admin-users.ts` |
| مرتجعات تميمة حسب شهر الشيت | تُخصم مرتجعات الصيانة من شهر خروج الأوردر في شيت سيد في الكشف الأسبوعي والشهري، مع حفظ تاريخ الاستلام الفعلي | `temima-maintenance-returns.ts`, `temima-return-sheet-day.ts` |
| مرتجعات سيد في الكشف الشهري | عمود للعرض قبل «لم يحسم» بعدد المرتجعات حسب يوم الاستلام، والضغط عليه يعرض أرقام الأوردرات وقيمها | `temima-balance-month.ts`, `temima-balance-month-client.tsx` |
| فلتر قيمة شحن أوردرات تميمة | عرض الأوردرات المسلّمة حسب يومها الفعلي في شيت سيد، وتجاهل نتائج الطلبات القديمة عند تغيير التاريخ | `temima-shipping-value.ts`, `temima-shipping-client.tsx` |
| مرتجعات تميمة من الصيانة | منذ ديسمبر 2026 تُخصم مرتجعات تميمة تلقائياً عند فحص الصيانة، وتظهر إلغاءات سيد منفصلة؛ الدفتر الأسبوعي يقبل السدادات يدوياً فقط | `temima-maintenance-returns.ts`, `temima-balance.ts`, `temima-balance-month.ts` |
| صلاحية الأدمن لشحن سيد | الأدمن وعيد يحددان عدد الشحنات، والأدمن يعدّلها من شيت سيد مباشرة؛ تظهر القيمة في شيت سيد وطباعته وقائمة الأوردرات ورصيد تميمة | `temima-shipping/route.ts`, `temima-order-shipping.tsx`, `cs-queue-client.tsx` |
| مضاعفة شحن أوردرات تميمة | حساب عيد يختار عدد الشحنات من 1 إلى 10 في قيمة شحن الأوردرات؛ الشحنات المتعددة 75 ج لكل شحنة، والشحنة الواحدة 75 أو 100 للكبير، والقيمة موحدة في التسوية والتقارير | `temima-shipping-fee.ts`, `temima-shipping-multiplier.ts`, `temima-shipping-client.tsx` |
| قيمة مرتجعات تميمة في شيت الاستلام | صافي التحصيل لكل مرتجع تميمة في فحص الصيانة وطباعة شيت الاستلام، والإجمالي يتبع فلاتر الطبيعة والاستخدام والوجهة والبحث. بوسطة وعيد ومؤمن كما هم | `maintenance-returns.ts`, `maintenance-client.tsx` |
| شرح تشغيل مظبوط | دليل التشغيل بقى خطوات واضحة: رفع TXT المعرفة، لصق التعليمات، تفعيل التحويل، قياس التوكن أسبوع، وتأجيل ربط السعر. بدون CS | `docs/mazbot/MAZBOT_SOKANY_SETUP_AR.md`, `TOKEN_MEASUREMENT_AR.md` |
| بوت واتساب سوكاني على مظبوط | حزمة معرفة وتعليمات وتحويل لموظف، سجل قياس التوكن، وإبقاء فيسبوك/إنستجرام/تيك توك يدوياً. مسار قراءة سعر المنتج من ووكومرس بدون CS | `docs/mazbot/*`, `api/bot/product-lookup`, `bot-product-lookup.ts` |
| لوجو الفوتر بنص أبيض | نص توليانو العربي والإنجليزي في لوجو الفوتر يتحول للأبيض على الخلفية السوداء، مع الإبقاء على ألوان العلامة. الهيدر كما هو. بدون CS | `footer.tsx` |
| محجوز وهمي وأيقونات كارت الشراء الجماعي | الفيندور يحدد محجوز وهمي، والموقع يبيع الباقي الحقيقي. شارات الكارت على أركان الصورة بألوان أوضح من ثيم الموقع. بدون CS | `campaign-qty.ts`, `vendor-dashboard-client.tsx`, `group-buy-opportunity-card.tsx`, `reserve`, `confirm-deposit` |
| إصلاح منيو التصنيف وإدخال الفيندور | أي slug تصنيف غير موجود كان يعرض ميكروويف وفرن لأن Store API يتجاهل slug ويؤخذ أول تصنيف. الفيندور يختار شراء جماعي أو منتج عادي مربوط بتصنيف المنيو. الأدمن يشوف العيب والتفاصيل ويفلتر بالفيندور ويحذف نهائياً مع تحذير النشر. الرقم 3 هو أقصى كمية حجز للفرد. بدون CS | `woocommerce.ts`, `vendor-dashboard-client.tsx`, `admin/group-buy`, `publish-woo.ts` |
| عرض باسورد عملاء المتجر الجدد | من بعد التفعيل الأدمن يشوف ويعدّل وينسخ أو يبعت باسورد العميل لو اتسجل أو اتغيّر من الموقع أو الداشبورد. الحسابات القديمة من غير نسخة محفوظة. توضيح حفظ الباسورد والتعطيل والحذف. بدون CS | `customer-password-vault.ts`, `schema.prisma`, `admin-users.ts`, `admin/users` |
| فتح حساب العميل وريسيت الباسورد | دخول المتجر بالموبايل، ولوكَب العميل حتى لو بحث Woo فاضي، ونسيت كلمة المرور تلاقي الحساب. من `/admin/users` البحث بالموبايل وريسيت مشتري الشراء الجماعي يغيّر باسورد المتجر. بدون CS | `customer-account.ts`, `customer-wallet.ts`, `admin-users.ts`, `admin/users`, `api/admin/users`, `api/account/otp/login` |
| منيو مخصصة في داشبورد القوائم | من `/admin/navigation` إضافة منيو رئيسية وفرعية برابط اختياري أو عنوان تجميعي، بنفس سحب وترتيب تصنيفات ووكومرس، مع حذف. تظهر في هيدر ودرج الموقع بنفس الترتيب. بدون CS | `custom-menu-items.ts`, `wordpress-menu-builder.tsx`, `header.tsx`, `mobile-menu-tree.tsx`, `schema.prisma` |
| توحيد كروت الشراء الجماعي وإلزام عيب الفرز التاني | صورة الكارت تتحبس جوه إطار 4:3 والكروت بنفس الارتفاع على الرئيسية والشراء الجماعي والأوتليت. حفظ أو موافقة فرز تاني ترفض لو طبيعة العيب أو وصفه ناقصين. بدون CS | `group-buy-opportunity-card.tsx`, `group-buy-home-section.tsx`, `admin-outlet-lot-fields.tsx`, `api/admin/group-buy/submissions/[id]/route.ts` |
| إصلاح 404 الحساب والمنتجات | صفحات المتجر تشتغل فقط مع `/ar`. الروابط الناقصة زي `/login` و`/product/...` كانت 404. البادئة بقت دائمة، والتحويل اتنقل لـ `src/proxy.ts` لأن Next بيدوّر جنب `src/app` ومش كان بيشغّل `middleware.ts` في الجذر، مع تحويلات Vercel وروابط اللغة. بدون CS | `routing.ts`, `path.ts`, `src/proxy.ts`, `vercel.json`, `product-card.tsx`, `header-cart-link.tsx`, `account/page.tsx` |
| جاليري المنتج على موبايل Woo | صورة الجاليري الرئيسية كانت أحياناً تفضل فاضية على الموبايل بسبب `loading="lazy"` جوه سلايدر WoodMart. سنابت يحمّلها فوراً ويظهرها فوق المصغرات. بدون CS وبدون Next | `wordpress-plugin/snippets/sokany-product-gallery-mobile-v1.0.php`, `snippets/README.md` |
| حروف واتساب تأكيد الأوردر | ملف 1.2.4 على sokany-eg.com كان ترميزه تالف ويرسل `×`/`ج.م` بايظين. 1.2.5 UTF-8 ينضّف الملخص والإجمالي ويرسل JSON UTF-8. بدون CS | `dist/sokany-whatsapp-otp-1.2.5.zip`, `wordpress-plugin/sokany-whatsapp-otp/` |
| فرز وضمان عروض الفيندور | التاجر يحدد فرز أول/تاني وفترة الضمان ونوعه، وفرز تاني يظهر ظاهر/خفي ووصف العيب. الأدمن يعدّل أو يوافق أو يلغي في أي وقت فيختفي الصنف من الشراء الجماعي. المواصفات على كارت الحملة. بدون CS | `vendor-dashboard-client.tsx`, `admin/group-buy`, `group-buy-opportunity-card.tsx` |
| حساب عميل واحد وداشبورد فاتح | حسابي فيه كارت عميل وتاجر فقط. عميل المتجر ومشتري توليانو حساب واحد بمحفظة. نسيت كلمة المرور بالموبايل للعميل والتاجر. داشبورد الأدمن خلفية فاتحة. بدون CS | `login/page.tsx`, `account/page.tsx`, `customer-wallet.ts`, `admin-shell.tsx` |
| قفل شيت تميمة للأدمن ومنى وحسناء | صندوق قفل الشيت وزر الآن واختيار الساعة للأدمن و`mona` و`hasnaa` فقط. باقي المشرفات الصندوق يختفي والطلب يترفض. الطباعة اللي بتقفل الشيت زي ما هي. بدون حسابات | `temima-sheet.ts`, `page.tsx`, `temima-cutoff` |
| يوزر قفل شيت تميمة للأدمن | قفل الشيت يسجّل يوزر اللي قفل، والأدمن يشوفه على الشيت. قفل 24 ديسمبر 2026 اتسجل رجعيًا `sonds`. بدون حسابات | `temima-cutoff.ts`, `temima-sheet-edit`, `cs-queue-client.tsx` |
| مسار شركات الشحن في تحليلات المبيعات | جدول شركات الشحن في التفصيلي: معلم/مؤكد/فاتورة/مسلم/لم يخرج/تم بنجاح/حالة الشحن/فرق على أوردرات الفترة وحالتها الحالية. قراءة فقط بدون حسابات تميمة أو بوسطة | `customer-sales-analytics.ts`, `customer-sales-analytics-client.tsx` |
| إجمالي وتفصيلي لتحليلات المبيعات | بعد اختيار تقرير المبيعات: إجمالي للطباعة بأرقام الفترة الفعلية (طلبات/مسلَّم/فاقد/دعاية/دفع)، وتفصيلي للجداول على الموبايل. بدون حسابات | `reports-hub.tsx`, `customer-sales-analytics-client.tsx`, `reports/page.tsx` |
| طباعة تحليلات المبيعات وفتح التقارير | `/cs/reports` كتالوج فقط؛ التقرير المفتوح من غير قائمة ولا تابات مع زر رجوع. جداول CS على تاريخ إنشاء الأوردر داخل الفلتر، ويوم واحد يعرض التفاصيل كاملة. طباعة مسطرة بعد اكتمال المطابقة. بدون حسابات | `reports-hub.tsx`, `customer-sales-analytics*`, `reports-catalog.ts` |
| حماية وصف المنتج الطويل على Woo | سنابت يمنع تحديث REST/ERP من تفريغ `description` وصور الإيديتور؛ المسح اليدوي من الأدمن مسموح. بدون CS وبدون Next | `wordpress-plugin/snippets/sokany-protect-long-description-v1.0.php`, `snippets/README.md` |
| كشف شهر تميمة: آخر المدة من الشيت | آخر المدة في كشف الشهر = أول المدة + متبقي الشيت − السداد − المرتجع، مع ترحيل داخل الشهر. مصروف الشحن للعرض فقط | `temima-balance-month.ts` |
| حساب مشتري توليانو + OTP + والِت | تسجيل المشتري بالموبايل عند الحجز؛ الدفع بعد OTP واتساب؛ `/buyer` يعرض الوالت (مقفل حتى نهاية الحملة/الفشل ثم صرف أو سحب)؛ الأدمن يراجع السحب من `/admin/group-buy`. حقل الترشيح في السكيما فقط — عمولة الأفلييت لاحقاً | `buyer-account.ts`, `wallet.ts`, reserve/OTP, `/buyer`, confirm-deposit, campaign-decision |
| إلغاء بعد الحفظ: إرجاع + منع فاتورة | حفظ تاني يرجع CONFIRMED ويعيد الشيت؛ الملغي بلا فاتورة جديدة ولا في طباعة المخزن | `confirmations.ts`, `call-sheet.tsx`, `cs-queue-client.tsx`, `warehouse-sheet-print.ts` |
| صافي التقسيم = رقم الكارت | `csCardCollectSplit` لنافذة التقسيم وحفظ البوالص = إجمالي − ديبوزت معتمد (7750) بدون undo أونلاين | `order-window.ts`, `waybill-packages.ts`, `waybill-packages/route.ts` |
| صافي التقسيم بعد الديبوزت | أونلاين/فاوري «حاول الدفع» ما يمسحش ديبوزت CS المعتمد؛ نافذة التقسيم/البوليصة تفضل صافي الكارت (مثلاً 7750 مش 8250) | `order-window.ts` |
| بوسطة مقسوم: COD + مسح التقسيم | إعادة توزيع COD من صافي الكارت عند GET/طباعة/إنشاء بوسطة؛ مسح التقسيم يلغي بوسطة ثم يمسح المحلي | `waybill-packages.ts`, `waybill-packages/route.ts`, `bosta-awb/route.ts` |
| طباعة بوليصة مقسومة من الكارت | مبلغ التحصيل على الستيكر يتحسب لحظيًا من صافي الكارت (إجمالي − ديبوزت) عند `loadSokanyPackagePrint` مش من COD المجمد | `waybill-packages.ts` |
| COD البوالص بعد الديبوزت | إعادة توزيع `CsWaybillPackage.cod` من صافي الأوردر عند اعتماد/حفظ الديبوزت أو الخصم وقبل مزامنة بوسطة/سوكاني — بدون لمس رصيد تميمة | `waybill-packages.ts`, `deposit-approvals.ts`, `discount-approvals.ts`, `bosta-waybill.ts`, `sokany-waybill.ts`, `confirmations.ts` |
| حذف مستخدمين من الأدمن | زر حذف نهائي لفيندور/عملاء Woo/مناديب من `/admin/users` مع تأكيد — بدون حذف أدمن المتجر ولا CS | `admin-users.ts`, admin users API/UI |
| باسورد أدمن المتجر من اللوحة | دخول بـ mm أو ADMIN_EMAIL؛ بعد الدخول تغيير الباسورد من `/admin/users` يُحفظ في `StoreAdminCredential` ويتقدّم على env | `store-admin-auth.ts`, `auth.ts`, admin users |
| عربون GB → طلب أدمن | الحجز يجمع عنوان الشحن؛ موافقة العربون تخصم الكمية وتنشئ `ToolianoOrder` (COD متبقي) في `/admin/orders` | `ensure-order-shipping.ts`, reserve, confirm-deposit, tooliano-orders |
| عربون GB + تأكيد أدمن | الحجز `PENDING_PAYMENT` بدون خصم كمية؛ لوحة إنستا باي/فودافون كاش؛ أدمن يؤكد الاستلام فيخصم الكمية أو يلغي بدون خصم | `deposit-payment.ts`, reserve API, reserve form, admin confirm/cancel |
| أوتليت + شراء جماعي على الهوم | سكشن شراء جماعي على الرئيسية؛ تاب أوتليت؛ لوطات عيب/ضمان/ختم وسقف فردي؛ عداد كمية+وقت؛ ملاحظة العيب على الحجز — Storefront فقط بدون CS | `page.tsx`, `group-buy-*`, `outlet`, theme nav |
| طباعة شيت سيد: بدون منطقة + مسلسل تصاعدي | شيل عمود المنطقة؛ موبايل/منتجات أعرض ومسلسل لرقمين؛ ترتيب الطباعة بـ sheetSerial من 1→نهاية؛ بوسطة كما هي | `cs-queue-client.tsx` |
| طباعة شيت سيد: أعمدة A4 | رأس المسلسل «م»؛ شيل عدد القطع؛ عمود المنطقة بدل العنوان الكامل؛ الرقم/الاسم/الموبايل بنفس العرض؛ المنتجات أوسع؛ فاتورة/صادر/ديبوزت/خصم/صافي أضيق | `cs-queue-client.tsx` |
| ثبات التوزيع عند إجراء المشرفة | لو الأوردر موزّع لموظف، أي حفظ/إجراء من المشرفة ما ينقلش `assignedAgentId`؛ الصلاحية تسجّل الفاعل بالتاريخ | `confirmations.ts` |
| شكل شيت الاستلام (صيانة) | طباعة شيت الاستلام + جدول الشاشة أوضح للعميل/المنتج بدون تكسير حرف/سطر؛ عرض فقط بدون تغيير محاسبي | `maintenance-client.tsx` |
| بحث استقبال المركز موسّع | استقبال المركز يبحث بموبايل أو رقم أوردر أو اسم العميل (مش الموبايل فقط) | `sc-intake.ts`, intake API, `desk-client.tsx` |
| خط Tooliano/CST منفصل عن CS | أوردرات موقع Tooliano في Prisma (`ToolianoOrder`)؛ checkout مش بيكتب Woo ولا CS؛ `/admin/orders` و`/cst` على بيانات توليانو فقط؛ CS وWoo sokany-eg كما هما بدون مساس | `tooliano-orders.ts`, checkout, admin/orders, `/cst`, middleware |
| قفل CS إصدار نهائي | CS على Tooliano مقفول؛ أي تعديل (إيجاب/سلب) ممنوع إلا بطلب صريح في الرسالة الحالية مثل «عدّل في CS» | `cs-hands-off.mdc`, `post-v1-change-control.mdc` |
| شيل الحسابات من سيد تميمة | حساب shipping (سيد تميمة) مش بيشوف قائمة الحسابات ولا رصيد تميمة ولا قيمة شحن أوردرات؛ الصفحات والـ API للأدمن/المشرف/الحسابات (وعيد لقيمة الشحن فقط) | `cs-shell.tsx`, `agents.ts`, settlement pages/APIs |
| طباعة شيت سيد تملى A4 | رجّع عرض الجدول بدون table-fixed/أعمدة ضيقة؛ فونت 12px وهوامش طباعة أوضح عشان الشيت يملى الورقة زي الأول مع الإبقاء على الموبايل النظيف وملخص الصادر | `cs-queue-client.tsx` |
| كشف شهر = شيت يومي بالمللي | أعمدة يوم الكشف (صادر/ديبوزت/خصم/صافي/شيت) من عضوية sayedSheetDayMap + temimaDisplayMoneyOf زي شيت سيد؛ السداد/المرتجع من الدفتر | `temima-balance-month.ts` |
| تخفيف GET رصيد تميمة | refresh على التحميل = ensure+prune فقط (من غير backfill/rebuild/sync)؛ الكشف يستخدم settlement map خفيف؛ الاستبعاد بيحذف issue من غير sync | `temima-balance.ts`, `temima-balance-month.ts`, `temima-sheet-edits.ts` |
| فك تعليق شيت/كشف تميمة | شيل pruneTemimaIssuesNotOnSheet من كل GET؛ فلتر المستبعدين من CsTemimaSheetEdit خفيف؛ حذف كل issue عند الاستبعاد | `temima-balance.ts`, `temima-balance-month.ts`, `temima-sheet-edits.ts` |
| مطابقة صافي الشيت مع كشف الشهر | قبل تجميع الأسبوع/الشهر: حذف إصدارات الدفتر اللي مش على شيت سيد الظاهر (زي #156084) عشان صافي يوم 26-11 = 73823 | `temima-balance.ts`, `temima-balance-month.ts` |
| إصلاح تحميل رصيد تميمة | شيل مزامنة كل الأسابيع المفتوحة من refresh عند كل GET؛ يبقى تنظيف المستبعدين الخفيف فقط عشان الكشف والدفتر ما يعملوش timeout | `temima-balance.ts` |
| طباعة شيت سيد: موبايل صافي | خانة الموبايل أرقام موبايل فقط (واحد أو اثنين تحت بعض) من غير تاريخ/نص؛ شيل timestamp من رأس الطباعة؛ ملخص صادر/ديبوزت/خصم/صافي | `cs-queue-client.tsx` |
| استبعاد من شيت تميمة يشيل من الرصيد | استبعاد/نقل أوردر يحذف صف الإصدار من دفتر رصيد تميمة؛ المزامنة والتنظيف تشيل المستبعدين (مثل #156084) من قيمة اليوم | `temima-sheet-edits.ts`, `temima-balance.ts` |
| توحيد عرض تميمة شيت/تقفيل | عرض صادر/ديبوزت/خصم معتمد/صافي موحّد؛ قيمة اليوم = مجموع الصافي؛ فصل الخصم عن الديبوزت في العرض فقط بدون تغيير أرقام الدفتر | `temima-money-display.ts`, `temima-balance*.ts(x)`, `cs-queue-client.tsx` |
| إقفال v1.0.0 + تأمين أمني | fail-closed لأسرار الإنتاج؛ وقف إعادة كتابة باسورد bootstrap؛ منع SVG؛ تأمين رفع البائع؛ security headers؛ rate limit على auth/OTP/contact/register/upload؛ scrub كلمات المرور من الدليل؛ وسم `v1.0.0` + قاعدة post-v1 | `runtime-security.ts`, `auth.ts`, `agents.ts`, webhooks/cron/fawry, `vercel.json`, `post-v1-change-control.mdc` |
| إصلاح ظهور الرقم الإضافي | توسيع استخراج `phone2` من أي ميتا EG-mobile ≠ الأساسي؛ hydrate من Woo عند فتح التأكيد؛ رأس الكول شيت يعرض الرقمين؛ تميمة/مندوب يعرضان ويبحثان بالرقمين | `orders.ts`, `confirmations.ts`, `call-sheet.tsx`, `temima-settlement*`, `courier-dispatch.ts` |
| رقم تليفون إضافي من التشيك أوت | قراءة رقم اختياري من ميتا Woo إلى `phone2` في الـ snapshot؛ يظهر تلقائيًا في الكول شيت والطابور؛ البحث بنفس قواعد الرقم الأساسي | `orders.ts`, `confirmations.ts`, `call-sheet.tsx`, `cs-queue-client.tsx` |
| فافيكون من رمز لوجو الموقع | توليد `favicon.ico` و`icon-192/512` و`apple-touch-icon` من رمز اللوجو الملون فقط (بدون كتابة) بخلفية كحلي | `public/favicon.ico`, `public/icon-*.png`, `layout.tsx` |
| شرح التقييم والحوافز داخل التقرير | لوحة مساعدة قابلة للطي في تبويب تقييم وحوافز توضح الحمل/النصيب/الدرجة/الشرائح؛ توثيق المعادلات في دليل المشروع | `staff-performance-report-client.tsx`, `PROJECT_GUIDE.md` |
| تقييم مربوط بحمل الأوردرات | إخفاء الدقائق/الوزن من الواجهة؛ درجة يومية من نصيب الجهد بين زملاء نفس الدور + جودة مشرف؛ أيام هادئة محايدة وأيام ضغط/ذروة أثقل في المتوسط الشهري | `staff-performance.ts`, `staff-performance-report-client.tsx`, `job-matrix-client.tsx`, `staff-duties-report-client.tsx` |
| نظام المهام اليومية والتقييم والحوافز | وقت/وزن على كتالوج المصفوفة؛ تقرير توزيع P/B؛ إشعار `duty_briefing` يومي؛ حالات مهام في التقرير اليومي؛ لوحة إنجاز+جودة مشرف؛ شرائح جنيه شهرية وسجل `CsIncentiveLedger` بموافقة أدمن | `task-catalog.ts`, `staff-performance.ts`, `daily-reports.ts`, `job-matrix-*`, `daily-report-*`, `reports/*`, `notifications`, `cs-shell.tsx` |
| توضيح إضافة مستخدمي CS | نص الشاشة يوضح إن mm محجوز؛ فاليديشن عربي فوري قبل POST لليوزرنيم/الباسورد/الصلاحيات | `users-client.tsx` |
| تثبيت أسماء موظفي المصفوفة | صف أسماء الموظفين sticky أعلى الجدول؛ حاوية بـ max-height عشان السكرول جوا الجدول والـ sticky يشتغل | `job-matrix-client.tsx` |
| إضافة/إلغاء وظائف المصفوفة | زر + على المرحلة يضيف وظيفة، − يلغيها (soft-delete)؛ التعيينات تدعم المفاتيح المخصصة والـ seed مش بيعيد تفعيل الملغي | `task-catalog.ts`, `job-matrix/route.ts`, `job-matrix-client.tsx` |
| تعديل عناوين مراحل المصفوفة | ضغطتين على عنوان المرحلة يفتح تعديل ويُحفظ في `CsTaskStage`؛ الـ seed مش بيكتب فوق العناوين المخصصة | `task-catalog.ts`, `job-matrix/route.ts`, `job-matrix-client.tsx` |
| تعديل اسم مستخدم CS | ضغطتين على الاسم في قائمة المستخدمين يفتح تعديل inline ويُحفظ عبر PATCH الموجود | `users-client.tsx` |
| تعديل مسمّى مصفوفة المهام | ضغطتين على اسم المهمة يفتح تعديل inline ويُحفظ في `CsTaskCatalog`؛ الـ seed مش بيكتب فوق الأسماء المخصصة | `task-catalog.ts`, `job-matrix/route.ts`, `job-matrix-client.tsx` |
| مسار المرتجع في بوباب | زر «مسار» يفتح الـ timeline في overlay ثابت من غير توسيع الجدول؛ نفس الزر/البوباب في الصيانة والكول شيت | `return-track-line.tsx`, `maintenance-client.tsx`, `maintenance-panels.tsx`, `call-sheet.tsx` |
| إطار جدول فحص المرتجع | جدول الصيانة يتكّف على اللاب/الكمبيوتر بخط وحشو أصغر من غير سكرول أفقي؛ السكرول الأفقي للموبايل فقط | `maintenance-client.tsx` |
| أولوية صيانة بلا فحص | تعليم أولوية مرتجع الصيانة في أي وقت من غير فحص/تسجيل قطعة؛ stub يحفظ العلم والأوردر يفضل محتاج فحص | `bosta-return-review.ts`, `maintenance-returns.ts`, `maintenance-client.tsx` |
| طباعة مدفوعات A5 بعمودين | طباعة تقرير مدفوعات العملاء على A5 وكروت أصغر في صفين جنب بعض | `cash-payout-report-client.tsx` |
| تقرير تكت استقبال | إشعارات تكت الاستقبال اتشالت من الجرس؛ تقرير من/إلى بتاريخ الإنشاء فيه بيانات التكت والمشاكل؛ مرتجع/استبدال المعلّق فضل في الجرس | `notifications/route.ts`, `sc-intake-report.ts`, `sc-intake-report-client.tsx`, `reports-*` |
| توريد سالب لحساب عيد | حفظ اليوم يقبل التوريد بالسالب لما الشركة تدفع أجرة المندوب على أوردر مدفوع؛ رسالة الحفظ تظهر بوضوح بعد النجاح/الفشل | `mona-courier.ts`, `mona-client.tsx` |
| موافقة خصم من أول مرة | كارت الأوردر يقرأ قرار الخصم حيًا (استطلاع + حدث + قبل الحفظ)؛ GET يرجع حالة/قيمة الخصم؛ إعادة نفس المبلغ المعتمد تفضل معتمدة؛ قرارات الخصم غير المقروءة للموظف | `call-sheet.tsx`, `confirmations/[id]`, `discount-approvals.ts`, `cs-shell.tsx`, `notifications` |
| خصم 152290 في الديبوزت | أوردرات الخصم الكامل المعتمد اللي المزامنة القديمة شالتها تدخل دفتر رصيد تميمة عند التحميل، والخصم يظهر في خانة الديبوزت | `temima-balance.ts` |
| خصم تميمة داخل الديبوزت | الخصم المعتمد يدخل خانة الديبوزت في رصيد تميمة؛ الصادر يبقى قيمة ما قبل الخصم، والصافي وآخر المدة يتحسبوا بعد الخصم | `temima-balance.ts`, `temima-balance-client.tsx` |
| أولوية من تكت الاستقبال | موظف الاستقبال يعلّم أولوية وهو بيعمل التكت؛ العلامة تتحفظ على التكت وتوصل لمرتجع الصيانة مع علامة الفحص | `sc-intake.ts`, `desk-client.tsx`, `sc-return-tickets.ts`, `maintenance-client.tsx` |
| أولوية شغل الصيانة | موظف الفحص يعلّم أولوية على مرتجع أو مخزون معيب؛ العلامة تتحفظ وتظهر للفني وعلى شيتات الصيانة، والكروت المعلّمة تترتب فوق | `bosta-return-review.ts`, `maintenance-client.tsx`, `maintenance-panels.tsx`, `maintenance/returns` API |
| إظهار تعليم كبير المحفوظ | ملء يوم الشيت الفاضي لأوردرات التحصيل اللي لسه معلّمة كبير فقط، من يوم التجميد، من غير تعليم أي أوردر جديد | `CsCarrierWeekLine.sheetDay` |
| فلتر تاريخ قيمة شحن أوردرات | تاب قيمة شحن أوردرات يتفلتر من تاريخ إلى تاريخ حسب يوم الشيت، والافتراضي يوم القاهرة الحالي | `temima-shipping-client.tsx`, `temima-shipping-value.ts`, `temima-shipping` API |
| قيمة شحن أوردرات تميمة | أوردراتي عند عيد لأوردراته فقط؛ تاب قيمة شحن أوردرات تحت الحسابات فيه المنتجات والعدد وقيمة الأوردر؛ عيد يعلّم كبير = 100 وغير معلّم = 75؛ الأدمن والشحن والمشرف للاطلاع | `cs-shell.tsx`, `temima-shipping`, `mona-client.tsx`, `temima-shipping-value.ts` |
| إلغاء تصفية تميمة وشحن 75/100 | تاب التصفية القديمة اتشال؛ رصيد تميمة فضل زي ما هو؛ المهام الأساسية اتخفت من حساب سيد تميمة؛ عيد يعلّم شيك بوكس كبير فقط؛ سيد والكارت يعرضوا 75 أو 100 | `cs-shell.tsx`, `settlement/page.tsx`, `mona-client.tsx`, `call-sheet.tsx`, `temima-settlement.ts` |
| ديبوزت معتمد من أول موافقة | الحفظ النهائي يقرأ قرار الديبوزت من السيرفر؛ الموافقة لا ترجع معلّقة؛ إعادة طلب بنفس المبلغ لا تلغي الاعتماد؛ الكارت يعرض المتبقي بعد الديبوزت | `call-sheet.tsx`, `deposit-approvals.ts`, `confirmations.ts`, `deposit-approval` API |
| إصلاح مطابقة بوسطة في تحليلات المبيعات | بحث الشحنات المسلَّمة بـ stateCodes نصي وتصفح page/limit مع نافذة updatedAt ثم فلتر تاريخ التسليم بتوقيت القاهرة؛ التقرير يعرض أرقام CS أولاً ثم يستبدلها بعد المطابقة؛ لا تُعرض مطابقة CS صفر كأنها نتيجة مكتملة | `bosta-client.ts`, `customer-sales-analytics.ts`, `customer-sales-analytics-client.tsx`, `customer-sales-analytics` API |
| مصروف شحن تميمة وتأكيد عيد | كشف الشهر يعرض مصروف الشحن؛ عيد يؤكد شحن عادي 75 أو مميز 100؛ سيد تميمة يرى الرصيد والشارة للاطلاع فقط | `temima-balance.ts`, `temima-balance-month.ts`, `mona-client.tsx`, `temima-settlement-client.tsx`, `temima-balance` API |
| طباعة مدفوعات للعملاء | يوم العرض الواحد يطبع صفوف الجدول الظاهرة؛ اليوم الفاضي يظهر رسالة على الشاشة بدل ورقة عنوان فقط؛ معاينة الطباعة تستنى جاهزية النافذة | `cash-payout-report-client.tsx`, `maintenance-panels.tsx` |
| صافي تميمة بعد الديبوزت وأجرة التوصيل | الصادر يبقى ظاهرًا؛ الديبوزت والفوري يظهران منفصلين؛ آخر المدة تُحسب من الصافي بعد السداد والمرتجع؛ أجرة توصيل الشيت 75/100 لكل فترة ومجموع الشهر | `temima-balance.ts`, `temima-balance-month.ts`, `temima-balance-client.tsx`, `temima-balance-month-client.tsx` |
| حذف سداد ومرتجع رصيد تميمة | زر X بجانب كل سداد ومرتجع في الفترة المفتوحة لحذف العملية المضافة بالخطأ، ثم إعادة حساب الرصيد والترحيل | `temima-balance.ts`, `temima-balance-client.tsx`, `temima-balance` API |
| كشف حساب تميمة الشهري | اختيار شهر فقط؛ فترات الشهر وأيامها وأرصدتها؛ متوسط مدة التسليم من يوم الشيت؛ نسب رفض الاستلام والمرتجعات؛ طباعة الكشف | `temima-balance-month.ts`, `temima-balance-month-client.tsx`, `temima-balance` month API |
| رصيد أول المدة صفر لأول أسبوع الشهر | أول فترة في كل شهر تبدأ برصيد أول المدة صفر، بما فيها نوفمبر؛ الفترات التالية داخل الشهر ترحّل رصيد آخر المدة | `temima-balance.ts`, `temima-balance-period.ts`, `temima-balance-client.tsx` |
| ترحيل رصيد تميمة وحدود الشهر | رصيد آخر المدة يصبح أول المدة للفترة التالية حتى لو الفترة السابقة مفتوحة؛ الفترة أحد–سبت مقصوصة عند أول/آخر يوم الشهر | `temima-balance.ts`, `temima-balance-period.ts`, `temima-balance-client.tsx` |
| مرتجعات ودفع في تحليلات المبيعات | نسب رفض/إلغاء/استرجاع/استبدال حسب الشركة والمنطقة والسبب والمنتج؛ دفع COD/فوري/بطاقة وديبوزت؛ توصيات من أرقام الفترة | `customer-sales-analytics.ts`, `customer-sales-analytics-client.tsx`, `customer-sales-analytics` API |
| وصف شحنة بوسطة الفاضي | تحديث التحصيل يبعت وصف الشحنة مع العدد؛ الطباعة تستعيد الوصف من أصناف الأوردر وتتوقف لو فضل فاضي؛ نفس الاستعادة بعد موافقة إضافة/حذف صنف | `bosta-client.ts`, `bosta-waybill.ts`, `waybill-packages.ts`, `bosta-awb`, `bulk-bosta-awb` |
| تقسيم البوليصة على نفس شركة الشحن | أجزاء التقسيم تتبع `shippingCompany` الحالية؛ عيد/تميمة/مؤمن تطبع ستيكر سوكاني حتى لو التقسيم اتحفظ قبل التحويل من بوسطة؛ إنشاء وطباعة بوسطة تترفض لأوردر سوكاني | `waybill-packages.ts`, `confirmations.ts`, `bosta-awb`, `bulk-waybill-print.ts`, `bulk-bosta-awb` |
| محافظة بوليصة بوسطة | تعارض العنوان مع المحافظة يظهر على الكارت؛ الطباعة تزامن المدينة والمنطقة وتتوقف لو بوسطة لسه على مدينة مختلفة أو من غير district؛ أكواد المحافظات تتبع كتالوج بوسطة الحي | `place-conflict.ts`, `bosta-client.ts`, `bosta-waybill.ts`, `bosta-awb`, `call-sheet.tsx` |
| خصم بوسطة بعد الموافقة | خصم معتمد و`waybillTotal=0` ما يرجعش إجمالي ووكومرس لو الأوردر cancelled؛ الطباعة توقف لو COD بوسطة مش مطابق بعد التحديث | `order-window.ts`, `bosta-waybill.ts`, `bosta-awb`, `bulk-bosta-awb` |
| طباعة البوالص المقسومة | إنشاء الجزء مرة واحدة بالمرجع `Woocommerce_{order}-P{n}`؛ الطباعة على التتبع الموجود؛ طباعة الكل تطبع الجزئين مع COD لكل جزء | `waybill-packages.ts`, `bosta-awb`, `fulfillment-panel.tsx`, `bulk-waybill-print.ts` |
| إحصائيات بوسطة في تقرير المبيعات | بلوك منفصل بنفس أرقام لوحة بوسطة: ناجح/غير ناجح/نسبة/أسباب/محافظات/تحصيل دورات الكاش حسب تاريخ الاستلام | `fetchBostaDashboardAnalytics`, `customer-sales-analytics*` |
| تحليلات مبيعات موسّعة | دمج تسليم بوسطة 45؛ مصروف دعاية يدوي + تكلفة القطعة؛ دوران/رواكد/أقل مبيعًا؛ دليل حظر CN على sokany-eg.com بدون Cloudflare | `customer-sales-analytics*`, `ad-spend*`, `bosta-client`, `CsAdSpendEntry` |
| تحليلات العملاء والمبيعات | تقرير CS: فلاتر حالة/قيمة/بوسطه؛ KPIs + مناطق + منتجات | `customer-sales-analytics*`, `reports-hub`, `reports-catalog` |
| حذف مخزون معيب أونلاين | زر حذف لسطر STK قبل تقييم الفني؛ يشيل Capture/Review/Product | `unsold-stock-intake.ts`, `maintenance/returns`, `maintenance-panels.tsx` |
| رفض=75 + بحث موديل + صنف مكتوب | أجر رفض عيد/مؤمن 75/100؛ بحث موديل في تقرير الاسترجاع؛ اسم مكتوب في الاستبدال؛ مصدر بوسطة مباشر | `mona-*`, `customer-returns-report*`, `fulfillment-panel.tsx` |
| تقرير استرجاع/استبدال: نوع + بوسطة | فلتر استرجاع/استبدال؛ مصدر أوردرات الاستقبال أو منصة بوسطة (type 25/30) | `customer-returns-report*`, `bosta-client.ts` |
| عيد/مؤمن: شيل المؤجل + قفل بعد الرفض | إزالة عمود/زر/خيار المؤجل من الحساب؛ بعد رفض الاستلام يظهر الرفض فقط؛ API يرفض postponed | `mona-client.tsx`, `mona-courier.ts`, `mona-couriers/route.ts` |
| رفض عيد يدخل التصفية | رفض المندوب يكتب `monaSupervisorResult=refused`؛ حساب الرفض بدون تعليم رسمي؛ إخفاء تسليم جزئي بعد الرفض | `mona-courier.ts`, `mona-client.tsx` |
| استبدال الاستقبال قائمة بوسطة | BostaPlaceSelect قبل حفظ/إنشاء؛ districtId مطلوب ونقله لابن الاستبدال | `fulfillment-panel.tsx`, `fulfillment-return.ts` |
| بني سويف تطبع قاهرة | تجاهل cityId متعارض مع نص المحافظة؛ منع rematch عبر القاهرة الكبرى لغير GCA | `bosta-client.ts` |
| بوليصة استبدال عدد القطع | itemsCount للاستبدال من خارج فقط (مش خارج+راجع) عشان يظهر 1 | `fulfillment-waybill.ts` |
| بوليصة استبدال عدد القطع | itemsCount للاستبدال من خارج فقط (مش خارج+راجع) عشان يظهر 1 | `fulfillment-waybill.ts` |
| Toggle حالة الدفع على التكت | ضغطة تعلّم شركة الشحن/حسابات الشركة والضغطة التالية تلغي التعليم (`path=none`) | `sc-cash-payout.ts`, `intake/route.ts`, `desk-client.tsx` |
| بوسطة: إنشاء بعد حفظ المنطقة | استرجاع district من zoneId القديم؛ عنوان create بدون zone متعارض؛ رسالة District Not Found مميزة؛ auto-heal في الدروب داون | `bosta-client.ts`, `bosta-place-select.tsx` |
| تقرير استرجاع/استبدال + مدفوعات + ديبوزت حزمة | تقرير عملاء R/X بتاريخ ومسار؛ إعادة تسمية «مدفوعات للعملاء» + شارة استرد المبلغ؛ خصم الديبوزت من حزمة واحدة عند التقسيم | `customer-returns-report*`, `cash-payout-report-client`, `waybill-packages`, `fulfillment-panel`, `reports-*` |
| منيو CS مجموعات دروب داون | هيدر CS: أوردرات/شحن/صيانة/حسابات/تقارير/مهام كقوائم hover-click بدل صف روابط مقطوع | `cs-shell.tsx` |
| موافقة ديبوزت تظهر من أول مرة | كول شيت يزامن حالة الديبوزت (poll + حدث الجرس)؛ الجرس مش بيمسح القرار عند الفتح | `confirmations/[id]/route.ts`, `call-sheet.tsx`, `cs-shell.tsx` |
| بوسطة districts حقيقية + بحث مكان | إصلاح mapDistrict (districtId/OtherName)؛ ممنوع zone كـ district؛ العبور zone→district تحت القاهرة؛ combobox بحث للمحافظة/المنطقة | `bosta-client.ts`, `bosta-place-select.tsx` |
| حفظ بوسطة ≠ إنشاء بوليصة | الحفظ مش بينشئ AWB؛ إنشاء من الزر فقط؛ alias العبور→القليوبية؛ تطبيع عربي + notes IDs في الدروب داون | `confirmations.ts`, `call-sheet.tsx`, `bosta-place-select.tsx`, `bosta-client.ts`, `bosta-waybill.ts` |
| إنشاء بوليصة بوسطة (العبور) | إجابات الدروب داون أولًا عند create؛ حفظ cityId/districtId في note؛ بحث المنطقة عبر مدن قريبة عند الفشل | `fulfillment-panel.tsx`, `bosta-place-select.tsx`, `bosta-place-ids.ts`, `bosta-client.ts`, `bosta-waybill.ts`, `call-sheet.tsx` |
| تأكيد محافظة/منطقة بوسطة | دروب داون مدن/مناطق بوسطة الحية في الكول شيت؛ الهيدر والإجابات أولًا؛ البوليصة تستخدم اختيار الموظف | `bosta-place-select.tsx`, `call-sheet.tsx`, `bosta-waybill.ts`, `confirmations.ts` |
| COD بوسطة بعد ديبوزت | حساب COD موحّد؛ ensureBostaCodAligned قبل كل طباعة؛ مزامنة COD منفصلة عن العنوان؛ تحذير عند فشل الموافقة | `order-window.ts`, `bosta-waybill.ts`, `bosta-awb`, `bulk-bosta-awb` |
| استقبال: مرتد حسابات + طباعة | رقم مرتد/كود عميل auto-save؛ ملخص دفع ظاهر؛ طباعة يومية بحسابات الشركة | `sc-cash-payout.ts`, `desk-client.tsx`, `cash-payout-report-client.tsx` |
| بوسطة District Not Found | مطابقة منطقة بـ placesMatch عند الإنشاء؛ مسح districtId عند تغيير المدينة؛ رسالة عربية واضحة | `bosta-client.ts` |
| تأكيدات منزل: مدى فقط | شيل شيفت/توزيع تلقائي؛ توزيع من رقم→رقم فقط؛ وقف RR عند sync/webhook | `assign-client.tsx`, `home-confirm/route.ts`, `confirmations.ts` |
| رصيد تميمة (دفتر موازٍ) | حساب عميل: صادر شيت − سداد − مرتجع = رصيد؛ الفترة تُقص عند حد الشهر؛ أول فترة في الشهر تفتح بصفر وباقي الفترات ترحّل آخر المدة؛ مستقل عن تصفية تميمة؛ `/cs/settlement/temima-balance` | `temima-balance.ts`, `temima-balance-period.ts`, `temima-balance` API/UI |
| استرجاع في الرول + مرتد حسابات | ابن استرجاع/استبدال يظهر في رول اليوم؛ soft-confirm للأب؛ تشك بوكس + بوباب زي الديبوزت؛ دفع من حسابات الصيانة | `fulfillment-return.ts`, `confirmations.ts`, `desk-client.tsx`, `sc-cash-payout.ts`, `maintenance-panels.tsx` |
| مخزون معيب باسم يدوي | تسجيل بدون اختيار من كتالوج الموقع؛ `customReturnProductId`؛ كمية يدوية بدون شرط رصيد | `unsold-stock-intake.ts`, `maintenance-panels.tsx` |
| تسليم جزئي تميمة/مؤمن/مندوب | بوباب أصناف (نجاح/رفض)؛ أب بقيمة النجاح + ابن رفض `-P#`؛ أكشن `partial-delivery`؛ تحديث `waybillTotal` وتجميد شيت تميمة | `partial-delivery.ts`, `partial-delivery-modal.tsx`, `courier-dispatch`, `mona-couriers`, queue/couriers/mona clients |
| بوليصة بوسطة محافظة القاهرة بالغلط | تقوية مطابقة المدينة؛ تحديث لا يحتفظ بـ cityId قديم؛ snap يحافظ على محافظة الموقع | `bosta-client.ts`, `bosta-waybill.ts` |
| حالة الدفع ومرتد نقدي على التكت | مسار حصري (شركة شحن / حساباتنا) + بوباب تحويل + تقرير مطلوب ندفعلهم وتعليم مدفوع | `sc-cash-payout.ts`, `desk-client.tsx`, `cash-payout-report`, `reports-*` |
| طلب العميل: استرجاع للفحص | أول خيار في دروب داون التكت `inspect_return` ثم الاختيارات السابقة | `sc-customer-request.ts` |
| طباعة شيت مخزون معيب في المدى | زر طباعة جدول A4 (تتبع/منتج/عيب/ملاحظة/حالة) + توقيعات للصيانة من تاب مخزون معيب | `maintenance-panels.tsx`, `maintenance-client.tsx` |
| مؤمن: قيمة شحنات فاضية للملغي | حساب مؤمن زي تميمة (`waybillOrSettlementCollectSplit` + keepCancelled)؛ Woo fallback لما waybill=0 والملغي (مثل #157113) | `mona-courier.ts`, `order-window.ts` |
| فيندور: صور + تعديل + موافقة | رفع صورة (تسجيل/داشبورد)، إلزام productImageUrl، PATCH إعادة إرسال، NEEDS_REVISION + صورة وموافقة فيندور في group-buy | `vendor-image-upload.ts`, `vendor-product-image-field.tsx`, `api/vendor/*`, `admin/group-buy/*` |
| صقل مخزون معيب (مخزن أونلاين) | نوع عيب في تاب التسجيل + قائمة شيت المدى؛ شارة/نص للفني أوضح + فلتر أصل + defectOther | `unsold-stock-intake.ts`, `maintenance-origin.ts`, `maintenance-panels.tsx`, `maintenance-client.tsx` |
| استرجاع دخول عميل/تاجر/أدمن | صفحة `/login` بثلاث كروت؛ دخول فيندور + جلسة + داشبورد `/vendor`؛ ربط الهيدر وفورم الحساب (بدون CS) | `login/page.tsx`, `vendor-account.ts`, `vendor/login`, `vendor/page.tsx`, `api/vendor/login|logout|submissions` |
| إدارة مستخدمي توليانو من الأدمن | صفحة `/admin/users`: فيندور/مشتري GB + عملاء Woo + مندوبين + عرض أدمن/محرر؛ تعيين/ريسيت باسورد وتعطيل/موافقة فيندور (بدون CS) | `admin-users.ts`, `api/admin/users`, `admin/users/` |
| انقطاع /cs ERROR 510461111 — توثيق السبب والتجنّب | السبب: Vercel مش واصل `srv1729.hstgr.io:3306`؛ تحقق TCP + login 200 + cant_reach=0؛ دليل تشغيل: Remote MySQL `%`، checklist قبل rollback، نص تذكرة Hostinger | `.cursor/PROJECT_GUIDE.md` |
| قفل شيت تميمة يمنع إلغاء/تعديل غير الأدمن | لو اليوم متجمّد (قفل أو طباعة≥4): إخفاء إلغاء بعد الحفظ وتعطيل المتابعة لغير الأدمن؛ باكند يرفض؛ الأدمن فقط | `temima-sheet-edits.ts`, `confirmations.ts`, `call-sheet.tsx`, `orders/[id]/page.tsx` |
| بوباب سبب الإلغاء | قبل لاغى/إلغاء بعد الحفظ؛ السبب يُحفظ في failReason ويظهر في detail الصلاحية؛ الباكند يرفض الإلغاء بدون سبب | `call-sheet.tsx`, `confirmations.ts` |
| إلغاء بعد الحفظ + صلاحية أكشنات الأوردر | زر أعلى بدل كارت الفاتورة؛ CANCELLED + خروج تميمة (exclude/freeze)؛ سجل صلاحية: إلغاء بعد الحفظ / لاغى / لم يرد / بدء / توزيع / شحن / متابعة | `call-sheet.tsx`, `confirmations.ts`, `order-activity.ts`, `assignments.ts` |
| شكوى التكت في تقرير تسليم الصيانة + إخفاء ملاحظات كارت CS | عمود الملاحظة في طباعة تقرير التسليم يعرض `complaintNote` من التكت (+ ملاحظة الفرز إن وجدت)؛ شيل NumberedNotesField من كارت تأكيد CS العادي (منزل يبقى) | `sc-return-tickets.ts`, `maintenance-client.tsx`, `call-sheet.tsx` |
| مخزون معيب جديد لم يُبع | تاب تسجيل منفصل؛ أصل `unsold_stock` vs مرتجع شحن؛ نفس فني/عائد؛ شارات + أصل/استخدام في التقرير المطبوع | `unsold-stock-intake.ts`, `maintenance-origin.ts`, `maintenance-client.tsx`, `maintenance-panels.tsx`, `maintenance-tech-report.ts` |
| بوليصة Cancelled مش «لا يوجد تحصيل» | COD بوليصة سوكاني/تميمة بنفس قاعدة التسوية: ملغي يفضل قيمة الشحنة؛ مدفوع الموقع فقط لو Woo completed | `order-window.ts`, `sokany-waybill.ts`, `temima-settlement.ts` |
| طلب عميل دروب + فرز/استخدام فني + تثبيت تاريخ | طلب العميل 4 خيارات؛ اقتراح الاستقبال NumberedNotes؛ تاريخ الصيانة ما يرجعش لليوم؛ فني: تليفون + دروب فرز + دروب استخدام | `sc-customer-request.ts`, `desk-client.tsx`, `maintenance-client.tsx`, `maintenance-panels.tsx`, `bosta-return-lifecycle.ts` |
| تكبير صور تكت الاستقبال | ضغط الصورة يفتحها بملء الشاشة (إغلاق بالخلفية أو زر) في مودال التكت ومكتب الاستقبال | `photo-lightbox.tsx`, `maintenance-client.tsx`, `desk-client.tsx` |
| كروت فني الصيانة تفضل ظاهرة بعد الحفظ | بعد فرز أول/ثاني/هالك الكارت يبقى في المدى مع شارة «محفوظ» وزر تعديل (clear-grade) قبل استلام العائد | `maintenance-panels.tsx`, `bosta-return-lifecycle.ts`, `returns/route.ts` |
| تقرير مرتجعات تميمة = يوم الشيت الأصلي | `getTemimaReturnsReport` يستخدم `sayedSheetDayMap` بدل dump التصفية حتى لا يُنسب أوردر (مثل #151783) لسبت تأكيد بدون عضوية شيت | `temima-returns-report.ts` |
| فرز فني لكل منتج منفصل | لو المرتجع فيه منتجين+، كارت فرز لكل صنف؛ ترقية صنف من مراجعة التراك عند الحفظ بـ productId | `maintenance-client.tsx`, `maintenance-panels.tsx`, `bosta-return-lifecycle.ts` |
| تأكيدات المنزل مش تدخل شيت تميمة | حفظ home_confirm يوسم homeConfirmSaved؛ temimaSaveAt يتجاهله لحد حفظ CS؛ backfill للقديم | `confirmations.ts`, `temima-sheet.ts`, `temima-sheet-edits.ts` |
| تصفية تميمة = شيت اليوم فقط | بلوك كل يوم من sayedSheetDayMap زي الشيت الأصلي؛ الزوائد في صفحة «خارج الشيت الأصلي» مع السبب (قاعدة عامة لكل الأيام) | `temima-settlement.ts`, `temima-settlement-client.tsx`, `outsiders/` |
| ديبوزت تميمة = completed فقط | مدفوع الموقع ديبوزت فقط لو ووكومرس completed؛ cancelled/failed/refunded ديبوزت=0 وقيمة الشحنة تفضل؛ شيل إجبار أي فوري=ديبوزت | `temima-settlement.ts` |
| فوري تصفية تميمة أصفار رغم إجمالي الموقع | خصم معتمد يصفّر الأساس (عشان COD البوليصة) كان يصفّر قيمة الشحنة؛ لفوري نتجاهل الخصم الكامل ونحط الديبوزت=الإجمالي والصافي=0 | `temima-settlement.ts` |
| فوري مدفوع قيمة شحنات صفر | waybillTotal=0 كان بيتغلب على إجمالي ووكمرس؛ لو البوليصة صفر وفيه total موقع نستخدمه | `order-window.ts` |
| إصلاح تحميل تصفية تميمة | عمود orderTotal ناقص على DB؛ مسار ensure السريع بيتخطى ALTER — فرض الأعمدة قبل loadWeeks | `temima-settlement.ts`, `agents.ts` |
| قيمة شحنات تميمة ثابتة من أول ظهور | orderTotal يتثبت أول ما الأوردر يدخل شيت التصفية (سطر listed) ومش بيتكتب فوقه؛ القفل مش شرط؛ الصافي/الحالة تتغير عادي | `temima-settlement.ts` |
| تثبيت قيمة شحنات تصفية تميمة | وقف فتح الأسابيع المقفلة عند التحميل؛ لقطة orderTotal/deposit/sheetDay عند القفل؛ أجرة التوصيل منفصلة عن قيمة الشحنات | `temima-settlement.ts`, `temima-settlement-client.tsx`, `agents.ts`, `schema.prisma` |
| ملاحظات عميل مرقّمة موحّدة | مكوّن مشترك (`1-` + دبل كليك)؛ شيت تأكيد عادي + منزل + ملاحظة مرتجع صيانة + شكوى/طلب الاستقبال؛ حفظ `customerNote` في الـ snapshot | `numbered-notes-field.tsx`, `call-sheet.tsx`, `confirmations.ts`, `maintenance-panels.tsx`, `desk-client.tsx` |
| شيت الاستلام = كل مرتجعات اليوم | بدون شرط وجهة صيانة؛ الزر يشتغل على عدد بوسطة/الشركة لليوم المختار؛ تقرير الصيانة يبقى للمصنَّف صيانة فقط | `maintenance-client.tsx` |
| افتراضيات شيت الصيانة | من/إلى = اليوم؛ بوسطة فقط باي ديفولت؛ مسلسل في الجدول؛ شيت الاستلام بنفس عدد الشاشة؛ عناوين دروب مرة واحدة وخيارات نظيفة | `maintenance-client.tsx`, `maintenance-returns.ts` |
| شيت استلام مرتجعات للصيانة | زر طباعة منفصل: مسلسل وتراك وعميل وموبايل ومنتجات + عدد وتوقيع؛ تقرير الصيانة كما هو | `maintenance-client.tsx` |
| فلتر وجهة صيانة كامل | `rowMatchesDestination` يعتمد أصناف مربوطة بوجهة أو مراجعة البوليصة؛ مش بنود لقطة مؤقتة فكانت بتخفي أوردرات الصيانة | `maintenance-client.tsx` |
| عناوين دروب داون جوه + طباعة بلا صفحات فاضية | عناوين شركة الشحن/الطبيعة/الاستخدام/الوجهة داخل خيارات الـ select؛ ستايل الطباعة يخفي الواجهة بـ display:none ويمنع الصفحات البيضاء | `maintenance-client.tsx` |
| فلاتر صيانة دروب داون + تسريع بحث | شيل زر حفظ ظاهر بوسطة؛ شركة الشحن/الطبيعة/الاستخدام/الوجهة دروب داون؛ API يحمّل مصدر واحد؛ بدون backfill في القراءة؛ سحب بوسطة خلفي عند الفتح | `maintenance-client.tsx`, `returns/route.ts`, `maintenance-returns.ts` |
| سكرول موبايل + خطوط جدول الصيانة | فحص المرتجع وتقرير الفني: overflow-x-auto وmin-width مع حدود بين الأعمدة والصفوف بدل table-fixed المضغوط | `maintenance-client.tsx`, `maintenance-panels.tsx` |
| فني الصيانة: اسم ونوع وتكت + تقرير وطباعة | قائمة الفني تعرض العميل وطبيعة المرتجع والتكت ككروت بدون سكرول أفقي؛ تقرير فني من/إلى مع الاستلام والفرز والتكت؛ طباعة التقرير تعمل؛ جدول فحص المرتجع table-fixed بدون overflow أفقي | `maintenance-panels.tsx`, `maintenance-client.tsx`, `maintenance-tech-report.ts` |
| رفض سليم → مخزن أو صيانة | بعد رفض استلام + سليم: اختيار مخزن أونلاين أو إلى الصيانة؛ الصيانة تدخل طابور الفني | `maintenance-client.tsx`, `bosta-return-review.ts` |
| فلاتر بدون فاتورة | فلتر شركة الشحن + حالة الأوردر (افتراضي تم الحفظ)؛ التاريخ على confirmedAt أو COALESCE مع createdAt | `missing-invoice-report.ts`, `missing-invoice-report/route.ts`, `missing-invoice-report-client.tsx` |
| تقرير بدون فاتورة | أوردرات CONFIRMED بدون `invoiceNumber` بفلتر confirmedAt (من/إلى القاهرة)؛ تاب + كتالوج للمشرفة/أدمن/محاسبة | `missing-invoice-report.ts`, `missing-invoice-report/route.ts`, `missing-invoice-report-client.tsx`, `reports-hub.tsx`, `reports-catalog.ts` |
| يعود للعميل + تقرير فني | وجهة ثالثة بعد فحص سليم؛ إشعار شحن لبوليصة عودة وإشعار فني بعدد بانتظار الصيانة؛ تاب تقرير فني قابل للطباعة | `bosta-return-review.ts`, `maintenance-notices.ts`, `maintenance-tech-report.ts`, `maintenance-client.tsx`, `cs-shell.tsx` |
| تصحيح نسب الحافظ الغلط | وقف تخمين الحافظ من الموزّع؛ مسح أحداث «من سجل الأوردر»؛ تفريغ confirmedByAgentId المخمّن؛ صلاحية تعرض حفظ حقيقي فقط | `order-activity.ts`, `agents.ts`, `cs-queue-client.tsx` |
| منزل→CS + صلاحية | تاب إعادة توزيع منزل لخدمة عملاء بفلاتر؛ جدول `CsOrderActivityEvent`؛ شارة صلاحية صفراء وبوباپ قصة حياة؛ التعديل يحدّث اسم الحافظ | `assignments.ts`, `order-activity.ts`, `order-salahia.tsx`, `assign-client.tsx`, `confirmations.ts` |
| كل محفوظ يظهر اسم الحافظ | backfill `confirmedByAgentId` من الموزّع لكل CONFIRMED فاضي؛ الحفظ يملأ الفاضي؛ العرض يقع على الموزّع لو لزم بدون شرطه | `agents.ts`, `confirmations.ts`, `cs-queue-client.tsx` |
| حفظه تأكيدات منزل يثبت | إخفاء «حفظه» لو مفيش اسم؛ التوزيع ما يلمسش `confirmedByAgentId`؛ backfill لأوردرات منزل قديمة لسه على وكيل home_confirm | `cs-queue-client.tsx`, `assignments.ts`, `agents.ts` |
| اسم الحافظ + منع إعادة التوزيع | جنب وقت الحفظ يظهر «حفظه» دائمًا؛ التوزيع ما يكتبش فوق وكيل موجود ويرجع رسالة مدى موزّع قبل كده | `cs-queue-client.tsx`, `assignments.ts`, `assign-client.tsx`, `home-confirm.ts` |
| اختيار أصناف الأوردر قبل الفحص | لو مفيش + وفيه بنود لقطة: شاشة اختَر الصنف؛ الربط يتعمل مع أول تصنيف | `maintenance-returns.ts`, `maintenance-client.tsx`, `custom-return-product-id.ts` |
| إسناد محفوظ + من حفظ | توزيع المدى/القواعد لا يلمس CONFIRMED؛ عمود `confirmedByAgentId` وعرض «حفظه» على كارت القائمة | `assignments.ts`, `confirmations.ts`, `agents.ts`, `cs-queue-client.tsx`, schema |
| ثبات صفحة قائمة الأوردرات | بعد «التالي» اختيار شركة الشحن لا يعيد الصفحة 1؛ إزالة `router.refresh` بعد الحفظ ومنع `initialItems` من مسح الصفحة الحالية | `cs-queue-client.tsx` |
| فحص وتصنيف لكل صنف | عند ربط أصناف: اختيار صنف ثم فحصه مستقلًا (سليم/معيب، جديد/مستخدم، رف/صيانة)؛ فني/استلام/رف يعملون على أصناف الصيانة فقط؛ `CsBostaReturnReview` ملخص مجمع | `bosta-return-product.ts`, `bosta-return-review.ts`, `bosta-return-lifecycle.ts`, `maintenance-client.tsx`, `maintenance-panels.tsx` |
| منتج حر في فحص المرتجع | لو المنتج مش على الموقع: الموظف يكتب الاسم/الموديل ويحفظه في `CsBostaReturnProduct` بمعرّف سالب | `bosta-return-product.ts`, `maintenance-client.tsx`, `returns/product/route.ts` |
| دروب داون تقارير CS | زر تقارير يفتح قائمة بكل التقارير كروابط لأماكنها الحالية + فهرس في `/cs/reports`؛ بدون نقل التقارير | `reports-catalog.ts`, `cs-shell.tsx`, `reports-hub.tsx` |
| مسار داخل فحص المرتجع | عمود «مسار» في جدول فحص المرتجع + خط زمني داخل نافذة الفحص لكل رفض/استبدال/استرجاع | `maintenance-client.tsx`, `return-track-line.tsx` |
| مسار المرتجع لكل استرجاع/استبدال | المسار يظهر لأبناء return/exchange (بوسطة/تميمة/مندوب) حتى قبل Capture، وعلى الأب لو له أبناء مرتجعة؛ البيع العادي يخفي البلوك | `return-track.ts`, `return-track-line.tsx`, `call-sheet.tsx`, `orders/[id]/page.tsx` |
| عائد من الصيانة + تراك لاين المرتجعات | تبويب «عائد من الصيانة» (بانتظار استلام / رف فرز أول / تم الاستلام)؛ خط زمني مشتق + جدول `CsReturnTrackEvent`؛ عرض على كارت الأوردر والصيانة؛ timestamps `inspectedAt`/`gradedAt`/`outletAt`/`scrapAt` | `return-track.ts`, `return-track-line.tsx`, `maintenance-panels.tsx`, `bosta-return-lifecycle.ts`, `bosta-return-review.ts` |
| سليم → رف أو صيانة | بعد سليم (جديد/مستخدم) في مرتجعات الشحن: اختيار «يعود إلى الرف» أو «إلى الصيانة»؛ الصيانة تدخل طابور فني الصيانة | `bosta-return-review.ts`, `maintenance-client.tsx`, `returns/route.ts` |
| تقرير تأكيدات منزل | تبويب تقارير → تأكيدات منزل (أدمن/مشرفة): لكل موظفة تاريخ التحويل + محوّل/مكلَّم + أعمدة محفوظ/ملغى/مؤجل/ملاحظات/ساعة الاتصال؛ ضغط اتصال يسجّل `startedAt` وتعيين home-confirm يكتب `assignedAt` | `home-confirm-report.ts`, `reports/*`, `call-sheet.tsx`, `home-confirm.ts` |
| فلتر أرامكس من تقرير المرتجعات | الغاء/لم يسجل بس لو `shippingCompany=sayed_temima`؛ استرجاع/استبدال بس لو الأب تميمة/عيد/مؤمن — أوردر اتنقل لأرامكس مش يظهر من لقطة التجميد القديمة | `temima-returns-report.ts` |
| تصفية بدون مؤجل + تقرير المرتجعات | شيل عمود/اختيار مؤجل من التصفية (postpone = لم يسجل)؛ تقرير قراءة فقط: الغاء تميمة + لم يسجل خميس/سبت سابق + لم يسجل أحد–أربعاء حالي + استرجاع/استبدال؛ عمود لكل حالة | `temima-settlement.ts`, `temima-returns-report.ts`, `temima-settlement-client.tsx`, `temima-returns-client.tsx`, `settlement-tabs.tsx` |
| إصلاح تجميد يوم تميمة ماضي | `ensureTemimaDayCutoff` ليوم ماضي يستخدم 23:59 مش ساعة الآن؛ استرجاع شيت 2026-11-05 من 5 إلى 37 | `temima-cutoff.ts`, `recover-temima-nov5.cjs` |
| مقارنة نزل المخزن واستلام بوسطة | جلب شحنات بوسطة بـ `pickedUpTime`؛ تقرير مطابق / عندنا فقط / بوسطة فقط على `/cs/bosta` | `bosta-client.ts`, `bosta-reconcile.ts`, `bosta-board-client.tsx` |
| إعادة طباعة شيت مخزن بوسطة | أدمن/مشرفة يعيدوا طباعة التقرير المطبوع؛ دفعات `reprint`؛ شريط أعداد نزل/طُبع/لم يطبع لليوم | `warehouse-sheet-print.ts`, `cs-queue-client.tsx`, `page.tsx` |
| ترتيب طباعة الشيتات تصاعدي | كل طباعة شيت/طابور/متأخرة من CS تترتّب برقم الأوردر تصاعديًا (آخر صف = أكبر رقم)؛ بدون ترتيب بالمسلسل عند الطباعة | `cs-queue-client.tsx` |
| دفعات طباعة شيت مخزن بوسطة | الطباعة تطبع فقط الغير مطبوع حتى مع كل البوالص؛ جدول `CsWarehouseSheetPrintBatch`؛ رأس أول/ثاني مرة؛ ترتيب الصفوف برقم الأوردر تصاعدي | `warehouse-sheet-print.ts`, `cs-queue-client.tsx`, `agents.ts` |
| طباعة شيت سيد تعلّم التقرير | كل طباعة شيت تميمة تعلّم `warehouseSheetPrinted` لصفوف الشيت عشان فلتر لم يطبع التقرير يشتغل لسيد زي بوسطة | `temima-sheet-edits.ts` |
| إصلاح كل البوالص للمخزن | backfill لـ `invoiceNumberAt` للفواتير القديمة؛ تطبيق فوري عند تغيير كل البوالص/لم يطبع التقرير في وضع المخزن | `agents.ts`, `cs-queue-client.tsx` |
| فلتر مخزن كل البوالص | مع نزل للمخزن: كل البوالص = كل فاتورة في التاريخ (طُبع ولم يطبع)؛ لم يطبع التقرير فقط؛ إخفاء لم تُطبع البوليصة | `cs-queue-client.tsx` |
| إصلاح سقوط /cs أعمدة ناقصة | ALTER أخف لـ `warehouseSheetPrinted`/`invoiceNumberAt` مع تحقق من information_schema وصفّر كاش الميجريشن؛ retry عند P2022 | `agents.ts`, `confirmations.ts` |
| تاريخ فاتورة + لم يطبع التقرير | فلتر نزل للمخزن يعتمد `invoiceNumberAt`؛ خيار «لم يطبع التقرير»؛ طباعة شيت بوسطة تعلّم `warehouseSheetPrinted` | `confirmations.ts`, `cs-queue-client.tsx`, `warehouse-sheet-print/route.ts`, `schema.prisma`, `agents.ts` |
| شيت مخزن بوسطة من الفاتورة | فلتر «نزل إلى المخزن» = فيه رقم فاتورة؛ مع شحن بوسطة الطباعة تطلع شيت مخزن بوسطة؛ كتابة الفاتورة من `/cs` للمشرف/أدمن/حسابات؛ من غير لمس تسليم الشحن | `cs-queue-client.tsx`, `confirmations.ts`, `orders/route.ts`, `cs/page.tsx` |
| تكتين تمسح اختيار تميمة | تكتين على تم بنجاح أو الغاء بتمسح العلامة من السيرفر (لم يسجل) لحد اختيار جديد؛ الريفرش بيفضل فاضية | `temima-settlement.ts`, `courier-dispatch/route.ts`, `cs-queue-client.tsx`, `couriers-client.tsx` |
| تكتين تعديل بدون قفل | سيد والأدمن يعدلوا تم بنجاح↔الغاء بتكتين حتى لو الأسبوع مقفول؛ قفل الشيت من أسابيع التصفية العادية فقط مش أيام الترحيل | `cs-queue-client.tsx`, `couriers-client.tsx`, `temima-settlement.ts`, `courier-dispatch/route.ts` |
| تكتين لإعادة اختيار تميمة | بعد تم بنجاح أو الغاء: ضغطتين على نفس الزر ترجّع الاختيارين من غير دبل كليك المتصفح | `cs-queue-client.tsx`, `couriers-client.tsx` |
| أول ضغطة تم بنجاح/الغاء لسيد | الفاضي (لم يسجل) يتعلّم على أسبوع مقفول زي المؤجل؛ مفيش رجوع صامت وبتظهر «الأسبوع مقفل.» لو التعديل ممنوع | `temima-settlement.ts`, `cs-queue-client.tsx`, `couriers-client.tsx` |
| تعديل بيانات البوليصة من الاستقبال | كارت الاستبدال/الاسترجاع فيه خانات اسم وموبايل وعنوان ومحافظة ومنطقة؛ الحفظ يكتب اللقطة ثم يعدّل بوسطة لو فيه تراك أو ينشئ، وسوكانى تطبع من اللقطة | `fulfillment-panel.tsx`, `desk-client.tsx`, `bosta-waybill.ts`, `bosta/route.ts` |
| كاميرا أو جاليري في الاستقبال | صورة الفاتورة والمنتج: زر التقاط صورة وزر من المعرض بدل فتح الكاميرا مباشرة | `desk-client.tsx` |
| شارة حاول الدفع | أوردر أونلاين/فوري pending من غير تاريخ دفع يظهر «حاول الدفع» بخلفية حمراء بدل «مدفوع» الخضراء في الطابور وكارت المكالمة وتأكيدات المنزل | `order-window.ts`, `cs-queue-client.tsx`, `call-sheet.tsx` |
| توزيع تلقائي لتأكيدات المنزل | أوردر الموقع الجديد من مزامنة Woo يدخل الراوند روبن؛ صرف غير المعيّن الجوه الشيفت بعد المزامنة وحفظ الساعات؛ شارة الشيفت من الساعات الظاهرة قبل الحفظ | `home-confirm.ts`, `confirmations.ts`, `assign-client.tsx` |
| بيانات مكالمة تأكيدات منزل | قبل الملاحظات: الاسم والعنوان والمحافظة والمنطقة والعلامات والتليفون وطريقة الدفع وتراك بوسطة؛ دبل كليك في الملاحظات يكتب الرقم التالي | `call-sheet.tsx`, `confirmations.ts` |
| صلاحية تأكيدات منزل | دور `home_confirm` من المستخدمون؛ المشرف يحدد المتاحات وساعات القاهرة؛ أوردرات الموقع تتوزع راوند روبن؛ الموظفة تؤكد/تؤجل/تلغي مع ملاحظات من غير طباعة ولا ديبوزت ولا خصم ولا شحن | `agents.ts`, `home-confirm.ts`, `assign-client.tsx`, `call-sheet.tsx` |
| تكت الاستقبال على مرتجعات الصيانة | حفظ الاسترجاع/الاستبدال من الكارت يربط التكت بالابن؛ الشارة الحمراء تطابق الأب وآخر 10 أرقام؛ البوباب يعرض الشكوى وطلب العميل وقرار موظف الاستقبال | `fulfillment-return.ts`, `sc-return-tickets.ts`, `maintenance-returns.ts`, `maintenance-client.tsx` |
| بوليصة بوسطة من كارت الاستقبال | إنشاء وطباعة على الابن ينشئ بوليصة بوسطة لو التراك ناقص؛ رسالة لو مفيش أوردر أو محافظة؛ نص استرجاع 25 واستبدال 30 | `fulfillment-panel.tsx` |
| بحث الموبايل يرجّع تسجيل الاستقبال | طلب نفس الرقم بيفتح آخر تكت ويملأ الشكوى وطلب العميل واقتراح الموظف | `desk-client.tsx` |
| تسجيل الاستقبال ما يتمسحش | بعد الحفظ شكوى العميل وطلبه واقتراح الموظف يفضلوا في نفس الخانات؛ تكت جديد بس هو اللي يفضي | `desk-client.tsx` |
| إضافة أوردر لشيت تميمة مقفول قبله | زر إضافة على شيت اليوم ينقل الأوردر من شيت يوم مقفول بدل ما يرفضه | `temima-sheet-edits.ts` |
| استرجاع الاستقبال يطبع والتكت ثابت | تراك سوكانى بقى R2/X2 مش يتكرر على R1؛ الاسترجاع من الكارت يفتح الطباعة؛ الشكوى وطلب العميل وقرار الموظف يفضلوا بعد الحفظ | `sokany-waybill.ts`, `fulfillment-panel.tsx`, `desk-client.tsx`, `fulfillment-return.ts` |
| بوسطة من الاستقبال والتكت ثابت | كارت الشمال فيه بوسطة جنب تميمة/عيد/مؤمن؛ بوسطة تطبع بوليصة بوسطة وسيد/مندوب سوكانى؛ تكت الاستقبال يفضل بعد الحفظ ويظهر لموظف المرتجعات بالموبايل | `desk-client.tsx`, `fulfillment-panel.tsx`, `fulfillment/route.ts`, `sc-return-tickets.ts` |
| استقبال 50/50 مع كارت الأوردر | صفحة الاستقبال اتنصّت: يسار التكت والبحث، يمين نفس كارت الاستبدال/الاسترجاع وطباعة البوليصة من صفحة الأوردر | `fulfillment-panel.tsx`, `desk-client.tsx`, `call-sheet.tsx` |
| علامة تكت على المرتجعات | مرتجع بوسطة/تميمة/مندوب المطابق لتكت استقبال يظهر شارة حمراء «تكت» تفتح الشكوى كاملة من غير ما تغيّر فحص المخزن | `sc-return-tickets.ts`, `maintenance-returns.ts`, `maintenance-client.tsx` |
| بحث بوسطة في الاستقبال | بحث الموبايل يجيب شحنات بوسطة (توصيل/استرجاع) بتاريخها ويملأ الاسم والعنوان في الفورم من الموقع أو التأكيد أو بوسطة | `bosta-client.ts`, `sc-intake-history.ts`, `desk-client.tsx` |
| استقبال صيانة مرحلة 1 | بحث الموبايل يجيب أوردرات الموقع وشحنات بوسطة/تميمة/مندوب؛ تكت شكوى وطلب واقتراح وقرار؛ بعد الموافقة بوليصة بوسطة أو سوكانى | `sc-intake.ts`, `sc-intake-history.ts`, `desk-client.tsx`, `fulfillment-return.ts` |
| تعديل تم بنجاح والغاء | دبل كليك لسيد أو الأدمن يفتح الزرين كأن مفيش اختيار؛ التحويل بين تم بنجاح والغاء على أسبوع مفتوح؛ الأسبوع المقفول لسيد مقفول | `cs-queue-client.tsx`, `couriers-client.tsx`, `temima-settlement.ts` |
| إخفاء مؤجل من واجهة سيد | زر وتبويب مؤجل اتشالوا من شيت تميمة وتعليم سيد الرسمي؛ يظهر تم بنجاح أو الغاء فقط؛ المتأخرة لسه بتكتب مؤجل للأوردرات القديمة؛ التصفية والحسابات من غير تغيير | `cs-queue-client.tsx`, `couriers-client.tsx` |
| المتأخرة فور القفل | اتشال انتظار 65 ساعة؛ مؤجل ولم يسجل على شيت مقفول يظهروا فورًا في أوردرات متأخرة في التسليم مع طباعة خاصة من غير قفل اليوم | `temima-late.ts`, `cs-queue-client.tsx` |
| استقبال المركز | عميل حضوري: ملف بالهاتف، منتج سوكاني، صور فاتورة/منتج، تقييم فني، استلام، استرجاع/استبدال بموافقة مدير المراكز | `sc-intake.ts`, `cs/centers/desk` |
| مراكز الصيانة | تاب مراكز الصيانة لمدير المراكز والأدمن: مراكز وهرم وظيفي حر وموظفين بصلاحيات الوظيفة ويوزرنيم؛ المرتجعات لاحقًا | `sc-centers.ts`, `cs/centers`, `agents.ts` |
| شيت سيد: لم يسجل ومؤجل | تبويبان على شيت تميمة؛ دبل كليك للمؤجل يرجع الثلاث حالات؛ تم بنجاح ينزل على يوم الشيت الأصلي حتى لو مقفول؛ اتشال سكان الاستلام ودروب المندوب وطباعة المندوب والمزامنة من صفحة المشرف | `cs-queue-client.tsx`, `temima-settlement.ts`, `cs-shell.tsx` |
| تصفية تقع على carryKey | جدول الأسبوع كان من غير عمود carryKey فطلب التصفية كان بيفشل فاضي؛ العمود اتضاف ومسار التأكد بقى يضيفه حتى لو الجداول جاهزة، والواجهة تعرض التحميل/الخطأ بدل جدول فاضي | `agents.ts`, `temima-settlement.ts`, `temima-settlement-client.tsx`, `route.ts` |
| شيت التصفية من التجميد | التصفية بتقرا أوردرات شيت اليوم المتجمّد مع الحي وسطور الأسبوع، من غير تجميد جديد؛ حساب الأحد–سبت من تاريخ التقويم | `temima-settlement.ts`, `temima-sheet-edits.ts` |
| إلغاء قفل التصفية | كل أسابيع تميمة المقفلة تتفتح تاني؛ الجدول يجيب الأوردرات الحية من غير freeze ومن غير تخطي المحصّل | `temima-settlement.ts`, `temima-sheet-edits.ts` |
| جدول التصفية من الشيت الحي | تصفية تميمة بتجيب أوردرات الحفظ/التسليم داخل من/إلى مع freeze وسطور الأسبوع، من غير تجميد عند القراءة ومن غير رمي الصف | `temima-settlement.ts`, `temima-sheet-edits.ts` |
| فتح تصفية 24 أكتوبر | فتح شيتات التصفية رجع لأحد–سبت ومسار الشيت الحي، من غير قفل أسابيع تلقائي؛ شكل من/إلى فقط زي صناديق الأوردرات | `temima-settlement.ts`, `temima-settlement-client.tsx` |
| شيتات أي أسبوع في التصفية | أي من/إلى يجيب سطور الأسبوع المتداخل (المقفول والمفتوح) مع شيت اليوم، من غير رمي الصف لو يوم الشيت ناقص | `temima-settlement.ts`, `temima-settlement-client.tsx` |
| شيتات التصفية حسب اليوم | تصفية تميمة بتجيب نفس أوردرات شيت اليوم في الطابور لأي من/إلى، وتركب عليها حالة التحصيل؛ لقطة الأسبوع المقفول مش مصدر الصفوف | `temima-settlement.ts` |
| تصفية من يوم ليوم زي صورة الأوردرات | حقول من/إلى بنفس شكل شيت الأوردرات والتاريخ يثبت فورًا؛ البحث من يوم ليوم من غير قصّ على سبت الأسبوع؛ قفل الأسبوع لما المستخدم يختار الأحد-السبت بنفسه | `temima-settlement-client.tsx`, `temima-settlement.ts` |
| تاريخ التصفية زي الأوردرات | حقول من/إلى وتاريخ قفل الشهر في تصفية تميمة بنفس صندوق شيت الأوردرات: `type=date` native، كتابة الأرقام والبحث زي الأوردرات، والتقويم يفتح من أي نقطة في الصندوق | `temima-settlement-client.tsx` |
| مؤجل سابق أول بأول + تواريخ + كروت | تعليم تم بنجاح/رفض للمؤجل السابق ينقله فورًا من خانة المؤجل إلى تم بنجاح وواجب التحصيل ويقفل الصف؛ شيت المؤجلات المحصّل يدخل قفل الشهر كيوم عادي؛ التواريخ ظاهرة يوم-شهر-سنة والكالندر يفتح من أي نقطة في البوكس؛ كروت صفحة الأوردر تتضغط من أي مساحة | `temima-settlement.ts`, `date-field.tsx`, `call-sheet.tsx`, `order-window.ts` |
| الفاضي مؤجل ولم يسجل | أوردر من غير تم بنجاح/رفض يدخل حساب المؤجل في التصفية؛ البيان والمتأخرة تكتب «لم يسجل» | `temima-settlement-client.tsx`, `temima-late.ts`, `cs-queue-client.tsx` |
| عنوان شيت المؤجلات المرحلة | بلوك «بدون يوم شيت» بقى شيت مؤجلات مرحلة من أسبوع كذا إلى كذا في التصفية والطباعة | `temima-settlement.ts`, `temima-settlement-client.tsx` |
| شيت المؤجلات في التصفية فقط | تبويب المؤجلات اتشال من شيت سيد؛ يظهر في تصفية تميمة بعنوان «شيت مؤجلات مرحلة من أسبوع كذا إلى كذا»؛ أسابيع 27-9 حتى 24-10 تتقفل تلقائي والفاضي يبقى مؤجل؛ الأسبوع الحالي يتقفل يدوي | `temima-settlement.ts`, `temima-settlement-client.tsx`, `cs-queue-client.tsx` |
| الظهور بعد حفظ صفحة الأوردر | شيت سيد وحساب المندوب ما يدخلوش من تخصيص مندوب أو ختم شركة الشحن؛ الدخول بعد الحفظ النهائي فقط، وإعادة الحفظ بعد التحويل لتميمة تفتح يوم الحفظ الجديد | `temima-sheet.ts`, `courier-dispatch.ts`, `temima-sheet-edits.ts`, `confirmations.ts` |
| قفل أسبوع تميمة وترحيل المؤجل | الفاضي عند القفل يبقى مؤجل ويترحل؛ شيت «مؤجلات مرحلة» للشغل بعد القفل؛ بيان مرفوض للمخزن؛ يوم الشيت الأصلي مجمّد | `temima-settlement.ts`, `cs-queue-client.tsx`, `temima-settlement-client.tsx` |
| تحصيل بوليصة سوكاني | الديبوزت المعتمد والمدفوع فوري ينقصوا مبلغ التحصيل؛ المدفوع كامل يظهر «لا يوجد تحصيل» | `sokany-waybill.ts`, `sticker.tsx` |
| ساعة المتأخرة من يوم الشيت | 65 ساعة بتتحسب من منتصف ليل يوم الشيت مش من وقت زر القفل؛ تم بنجاح والمرفوض يتشالوا | `temima-late.ts` |
| المتأخرة من 27 سبتمبر | تقرير المتأخرة يبدأ من يوم شيت 27-9-2026؛ الأيام التجريبية قبل كده تتشال؛ تم بنجاح والمرفوض/الغاء يخرجوا | `temima-late.ts` |
| شيل المسلَّم من المتأخرة | تم بنجاح والغاء (من الشيت أو تصفية تميمة) يخرجوا من تبويب المتأخرة حتى لو بعد 65 ساعة؛ يبقى الفاضي والمؤجل | `temima-late.ts` |
| فلتر تاريخ المتأخرة | أيام القفل أزرار بعدد كل يوم من غير قائمة المتصفح؛ تاريخ القفل في الجدول هو يوم الشيت نفسه | `cs-queue-client.tsx` |
| أوردرات تميمة المتأخرة | بعد قفل الشيت بـ 65 ساعة، الأوردر الفاضي أو المؤجل يظهر في تبويب «أوردرات متأخرة في التسليم» للمشرفة والأدمن وسيد، مع شارة حمراء على الصف؛ تم بنجاح والغاء يخرجوا؛ التجميد يعلّم مسلم لشركة الشحن | `temima-late.ts`, `temima-late/route.ts`, `temima-sheet-edits.ts`, `cs-queue-client.tsx` |
| قفل وتجميد سيد تميمة | زر قفل وتجميد يجهّز ساعة القطع لوحده زي الطباعة؛ اتشالت رسالة «جهّز اليوم الأول» | `temima-sheet-edits.ts` |
| مرتجعات المندوب + قيمة البوليصة | تحميل تبويب تميمة/عيد/مؤمن ما يقعش على backfill؛ إضافة/خصم صنف يحدّث wooTotal وwaybillTotal وCOD عند الموافقة وإعادة الطباعة (148345 وغيرها)؛ بادنج يمين أكبر في قالب سوكانى عشان البوردر | `bosta-return-capture.ts`, `order-item-adds.ts`, `sokany-waybill.ts`, `sticker.tsx` |
| مرتجعات المناديب في الصيانة | تم بنجاح لاسترجاع/استبدال تميمة وعيد ومؤمن يدخل الصيانة بنفس فحص بوسطة مع بقاء أجر 75؛ الغاء/رفض استلام يدخل كرفض استلام؛ تبويبات الفحص/الفني/الاستلام/الحسابات تشتغل على التبويب الحالي من غير مطالبة بوسطة | `bosta-return-capture.ts`, `maintenance-returns.ts`, `maintenance-client.tsx`, `temima-settlement.ts`, `mona-courier.ts`, `courier-dispatch.ts` |
| اسم البوليصة تحت شحن | الأدمن يعدّل الاسم الظاهر في هيدر بوليصة سوكانى من لوحة الشركات؛ شركات الشحن ولوحة بوسطة آخر قائمة تبويب شحن | `sokany-waybill.ts`, `carriers/route.ts`, `carriers-client.tsx`, `cs-shell.tsx` |
| بوليصة سوكانى لتميمة وعيد ومؤمن | أي أوردر تميمة/عيد/مؤمن (توصيل/استرجاع/استبدال) يطبع سوكانى 10×15 بتراك SK-TM\|EID\|MN؛ الكارت يعرض SK؛ رقم بوسطة القديم يظهر أرقام فقط تحت الفاتورة؛ البحث يلاقي الأبناء برقم الأصل وSK | `sokany-waybill.ts`, `fulfillment-return.ts`, `confirmations.ts`, `call-sheet.tsx`, `sticker.tsx` |
| اسم التاجر على بوليصة سوكانى | التاجر يظهر بالإنجليزي فقط (Sokany Elmaghraby) من غير الاسم العربي | `sokany-awb/sticker.tsx`, `sokany-waybill.ts` |
| حفظ فحص مرتجع الصيانة | زر «تم» يحفظ INSERT/UPDATE بسيط ويظهر سبب الخطأ بدل رسالة السيرفر العامة | `bosta-return-review.ts`, `maintenance/returns/route.ts`, `maintenance-client.tsx` |
| محافظة ووصف الشحنة | بنى/بني سويف تتطابق مع بوسطة؛ البوليصة تأخذ محافظة الكارت؛ وصف الشحنة يعرض الأصناف؛ تحديث البوليصة القديمة قبل الطباعة | `bosta-zones.ts`, `bosta-client.ts`, `bosta-waybill.ts`, `sokany-waybill.ts` |
| تنسيق بوليصة سوكانى | إطار كامل 10×15 مثل بوسطة، التراك تحت الباركود، لوجو سوكانى، خطوط داخل الفريم | `cs/print/sokany-awb`, `public/cs/sokany-awb-logo.png` |
| محافظة بوليصة CS | «نعم اعمل بوليصة» تاخد محافظة الموقع/الكارت وتطابق مدينة بوسطة الحقيقية من غير سقوط على القاهرة | `bosta-waybill.ts`, `bosta-client.ts`, `bosta-zones.ts` |
| طباعة شركة جديدة | أرامكس وأي شركة سوكانى تطبع من قالب سوكانى 10×15 بدل مسار بوسطة الفارغ | `call-sheet.tsx`, `sokany-waybill.ts` |
| منصة بوليصة سوكانى | جداول شركات/بوليصة داخلية + قالب 10×15 سم + تراك SK-CODE-رقم الأوردر؛ تميمة/عيد/مؤمن يفضلوا بوسطة | `sokany-waybill.ts`, `cs/carriers`, `cs/print/sokany-awb` |
| ظهور تميمة/عيد/مؤمن بعد الحفظ | اختيار الشركة من القائمة يخزّن النية فقط؛ الشيت يظهر الأوردر بعد الحفظ النهائي CONFIRMED | `confirmations.ts`, `mona-courier.ts`, `courier-dispatch.ts` |
| وصف وقيمة استرجاع/استبدال | وصف الشحنة: استرجاع/استبدال + خارج/راجع؛ قيمة المرتجع على COD لبوليصة نوع 25؛ دراسة بوليصة سوكانى الداخلية في الدليل | `fulfillment-waybill.ts`, `call-sheet.tsx`, `PROJECT_GUIDE.md` |
| محافظة الموقع أولاً | البوليصة وشاشة التأكيد تفضّل محافظة/منطقة Woo؛ الموظف وبوسطة ما يستبدلوش لقطة الموقع الصالحة | `bosta-waybill.ts`, `confirmations.ts`, `call-sheet.tsx` |
| بوليصة استرجاع/استبدال | استرجاع تميمة وعيد ومؤمن يتبعت لبوسطة نوع 25 وعنوانه استلام من العميل، والاستبدال نوع 30. وصف الشحنة فيه الأصناف، ومبلغ التحصيل هو اللي يتحصّل من العميل فقط | `fulfillment-waybill.ts`, `bosta-client.ts`, `bosta-waybill.ts` |
| استرجاع تميمة ينقص الحساب | استرجاع 2188 (أو أي مبلغ) يخصم من قيمة الشيت وتصفية تميمة/عيد/مؤمن لأن المندوب يدفع للعميل | `order-window.ts`, `temima-settlement.ts`, `cs-queue-client.tsx`, `temima-settlement-client.tsx` |
| مطابقة محافظة بوسطة | قبول القاهره/الجيزه وتطبيع ة↔ه حتى إنشاء البوليصة ما يفشلش على اختلاف الكتابة | `bosta-zones.ts` |
| استبدال لا يلمس الأصل | حذف 147862-X1 الفاشل؛ مسار الاستبدال يقرأ الأصل فقط + ضمان عدم تغييره؛ نص UI يوضح ذلك | `fulfillment-return.ts`, `cleanup-failed-fulfillment-147862.cjs` |
| استبدال: بوليصة بوسطة + حساب مندوب | حفظ يطبع بوسطة مع الإبقاء على تميمة/عيد/مؤمن؛ قيمة تحصيل أو رد فرق (−) في اللقطة/الملاحظات | `fulfillment-return.ts`, `bosta-waybill.ts`, `call-sheet.tsx` |
| حد الطلب تقرير فقط | إيقاف إشعارات/واتساب حد المخزون من جرس CS؛ الحد يظهر في تقرير الطلب والتحويلات فقط | `stock-alerts.ts`, `api/cs/notifications` |
| إصلاح ديبوزت ومرتجعات الصيانة | إرجاع أعمدة Mona وجداول المرتجعات للسكيمة؛ try/catch + رسائل أوضح لموافقة الديبوزت وتحميل المرتجعات | `schema.prisma`, `deposit-approvals.ts`, `maintenance/returns/route.ts` |
| استبدال/استرجاع تميمة وعيد ومؤمن | من صفحة الأوردر: إنشاء ابن + بوليصة بوسطة للطباعة؛ يظهر بالبحث بالتليفون؛ رسوم 75 عند تم بنجاح | `fulfillment-return.ts`, `fulfillment/route.ts`, `call-sheet.tsx`, `mona-courier.ts` |
| حد طلب افتراضي 10 | منتجات بدون `low_stock_amount` في Woo تظهر حد طلب 10 في التحويلات والتنبيهات؛ الموظف يقدر يعدّل ويحفظ | `reorder-report.ts` |
| مزامنة خصم/ديبوزت لكل الأسطح | بعد الموافقة نفس الإجمالي/الصافي يظهر في تميمة وعيد ومؤمن والطابور عبر waybillTotal وsheetCollectedSplit | `order-window.ts`, `temima-settlement.ts`, `mona-courier.ts`, `courier-dispatch.ts`, `cs-queue-client.tsx` |
| موافقة ديبوزت/خصم مرة واحدة | رفض إعادة الطلب وهو pending؛ شيل «إعادة إرسال» للخصم؛ الزر «بانتظار الرد…» مثل الديبوزت | `deposit-approvals.ts`, `discount-approvals.ts`, `call-sheet.tsx` |
| إشعارات خصم لجرس أدمن CS | `/api/cs/notifications` يرجع `pendingDiscounts`؛ قرار موافقة/رفض من `/api/cs/discount-approvals/[id]`؛ جرس `cs-shell` يعرض ويصوّت؛ نص «إعادة إرسال» مختصر في call-sheet | `notifications/route.ts`, `discount-approvals/[id]/route.ts`, `cs-shell.tsx`, `call-sheet.tsx` |
| دورة صيانة مرتجعات كاملة | تقرير تسليم بتوقيع + ملاحظة + تواريخ فتح/تسليم؛ فني (فرز أول/ثاني/هالك)؛ استلام وفروقات؛ حسابات (صلاحية حسابات) تطبع قوائم ERP لأوتليت/هالك | `bosta-return-lifecycle.ts`, `bosta-return-review.ts`, `maintenance-client.tsx`, `maintenance-panels.tsx`, `agents.ts` |
| دمج حسابات الصيانة | تبويب حسابات الصيانة ضمن صلاحية حسابات؛ إلغاء دور maintenance_accounting المستقل | `agents.ts`, `cs-shell.tsx`, `users-client.tsx`, `maintenance/page.tsx` |
| حفظ بوسطة بدون شرط الطباعة | الحفظ النهائي يقبل بدون طباعة عشان العنوان ينزل على بوسطة؛ الطباعة بعد الحفظ؛ كارت الخصم على الأوردر المحفوظ بموافقة أدمن | `call-sheet.tsx`, `confirmations.ts` |
| إنشاء بوليصة عند الطباعة | لو مفيش بوليصة بوسطة يظهر بوباب نعم/لا؛ نعم ينشئ ويربط ويطبع من نفس الأوردر | `bosta-waybill.ts`, `bosta/route.ts`, `bosta-awb/route.ts`, `call-sheet.tsx` |
| فك تعليق موافقة الخصم | إعادة إرسال/إلغاء طلب الخصم للموظفة؛ مسح pending مع لم يرد؛ جرس الأدمن ينبّه ويعرض طلبات الخصم | `discount-approvals.ts`, `call-sheet.tsx`, `confirmations.ts`, `order-notification-bar.tsx` |
| قفل شيت سيد بعد الطباعة | تجميد عند ≥4 نسخ من خانة التطبيق أو 4 ضغطات؛ طباعة المندوب تسجّل العدّاد؛ توضيح إن نسخ حوار الطابعة مش بتتحسب | `temima-sheet-edits.ts`, `cs-queue-client.tsx` |
| مزامنة خصم/ديبوزت مع بوسطة | موافقة الخصم أو الديبوزت تحدّث waybillTotal وتدفع COD لبوسطة فورًا وتعيد تفعيل طباعة البوليصة | `bosta-waybill.ts`, `deposit-approvals.ts`, `discount-approvals.ts`, `confirmations.ts` |
| قفل حالات مشرف تميمة + مؤجلات سابقة | تم بنجاح/الغاء متقفلين للمشرف (مؤجل فقط يتعدّل)؛ تحصيل المؤجل بعد قفل الأسبوع يدخل أسبوع اليوم تحت بند مؤجلات سابقة مع أرقام الأوردرات | `temima-settlement.ts`, `cs-queue-client.tsx`, `couriers-client.tsx`, `temima-settlement-client.tsx` |
| شيت مرتجعات بوسطة — مدى + سحب تلقائي | الافتراضي آخر 7 أيام (إمبارح ميبقاش يختفي)؛ فتح الصفحة يسحب متجه إليك تلقائيًا؛ رسالة فاضية توضّح توسيع التاريخ | `maintenance-returns.ts`, `maintenance-client.tsx` |
| مرتجعات بوسطة طول اليوم | سحب متجه إليك كل ساعة من الصبح من غير مسح التاريخي؛ فحص جديد/مستخدم حصري؛ فلتر وجهة واستخدام وطباعة حسب الفلتر | `bosta-return-capture.ts`, `bosta-return-review.ts`, `maintenance-client.tsx`, `vercel.json` |
| مزامنة البوليصة + عيد/مؤمن | تعديل العنوان/السعر يتحدّث في `customerSnapshot` وبوليصة بوسطة؛ عيد ومؤمن شركات شحن تحت بوسطة/تميمة مع تعيين `monaCourierId` وفلتر | `confirmations.ts`, `checklist.ts`, `cs-queue-client.tsx`, `mona-courier.ts`, `bosta-waybill.ts` |
| قفل الشيت بالطباعة | طباعة شيت سيد بأربع أو خمس نسخ تقفل اليوم، واليوم المقفول خلفيته حمراء والأدمن بس يفتحه | `cs-queue-client.tsx`, `temima-sheet-edits.ts`, `temima-sheet-freeze.ts`, `temima-cutoff.ts` |
| شارة تجميد الشيت | بعد القفل تظهر «تجميد الشيت» بخلفية حمراء فوراً (تحديث frozenDays + شارة في العنوان وصندوق القفل) | `cs-queue-client.tsx` |
| قفل وتجميد رمادي | زر «قفل وتجميد» يبقى بنفس الاسم: برتقالي مفتوح، رمادي مجمّد ومعطّل لغير الأدمن. طباعة 4 أو 5 نسخ تقفل اليوم وتحوّل الزر رمادي | `cs-queue-client.tsx` |
| قفل شيت بالطباعة لمشرف المخزن | لأي يوم (ماضي أو جاي): مشرف المخزن يطبع ويقفل؛ 4/5 نسخ أو 4 طباعات تقفل وتجمّد والزر رمادي. الأيام السابقة اتجمّدت بـ `backfill-temima-freeze-day.cjs --all-past` | `temima-sheet-edits.ts`, `temima-sheet-freeze.ts`, `temima/page.tsx` |
| تبويب الصيانة | صلاحية الصيانة وتبويب علوي. المرتجعات: بوسطة اللي رجعت للراسل النهاردة، وسيد تميمة اللي اتعلم عليها الغاء في شيت اليوم | `agents.ts`, `cs-shell.tsx`, `maintenance-returns.ts`, `cs/maintenance` |
| بحث المرتجعات | من وإلى على بوسطة وسيد وعيد ومؤمن، وبحث برقم الأوردر أو التليفون أو أي بيان في الأوردر | `maintenance-returns.ts`, `bosta-client.ts`, `maintenance-client.tsx` |
| حفظ مرتجعات بوسطة | نسخة من قائمة متجه إليك تتخزن يوميًا بين 12 و 2، وفلتر رفض الاستلام والاسترجاع والاستبدال، وتبويب واحد ظاهر | `bosta-return-capture.ts`, `capture-bosta-returns`, `maintenance-client.tsx` |
| متجه إليك فقط | الحفظ يسحب كود بوسطة `41:R,C,E,S,PC`، ومش كارت مرتجعاتك العائدة. نسخة النهاردة بتتشال منها البوالص الزيادة | `bosta-client.ts`, `bosta-return-capture.ts` |
| فحص مرتجعات بوسطة | الشيت يتطبع مجمّع حسب التصنيف، والضغط على الأوردر يفتح كروت سليم أو تالف وتتحفظ النتيجة على البوليصة | `maintenance-client.tsx`, `bosta-return-review.ts` |
| منتج مرتجع بوسطة | الموظف يبحث بالاسم أو الموديل ويربط المنتج المستلم بالبوليصة، من غير ما يتغير الأوردر | `bosta-return-product.ts`, `maintenance-client.tsx` |
| منتجات متعددة للمرتجع | + و− على عمود المنتج، وأكتر من منتج على نفس بوليصة بوسطة | `bosta-return-product.ts`, `maintenance-client.tsx` |
| لوحة بوسطة السريعة | رقابة فقط؛ الحفظ من داخل صفحة الأوردر؛ بوسطة بدون شرط تعليم كل كروت التشيكليست (تميمة تفضل كاملة) | `checklist.ts`, `bosta-board.ts`, `cs/bosta` |
| تليفون إضافي + خصم بموافقة | زر + على التليفون الأساسي لبوسطة؛ كارت خصم اختياري بموافقة أدمن يحدّث COD البوليصة | `call-sheet.tsx`, `discount-approvals.ts`, `bosta-waybill.ts` |
| أعمدة خصم بدون db push | `node scripts/ensure-discount-columns.cjs` يضيف ALTER فقط (من غير `--accept-data-loss`) | `ensure-discount-columns.cjs`, `agents.ts` |
| مندوب مونى — يوم فقط | أوردرات اليوم افتراضياً + تاريخ اختيارى ليوم سابق (من غير حفظ دائم) | `mona-courier.ts`, `mona-client.tsx` |
| شيل أوردر المندوب | الأدمن يشيل أوردر نزل بالغلط من شيت عيد أو مؤمن، من غير ما يدخل طابور المؤجل | `mona-courier.ts`, `mona-client.tsx` |
| حفظ شيت التحويل | تحويل المخازن يتحفظ كله من زر فوق الجدول وتحته، من غير زر حفظ قدام كل صنف | `transfers-client.tsx`, `warehouse-sheets.ts`, `stock/route.ts`, `warehouses/route.ts` |
| ديبوزت بعد الحفظ | الموظفة تعدّل الديبوزت وتطلب الموافقة بعد الحفظ، وكارت الأوردر يكتب مدفوع جزئي أو مدفوع بالكامل، وشحنة بوسطة تطلع للمكان الفاضي | `call-sheet.tsx`, `confirmations.ts`, `cs-queue-client.tsx` |
| كارت ديبوزت صغير | كارت الديبوزت قد الكروت اللي جنبه، وسهم يفتحه نافذة على الشاشة وسهم يرجّعه، وعلى الأوردر يتكتب مدفوع مقدم أو مدفوع بالكامل | `call-sheet.tsx` |
| ديبوزت لكل الأوردر | كارت الديبوزت يظهر لكل الأوردرات، والحفظ النهائي يتوقف لو فيه ديبوزت غير موافق عليه، وكروت البيانات بعد الحفظ للاطلاع والموظف والأدمن يعدلها | `call-sheet.tsx`, `confirmations.ts` |
| بضاعة بعد الرفض | إجمالي قيمة البضاعة وتقرير الفترة يطرحان الديبوزت والرفض، والشحن والمحصلة يتعدلان والأدمن، والفاضي يتابع الحساب التلقائي | `mona-client.tsx`, `mona-courier.ts` |
| بضاعة بعد الديبوزت | إجمالي قيمة البضاعة وتقرير الفترة يطرحان الديبوزت، وعمود الفاتورة خانة فاضية بتتحفظ زي تميمة | `mona-client.tsx` |
| بحث حساب مؤمن | حساب المندوب يبحث برقم الأوردر والموبايل وباقي بيانات الأوردر، ويعرض رقم الفاتورة، ويفصل الأيام، والتاريخ يفتح تقويم زي الأوردرات | `mona-client.tsx`, `mona-courier.ts` |
| شحن علامة المندوب | إجمالي تكلفة الشحن 75 جنيه لكل أوردر المندوب علمه تم بنجاح و100 لو كبير، حتى لو قائمة الأدمن لسه لم تُعلَّم | `mona-client.tsx`, `mona-courier.ts` |
| علامة مندوب مؤمن | شيت الأدمن يعرض تحت الحالة شارة تم بنجاح أو الرفض أو التأجيل اللي علمها المندوب، والصافي يفضل على اختيار الأدمن | `mona-client.tsx` |
| ديبوزت مؤمن المدفوع | الأوردر المدفوع أونلاين في حساب المشرفة ينزل قيمته في الديبوزت والصافي صفر، من غير ما يتغير حساب اليوم المكتوب | `mona-courier.ts` |
| نقرتان لتعديل تميمة | النقر مرتين على الحالة الحالية يسأل «هل تريد التعديل؟» ثم يفتح الحالات الثلاث، وسيد تميمة يعدل ما دام الأسبوع مفتوحًا، والأدمن يعدل بعد القفل دون إعادة فتح الأسبوع | `temima-settlement.ts`, `cs-queue-client.tsx`, `couriers-client.tsx` |
| تعديل حالة تميمة | زر تعديل الحالة يفتح باقي الأزرار لحظة التغيير، وحساب المندوب يتعرض بيوم أو من-إلى واليوم المتبقي صفر شريطه أخضر | `cs-queue-client.tsx`, `couriers-client.tsx`, `mona-client.tsx` |
| حساب يومي مؤمن | كل مندوب مشرفة في صفحة، وحساب مستقل لكل يوم، وتقرير الفترة بسطر لكل يوم | `mona-courier.ts`, `mona-client.tsx`, `mona-accounts/` |
| حفظ تعليم مؤمن | مقارنة حالة الأوردر جوه استعلام الحفظ كانت بتتعارض مع ترميز القاعدة فالحفظ بيفشل والقائمة ترجع | `mona-courier.ts` |
| تثبيت تعليم مؤمن | تم بنجاح والرفض والمؤجل في شيت المندوب بتتحفظ، وتم بنجاح ينزل قيمة الشحنة ناقص الديبوزت في الصافي والمحصلة | `mona-courier.ts`, `mona-client.tsx` |
| توزيع حسب الشحن | المشرفة توزّع غير الموزّع لكل شركة من رقم أوردر، ولو «إلى» فاضي يتوزّع كل اللي بعده، أو من يوم ليوم | `assignments.ts`, `assignments/route.ts`, `assign-client.tsx` |
| تتبع بوسطة | صفحة الأوردر تعرض خط مراحل بوسطة تحت الفاتورة والكروت، والمرحلة الحالية من تتبع الشركة | `bosta-client.ts`, `bosta-waybill.ts`, `bosta-zones.ts`, `call-sheet.tsx` |
| سعر القلايات | سعر ووكومرس يظهر رقم صحيح، وبانر سكشن المنتجات يفضل جوه الصف، وقسم الشراء الجماعي متخفي مؤقتًا من الرئيسية | `woocommerce.ts`, `product-card.tsx`, `custom-product-section.tsx`, `product-row-scroller.tsx`, `page.tsx` |
| تثبيت كبير | خانة كبير في تصفية تميمة بتتحفظ من ضغطة واحدة، والعلامة تفضل بعد الحفظ | `temima-settlement-client.tsx` |
| حفظ شيتات المخازن | آخر شيتات الأونلاين والعاشر والمنزلي تتسجل وتتفتح لوحدها في تحويل المخازن لحد رفع مجموعة جديدة | `warehouse-sheets.ts`, `warehouses/route.ts`, `transfers-client.tsx` |
| خانة تحويل المخازن | كمية التحويل لأونلاين تتحفظ في الصف مع اختيار العاشر أو المنزلي، والموديل يحسم الاسم المتكرر، وتقرير طباعة للأصناف المكتوبة فقط | `warehouse-transfer-report.ts`, `warehouses/route.ts`, `transfers-client.tsx` |
| أعمدة المخازن | تحويل المخازن يعرض جدول المخزون، ويملأ مخزن أونلاين والعاشر والمنزلي من الرصيد الفعلي لما اسم الصنف يشبه اسم المنتج | `warehouse-transfer-report.ts`, `pdf-balance-grid.ts`, `warehouses/route.ts`, `transfers-client.tsx` |
| إيقاف جاري التقرير | زرار تقرير تحويل المخازن يرجع لو الطلب فشل، وبعد دقيقة يوقف الانتظار برسالة إن قراءة الشيت طولت | `transfers-client.tsx` |
| محاذاة PDF التحويل | شيت الأرصدة PDF يقرأ رمز الصنف والرصيد الفعلي من مكان العنوان على السطر، ويتجاهل عنوان من غير أصناف | `pdf-balance-grid.ts`, `warehouse-transfer-report.ts` |
| عناوين شيت التحويل | قراءة رمز الصنف والرصيد الفعلي من أي مكان في الملف، حتى لو العنوان بعد سطور المخزن أو متقسم على خانتين | `warehouse-transfer-report.ts`, `transfers-client.tsx` |
| مصفوفة تحويل المخازن | مقارنة التحويل تبدأ برمز الصنف في مخزن الأونلاين، وتعرض الرصيد الفعلي لكل مخزن لما الأونلاين يبلغ حد الطلب وفيه كمية في مخزن تاني | `warehouse-transfer-report.ts`, `transfers-client.tsx` |
| PDF تحويل المخازن | رفع أرصدة تحويل المخازن يقبل شيت PDF مُصدَّر جنب الإكسيل، وبيتقري منه نفس عمود الكود والرصيد | `pdf-balance-grid.ts`, `transfers/warehouses/route.ts`, `transfers-client.tsx` |
| إلغاء حد الأوردرين | مندوب المشرفة يستلم أي عدد أوردرات من غير شرط الأوردرين | `mona-courier.ts` |
| إلغاء تجهيز اليوم | شيل زرار تجهيز اليوم. قفل منتصف الليل اللي خبّى أوردرات 2026-10-06 اتمسح والشيت رجع مفتوح | `cs-queue-client.tsx`, `temima-cutoff.ts` |
| شحن اليوم ومسلسل الشيت | تصفية تميمة تعرض شحن اليوم والأسبوع والشهر (75 أو 100 للكبير وعلى تم بنجاح). مسلسل شيت سيد يتثبت بعد القفل على الشيت والكارت، والأدمن بس يقدر يغيّره | `temima-settlement-client.tsx`, `temima-sheet-freeze.ts`, `cs-queue-client.tsx` |
| كبير في تصفية تميمة | علامة كبير تتحفظ فوراً على سطر تم بنجاح في الأسبوع المفتوح، والضغط على الخلية يعلّم المربع | `temima-settlement-client.tsx`, `temima-settlement.ts` |
| حساب مناديب بالأيام | حساب مؤمن وعيد جدول تصفية تميمة: كل يوم لوحده، ونفس الأعمدة والصافي من تم بنجاح، والكبير 100 جنيه | `mona-client.tsx`, `mona-courier.ts` |
| منطقة فيرسل ستوكهولم | دوال التطبيق تشتغل من arn1 جنب قاعدة هوستنجر في ليتوانيا، من غير قاعدة جديدة ومن غير تغيير DATABASE_URL | `vercel.json` |
| تسريع فتح الصفحات | فحص جداول خدمة العملاء والثيم مرة واحدة لكل عملية، وكاش دقيقة للثيم والقائمة ووضع اللغة. شيت سيد وقائمة الأوردرات من غير بنود المكالمة، وتصفية الأسبوع باستعلام واحد، ومزامنة واحدة في نفس الوقت | `agents.ts`, `theme-settings.ts`, `middleware.ts`, `confirmations.ts`, `temima-sheet-edits.ts` |
| CS أوردر واحد في يوم واحد | أوردر اليوم المقفول يفضل فيه وما يظهرش في يوم تاني. اللي اتعدل النهاردة يرجع لليوم السابق، والحفظ الجاي يسأل: اليوم السابق أو اليوم الحالي | `temima-sheet-edits.ts`, `temima-sheet-freeze.ts`, `confirmations.ts`, `call-sheet.tsx` |
| CS قيمة شيت سيد بعد التعديل | بعد حفظ الإضافة أو الحذف أو الاستبدال في صفحة الأوردر، طباعة شيت سيد تعرض كمية كل صنف وعدد القطع والقيمة المعدلة من نفس لقطة البوليصة | `cs-queue-client.tsx` |
| CS اختيار المشرف على الكارت | أزرار الكارت تختفي حسب زر المشرف فقط. من غير ضغطه الثلاثة تفضل ظاهرة، وتعليم المندوب أو تم بنجاح القديم في التصفية ما يخفيهمش | `temima-settlement.ts`, `courier-dispatch.ts`, `agents.ts` |
| CS أزرار كارت المشرف | تم بنجاح يشيل الغاء ومؤجل من الكارت، والالغاء يشيل الاتنين التانيين، والمؤجل يسيبهم لحد التوزيع تاني. نفس القاعدة على الأيام السابقة | `cs-queue-client.tsx`, `couriers-client.tsx`, `temima-settlement.ts` |
| CS تحصيل من مشرف سيد | المطلوب تحصيله في الأسبوع المفتوح هو تم بنجاح من مشرف المناديب. المرتجع والمؤجل يتشالوا، وتعديل الحسابات يحفظ السطر المتغير فقط | `temima-settlement.ts`, `temima-settlement-client.tsx` |
| CS مسلسل التصفية وتعليم المشرف | مسلسل التصفية هو مسلسل شيت سيد في نفس اليوم. تعليم المندوب ملاحظة للمشرف، وتعليم المشرف هو اللي يدخل التصفية ودفتر عيد ومؤمن | `temima-settlement-client.tsx`, `courier-dispatch.ts`, `mona-courier.ts` |
| CS تعليم مشرف المناديب | مشرف مناديب سيد تميمة يعلّم من حسابه تم بنجاح أو مرتجع أو مؤجل، والحالة تنزل في تصفية الأسبوع المفتوح | `cs-queue-client.tsx`, `couriers-client.tsx`, `temima-settlement.ts` |
| CS أعمدة التصفية | قيمة الشحنات ثابتة زي شيت سيد، وبعدها الديبوزت والمؤجل والرفض والصافي. القفل يخزّن الصافي، والأسبوع المفتوح الأول من ٢٧ سبتمبر إلى ٣ أكتوبر | `temima-settlement-client.tsx`, `temima-settlement.ts` |
| CS إرجاع المؤجل | تأجيل المندوب يرجّع الأوردر للمشرف بلون برتقالي وعلامة مؤجل، ويتوزع على مندوب تاني | `courier-dispatch.ts`, `mona-courier.ts`, `couriers-client.tsx`, `mona-client.tsx` |
| CS بحث التصفية وقيمة الكنسل | بحث الأسبوع أو كل الأوردرات في تصفية تميمة. الأوردر الملغى في الأسبوع المفتوح ينزل بقيمته، والديبوزت أو فوري المدفوع ينزل في الديبوزت | `temima-settlement.ts`, `temima-settlement-client.tsx`, `order-window.ts` |
| CS حد اتصالات القاعدة | كل عملية Prisma باتصال واحد، والإشعارات كل دقيقة، والمزامنة كل 3 دقائق، عشان حد Hostinger ٥٠٠ اتصال في الساعة | `db.ts`, `cs-shell.tsx`, `cs-queue-client.tsx` |
| CS ديبوزت فوري وحد المندوب | فوري المعلق مش مدفوع، والأدمن يكتب ديبوزته في أسبوع التصفية المفتوح. مندوب المشرفة يستلم أوردرين فقط | `order-window.ts`, `temima-settlement.ts`, `mona-courier.ts` |
| CS تسليم الشحن من القائمة | خانة الموظف نصف العرض، وبينها وبين رقم الفاتورة تشيك تسليم للشحن للأدمن ومشرفة خدمة العملاء | `cs-queue-client.tsx`, `page.tsx`, `confirmations.ts` |
| CS زر البوليصة بعد الطباعة | بعد ما نافذة الطابعة تتفتح الزر يبقى «مطبوع» والحفظ النهائي يتفتح، من غير ما يفضل «جاري الطباعة» | `call-sheet.tsx` |
| CS محافظة من بوسطة | فتح أوردر بوسطة ينسخ منطقة بوسطة (المدينة والمنطقة) إلى خانة المحافظة | `bosta-client.ts`, `bosta-waybill.ts`, `call-sheet.tsx` |
| CS مقاس البوليصة | طباعة بوليصة بوسطة ستيكر على صفحة ١٠ سم × ١٥ سم | `bosta-client.ts` |
| CS ديبوزت التصفية | الديبوزت للمدفوع والمقدم الموافق عليه، والصافي والمستحق للي لسه هيتحصّل. المقدم غير الموافق عليه يفضل في الصافي | `order-window.ts`, `cs-queue-client.tsx`, `temima-settlement.ts` |
| CS طباعة محتوى البوليصة | نافذة الطباعة بتفتح ملف البوليصة نفسه بعد ما يظهر، مش صفحة الأوردر الفاضية | `call-sheet.tsx` |
| CS مساحة الفاتورة | الإجماليات نزلت تحت جزء فاضي أسفل الجدول، والأصناف الكتير تسكرول جوه الفاتورة، والبادنج واحد حوالين الفاتورة | `call-sheet.tsx` |
| CS ملف بوليصة بوسطة | طباعة البوليصة بتاخد ملف PDF من رد بوسطة مش رسالة النجاح، ونافذة طابعة الجهاز تتفتح على الملف نفسه | `bosta-client.ts`, `call-sheet.tsx` |
| CS فاتورة أقصر وطابعة الجهاز | الفاتورة على قد الجدول وبحث الصنف فوقه. طباعة البوليصة تفتح طابعة الجهاز، والحفظ يتسجل بعد إغلاق نافذة الطباعة | `call-sheet.tsx`, `bosta-awb/route.ts` |
| CS مسودة الصنف والطباعة | إضافة الصنف أو إلغاؤه مسودة لحد موافقة الأدمن، وبعدها عدد القطع يتحدث في بوسطة. الحفظ قبل الطباعة مسموح لبوسطة؛ الكروت على قد محتواها | `call-sheet.tsx`, `order-item-adds.ts`, `bosta-client.ts` |
| CS كروت أسرع | شيل كارت الأصناف وكارت شروط الشحن. التشيك بوكس شمال اسم الكارت، والكروت والثلاثة تحت أصغر ومن غير سكرول داخلي | `call-sheet.tsx`, `checklist.ts` |
| CS تناسق كروت الأوردر | شيل كارت التراك وكارت الشحن المجاني. كروت الشمال بنفس ارتفاع الفاتورة، وتحتهم شركة الشحن وشحنة بوسطة وطباعة البوليصة | `call-sheet.tsx`, `checklist.ts` |
| CS نصفين الأوردر | فاتورة الأوردر في النصف الأيمن، وكروت التأكيد والشحن بحجم مقروء في الشمال. إضافة الصنف أو إلغاؤه لسه بعد موافقة الأدمن | `call-sheet.tsx` |
| CS شكل الأوردر والصنف | صفحة الأوردر شبكة ضيقة وجدول الفاتورة تحته. إضافة صنف أو إلغاؤه يبحث بالاسم أو الموديل ويستنّى موافقة الأدمن، وبعدها السعر يتحدث في ووكومرس والشيت وبوسطة | `call-sheet.tsx`, `order-item-adds.ts` |
| CS فاتورة مناديب المشرفة | حساب مؤمن وعيد تحت شحن كفاتورة. الأدمن يعدّل التحصيل والشحن والتوريد، والمشرفة تشوف الأرقام. صفحة المندوب زي ما هي | `mona-client.tsx`, `mona-courier.ts`, `cs-shell.tsx` |
| CS قيمة يوم تميمة | جنب عدد النتائج في شيت سيد يظهر مجموع قيم الأوردرات الظاهرة: قيمة اليوم ليوم واحد، وإجمالي القيمة لفترة | `cs-queue-client.tsx` |
| CS شيتات سبتمبر اليدوية | الأدمن يجهّز يومًا قديمًا فاضيًا، يضيف ورق الشيت، ثم يقفل ويجمّد. الإضافة والحذف بعد التجميد يعدّلان نفس اليوم. عنوان الشيت فيه اسم اليوم | `temima-cutoff.ts`, `temima-sheet-edits.ts`, `cs-queue-client.tsx` |
| CS تصفية تميمة للأدمن | الأدمن يسجّل التصفية زي الشحن، والفترة تتقفل من تاريخ لتاريخ. الافتراضي 27 سبتمبر إلى 1 أكتوبر | `temima-settlement.ts`, `settlement/page.tsx` |
| CS سطر مندوب المشرفة | خانة المندوب عند المشرفة سطر: رقم واسم وتليفون والقيمة في الشمال، وتحت إجمالي بضاعة اللي أخدها. التسليم يعلّم مسلم | `mona-client.tsx`, `mona-courier.ts` |
| CS ظهور أوردر المندوب | أول ما يتوزع الأوردر على مؤمن أو عيد يبان كاملًا في خانته عند المشرفة: العميل والعنوان والمنتجات والتحصيل | `mona-courier.ts`, `mona-client.tsx` |
| CS قفل توزيع مزدوج | أوردر مؤمن أو عيد لا يتحوّل لسيد تميمة، وأوردر سيد تميمة لا يتضاف لهما. الرسالة تذكر الجهة الموجودة | `confirmations.ts`, `mona-courier.ts`, `assignments.ts` |
| CS مناديب المشرفة | المشرفة تضيف أوردر مؤكد بالرقم واسم المندوب. المندوب يسلّم أو يرفض أو يؤجّل من موبايله، وحسابه: التحصيل وأجر 75 والمتبقي بعد التوريد. شيت سيد زي ما هو | `mona-courier.ts`, `mona-client.tsx`, `agents.ts` |
| CS تجميد شيت سيد | لحظة القفل تحفظ أوردرات الشيت ولا تتغير بعدها. حفظ أو تعديل أو تسليم بعد القفل لا يدخل اليوم، والبحث يرجّع النسخة المجمدة، والصبح يوم جديد فاضي | `temima-sheet.ts`, `temima-sheet-edits.ts`, `temima-sheet-freeze.ts` |
| CS منبه الموبايل لقفل سيد | الضغط على الوقت يفتح منبّه الموبايل، والموافقة تقفل الشيت، وزر «الآن» يفضل يسجّل لحظة الضغط | `cs-queue-client.tsx` |
| CS منبه قفل سيد | عداد ١٢ ساعة جنب زر «الآن»: الضغط يختار الساعة ثم الدقيقة وص أو م، و«الآن» يسجّل لحظة الضغط، والاتنين يقفلان الشيت بنفس الحفظ | `cs-queue-client.tsx`, `temima-cutoff.ts`, `temima-sheet.ts` |
| CS زر الآن لقفل سيد | قفل شيت سيد بزر «الآن» يسجّل لحظة الضغط بتوقيت القاهرة، من غير اختيار الساعة والدقيقة، وضغطة تانية تحدّث الوقت | `cs-queue-client.tsx`, `temima-cutoff.ts` |
| CS منع الحفظ بعد القفل | الحفظ في دقيقة القفل أو بعدها لا يدخل شيت ذلك اليوم حتى لو اتسلم للشحن في نفس اليوم. الحفظ قبل القفل والتسليم في يوم آخر كما هما، والمقارنة بتوقيت القاهرة | `temima-sheet.ts` |
| CS شيت التسليم والحفظ | شيت اليوم هو تسليم الشحن في نفس اليوم، أو الحفظ قبل القفل لو التسليم ما نقلهوش. التسليم يشيل الأوردر من يوم الحفظ، والأدمن فقط يضيف أو يلغي | `temima-sheet.ts`, `temima-sheet-edits.ts` |
| CS شيت سيد بعد 8 | شيت اليوم هو الحفظ قبل القفل مع التحويل قبل القفل. الحفظ بعد القفل يظهر مرة واحدة في اليوم التالي بعد 8 صباحاً، والبحث عن يوم سابق يرجّع نفس النتيجة | `temima-sheet.ts` |
| CS تحويل قبل قفل سيد | أوردر تميمة المتحوّل للشحن قبل وقت القفل يدخل شيت اليوم، مع أوردرات الحفظ، ونفس القائمة في المخزن والطباعة والسكان والمناديب | `temima-sheet.ts`, `temima-sheet-edits.ts` |
| CS ترحيل بعد قفل سيد | أوردر تميمة المحفوظ بعد وقت قفل شيت سيد يدخل شيت اليوم التالي، وشيت المخزن والطباعة والسكان والمناديب يستخدمون نفس القائمة | `temima-sheet.ts`, `temima-sheet-edits.ts` |
| CS توحيد شيت سيد والمخزن | شيت سيد وشيت المخزن نفس أوردرات تميمة المحفوظة في تاريخ الحفظ، والقفل ما يغيّر العدد، وطباعة سيد بعنوان «شيت مخزن سيد تميمة» وأعمدة المسلسل والمنتجات والفاتورة والديبوزت والصافي، والديبوزت يظهر تحت 5000 لو الموظفة علّمت، وأزرار الإرسال تتقفل بنص «جاري التحميل» | `temima-sheet.ts`, `cs-queue-client.tsx`, `call-sheet.tsx` |
| CS فتح شيت سيد | شيت سيد يتحمّل من أوردرات اليوم واليوم اللي قبله ثم يتفلتر بقاعدة الشيت، من غير الاستعلام اللي كان بيسقط الصفحة | `temima-sheet-edits.ts`, `confirmations.ts` |
| CS شيت تميمة الموحّد | رقم الشيت واحد: تميمة مع حفظ وتحويل في نفس يوم الشيت، وبعد قفل المشرفة يترحّل لبكرة، والطباعة للمشرفة والأدمن من الفلتر، والإضافة والحذف للأدمن | `temima-sheet.ts`, `cs-queue-client.tsx`, `temima-settlement.ts` |
| CS توحيد العد | «من أصل» هو عدد الأوردرات المطابقة للحالة والأيام والفلاتر، والصفحة جزء من نفس القائمة، وأوردرات شيت سيد المضافة يدويًا ما تزودش العد | `confirmations.ts`, `cs-queue-client.tsx`, `page.tsx` |
| CS صفحات 200 | قائمة الأوردرات 200 في الصفحة مع العدد الكلي، والبحث في كل الأوردرات، وطباعة شيت سيد تطابق حسابه لنفس اليوم | `confirmations.ts`, `cs-queue-client.tsx`, `temima-sheet-edits.ts` |
| CS فاتورة شيت تميمة | رقم الفاتورة يتكتب على كل أوردر في شيت سيد تميمة من الأدمن أو المشرفة، وحساب سيد تميمة ما يشوفش الحقل | `temima/page.tsx`, `cs-queue-client.tsx`, `confirmations.ts` |
| CS إخفاء طباعة الموظفة | أزرار طباعة بوسطة وتميمة والكل تظهر للمشرفة وشيت تميمة فقط | `cs-queue-client.tsx` |
| CS ربط توزيع النطاق | حفظ النطاق يربط أوردرات الرقم من وإلى، والحذف يفك الربط، ورسالة الحفظ تعرض العدد الفعلي، ونطاقات النهاردة تتعيد مرة واحدة | `assignments.ts`, `assign-client.tsx` |
| CS عدد الشيت والديبوزت | عدد توزيع الموظفة يساوي أوردراتها الظاهرة، والمندوب يفتح أي يوم والمسلّم يختفي، وطباعة تميمة تخصم الديبوزت أو كامل القيمة وتظهر تاريخ الشيت | `assignments.ts`, `cs-queue-client.tsx`, `courier-dispatch.ts` |
| CS إضافة لشيت سيد | علامة الزائد تبحث في كل الأوردرات بالرقم أو الموبايل أو الاسم، والمختار يتضاف لشيت اليوم | `temima-sheet-edits.ts`, `cs-queue-client.tsx` |
| CS مزامنة كل الأوردرات | أوردر الموقع يدخل قائمة خدمة العملاء لحظة إنشائه، والمزامنة تمشي كل صفحات ووكومرس بلا حد يومين ولا حد 100، والبحث برقم الأوردر أو الموبايل يوصل لأي يوم | `confirmations.ts`, `checkout/route.ts`, `cs-queue-client.tsx` |
| CS سكان أندرويد | سكان الاستلام يفتح كاميرا الأندرويد فوراً، ويزمّر لما الباركود موجود، والباقي ينقص من العدد الأصلي لحد اكتمال التسليم | `tracking-scan.tsx`, `temima-scan.ts` |
| CS تعديل شيت سيد | الأدمن يضيف أو يحذف أوردرات من شيت يوم سيد، ونفس القائمة تتطبق على الطباعة والتوزيع والمناديب والسكان | `temima-sheet.ts`, `temima-sheet-edits.ts`, `cs-queue-client.tsx` |
| CS تفريغ مناديب وسكان | توزيع الاختبار اتفرد من حسابات المناديب، وشيت سيد يعرض عدد النتائج فقط، وسكان الباركود يزمّر لما يقرأ | `cs-queue-client.tsx`, `tracking-scan.tsx` |
| CS تعديل ساعة القطع | مشرفة خدمة العملاء تعدّل ساعة قفل شيت سيد في نفس اليوم، والحفظ بعد الوقت الجديد يفضل بعيداً عن حسابه وطباعته لحد تاني يوم | `temima-cutoff.ts`, `cs-queue-client.tsx` |
| CS قطع شيت تميمة | مشرفة خدمة العملاء تقفل ساعة الشيت لليوم. سيد يشوف المحفوظ أو المسلّم قبل القطع، واللي بعده شيت تاني يظهر له تاني يوم بعد إعادة تعليم التسليم | `temima-sheet.ts`, `cs-queue-client.tsx`, `confirmations.ts` |
| CS سكان استلام تميمة | زر سكان يقرأ باركود التراك من الكاميرا الخلفية، وبعد الاستلام يظهر العدد المستلم ومطابق لما يساوي أوردرات الشيت اللي لها تراك | `tracking-scan.tsx`, `temima-scan.ts` |
| CS حساب مناديب تميمة | شيت المشرف من غير فتح الأوردر، وعلى التوزيع يعلّم المؤجل والملغى ويسجّل نقدية كل مندوب وإجمالي اليوم | `couriers-client.tsx`, `courier-dispatch.ts`, `cs-queue-client.tsx` |
| CS طباعة تميمة المشرفة | تحت طباعة تميمة: المؤكد كما هو، وتم تسليمه حسب تاريخ التسليم للشحن داخل من/إلى، والكل مجموعهما | `cs-queue-client.tsx` |
| CS شيت تميمة اليوم | الشيت يعرض أوردر تميمة لو اتأكد في من/إلى أو لو اتعلّم تسليمه لشركة الشحن في نفس المدى، والافتراضي النهاردة | `cs-queue-client.tsx`, `confirmations.ts` |
| CS سكان تراك تميمة | مسح باركود بوسطة يعلّم استلام تميمة عند المشرف وتسليم العميل عند المندوب، ورقم التراك يتحفظ لما البوليصة موجودة | `temima-scan.ts`, `tracking-scan.tsx`, `bosta-waybill.ts` |
| CS فلاتر تميمة والمندوب | شيت تميمة من غير متابعة وتاريخ وتراك وطباعة الكل، والدفع بالكامل أو جزئي أو عند الاستلام، وطباعة شيت لكل مندوب. التوزيع بالتعليم من غير مناطق، والأدمن يفتح صفحة المندوب من قائمة الشحن | `cs-queue-client.tsx`, `couriers-client.tsx`, `cs-shell.tsx` |
| CS تعديل القيمة بعد الحفظ | صفحة المتابعة بعد الحفظ تعرض زائد أو ناقص، والإجمالي وكارت الديبوزت يتحدثان فوراً ويتحفظان مع حفظ المتابعة | `call-sheet.tsx` |
| CS تعديل قيمة الفاتورة | زائد أو ناقص على كارت قيمة الفاتورة يغيّر الإجمالي فوراً، وكارت الديبوزت يظهر من 5000 ويختفي تحتها، والفرق يتحفظ في orderTotalDelta | `call-sheet.tsx`, `confirmations.ts`, `agents.ts` |
| CS شحن للأدمن | قائمة شحن في هيدر الأدمن تفتح شيت سيد تميمة وتوزيع المناديب، والقائمة تثبت جوه الشاشة على الموبايل | `cs-shell.tsx`, `cs/temima/page.tsx`, `courier-dispatch/route.ts` |
| CS وقت ديبوزت واسم انستا | وقت الدفع يُكتب يدوياً مع صباحاً ومساءً، واسم حساب انستا اختياري ولا يمنع الحفظ أو الإشعار | `call-sheet.tsx`, `deposit-approvals.ts`, `order-notification-bar.tsx` |
| CS فلتر تاريخ تميمة | أوردرات تميمة المحفوظة تتفلتر بتاريخ إنشاء الأوردر أو أول تاريخ حفظ، وأول حفظ يثبت وتعديل الحفظ يتسجل لوحده | `confirmations.ts`, `cs-queue-client.tsx`, `call-sheet.tsx` |
| CS حالات تسليم تميمة | مشرف المناديب يفتح على مؤكد طباعة تميمة لليوم، ويقدر يفلتر تم التسليم والرفض والتأجيل ولم يوزع وبعد آخر توزيع. المندوب يعلّم التسليم أو الرفض بسبب أو التأجيل | `cs-queue-client.tsx`, `courier-dispatch.ts`, `couriers-client.tsx` |
| CS بدون سقف 500 | قائمة الأوردرات تحمّل كل صفوف آخر 30 يوم، وفلتر من/إلى يعرض الكل في المدى المختار | `confirmations.ts` |
| CS توزيع مناديب تميمة | صلاحية مشرف مناديب وصلاحية مندوب؛ توزيع أوردرات تميمة المؤكدة اليوم حسب منطقة الكارت، وتعليم التسليم يعلّم تسليم العميل والشحن ويترك متابعة العميل | `agents.ts`, `courier-dispatch.ts`, `cs/couriers`, `users-client.tsx` |
| CS إخفاء الكمية صفر | تشيك بوكس في التحويلات يخفي الأصناف الصفرية من المخزون ومن تقرير الأونلاين والعاشر | `transfers-client.tsx`, `warehouse-transfer-report.ts` |
| CS تحويل المخازن | رفع أرصدة الأونلاين والعاشر والعاشر المنزلي وتقرير الأصناف تحت حد الطلب اللي ينفع تتحول | `warehouse-transfer-report.ts`, `transfers/warehouses/route.ts`, `transfers-client.tsx` |
| CS إعادة حفظ البوليصة | بعد تم الحفظ، حفظ المتابعة يكتب الاسم والتليفون والعنوان على الكارت ويحدّث نفس بوليصة بوسطة | `confirmations.ts`, `bosta-waybill.ts`, `call-sheet.tsx` |
| CS تحديث بوليصة بوسطة | حفظ العنوان أو التليفون يحدّث نفس البوليصة بمدينتها ومنطقتها الحاليين وتليفون بصيغة 01، ورسالة الرفض تظهر على الكارت | `bosta-client.ts`, `call-sheet.tsx` |
| CS مرجع بوسطة Woocommerce_ | طلب واحد يبحث عن Woocommerce_ ورقم الأوردر ويجيب البوليصة من غير تقليب صفحات | `bosta-client.ts`, `bosta-waybill.ts` |
| CS الرقم المرجعي لبوسطة | مقارنة رقم الأوردر بالرقم المرجعي على البوليصة، وعند التطابق تنزل بيانات الشحنة كاملة من غير بحث بالموبايل | `bosta-client.ts`, `bosta-waybill.ts` |
| CS خطأ كارت بوسطة | إيقاف طلب قائمة الشحنات المرفوض، وإخفاء صفحة الخطأ، وقراءة رقم التراك المحفوظ على أوردر ووكومرس | `bosta-client.ts`, `bosta-waybill.ts`, `orders.ts` |
| CS ربط بوليصة بوسطة برقم الأوردر | نزول الأوردر من الموقع يبحث في بوسطة بنفس رقم الأوردر ويكتب التراك والحالة وقيمة الشحن على صف القائمة | `bosta-client.ts`, `bosta-waybill.ts`, `confirmations.ts`, `cs-queue-client.tsx` |
| CS إظهار بوليصة بوسطة | البحث يقرأ أشكال رد بوسطة ويجيب البوليصة الكاملة؛ الكارت يعرض التراك والحالة والشحن والتحصيل أو سبب الفشل | `bosta-client.ts`, `bosta-waybill.ts`, `call-sheet.tsx`, `bosta-zones.ts` |
| CS ربط بوليصة بوسطة الموجودة | لو الشحنة موجودة على بوسطة بنفس الموبايل، فتح الأوردر ينزل رقم التراك والحالة وقيمة الشحن بدل «لسه مفيش بوليصة» | `bosta-waybill.ts`, `bosta-client.ts`, `call-sheet.tsx` |
| CS بوليصة بوسطة | تم الحفظ ينشئ البوليصة وينزل التراك وقيمة الشحن والحالة والتحصيل وآخر حركة؛ صف القائمة يعرض شحن بوسطة؛ تعديل العنوان والتليفون يتحدث على بوسطة | `bosta-waybill.ts`, `bosta-client.ts`, `call-sheet.tsx`, `cs-queue-client.tsx` |
| CS أدمن كامل + سرعة المكالمة | الأدمن معه كل الصلاحيات ورقم الفاتورة؛ اسم الموظفة ظاهر؛ تاريخ من/إلى يفتح من أي ضغطة؛ صفحة المكالمة تفتح فوراً وتحديث ووكومرس بعدها؛ فورم المستخدمين صف حقول والصلاحيات تحته | `agents.ts`, `cs-queue-client.tsx`, `call-sheet.tsx`, `users-client.tsx` |
| CS صلاحيات متعددة | الموظف يجمع أكثر من صلاحية؛ حسابات ترى كل الأوردرات وتكتب رقم الفاتورة | `agents.ts`, `users-client.tsx`, `cs-queue-client.tsx` |
| CS رقم فاتورة في القائمة والطباعة | خانة 10 أرقام بين اسم الموظفة والسعر للمشرفة والأدمن والحسابات؛ عمود الفاتورة في شيت تميمة وبوستة | `cs-queue-client.tsx`, `confirmations.ts` |
| CS إلغاء كارت أمر البيع | إزالة كارت رقم أمر البيع من صفحة الأوردر وعموده من شيت تميمة | `call-sheet.tsx`, `cs-queue-client.tsx` |
| CS موظف حسابات + رقم فاتورة | دور accounting يرى كل الأوردرات بدون توزيع؛ عند فلتر تم الحفظ تكست بوكس رقم فاتورة يُحفظ تلقائياً | `agents.ts`, `cs-queue-client.tsx`, `confirmations.ts`, `users-client.tsx` |
| CS إلغاء بعد التأكيد + أمر البيع + شيت تميمة | حالة الأوردر تضم جديد/لاغى/لم يرد؛ كارت إلغاء قبل التسليم للشحن مع استرداد فوري أو ديبوزت؛ رقم أمر البيع؛ طباعة تميمة مؤكد أو الكل بأسماء المنتجات وديبوزت وخصم الشحن؛ اسم المنتج في التصفية | `call-sheet.tsx`, `cs-queue-client.tsx`, `temima-settlement.ts`, `confirmations.ts` |
| CS تصفية سيد تميمة | دور shipping يسجّل الأسبوع والشهر؛ المشرفة متابعة؛ شحن 75/100 | `temima-settlement.ts`, `cs/settlement`, `agents.ts` |
| CS فلتر حالة موزع | خيار «موزع» يطابق من/إلى بيوم CsOrderAssignment وليس تاريخ الأوردر | `cs-queue-client.tsx`, `confirmations.ts` |
| CS فلتر تاريخ شغل الموظفة | الموظفة العادية تفلتّر من/إلى بتاريخ startedAt/confirmedAt/updatedAt؛ المشرف يبقى على تاريخ الأوردر | `cs-queue-client.tsx`, `confirmations.ts` |
| CS توزيع يومي + بعد آخر توزيع | فلتر من/إلى بتاريخ التوزيع؛ تجميع يومي؛ تشك بوكس أوردرات بعد آخر توزيع + تقسيم عادل؛ إزالة محافظة/منطقة | `assign-client.tsx`, `assignments.ts`, `assignments/route.ts`, `order-window.ts` |
| CS تاريخ من/إلى + عمود موظف | تسمية من/إلى داخل حقول التاريخ؛ خلفية off-white لمدخلات CS؛ عمود اسم الموظف بين الشحن والسعر للمشرف/أدمن | `cs-queue-client.tsx`, `cs-shell.tsx`, `globals.css` |
| CS تنظيم فلتر القائمة | إزالة محافظات/مناطق وخيارات لاغى/لم يرد من الفلتر؛ شبكة موحّدة ودروب بوكس أصغر | `cs-queue-client.tsx` |
| إشعار ديبوزت جذري للأدمن | /api/cs/upload؛ جدول AdminNotification؛ جرس يقرأ الصندوق + صوت على unread؛ بيانات دفع كاملة | `upload/route.ts`, `admin-notifications.ts`, `deposit-approvals.ts`, `order-notification-bar.tsx`, `middleware.ts` |
| جرس إشعارات جذري أدمن+CS | إخراج الجرس من overflow-x-auto؛ شارة inline؛ لوحة fixed+backdrop عبر portal؛ أيقونة SVG واضحة | `cs-shell.tsx`, `order-notification-bar.tsx`, `admin-shell.tsx` |
| جرس أدمن Portal + هيدر أطول | قائمة fixed عبر Portal؛ إصلاح عداد 2 العالق؛ min-h-20؛ صفحة /admin/deposit-approvals | `order-notification-bar.tsx`, `admin-shell.tsx`, `deposit-approvals/page.tsx` |
| إصلاح جرس أدمن الديبوزت | نقل الجرس للهيدر الأطول؛ قائمة فوق الصفحة؛ عرض pending دائماً + أخطاء API ظاهرة | `admin-shell.tsx`, `order-notification-bar.tsx` |
| CS موافقة ديبوزت + أجراس | طلب موافقه مع وقت/صورة؛ جرس أدمن بصوت عالٍ؛ موافقة/رفض؛ جرس موظفة عند الرد | `deposit-approvals.ts`, `order-notification-bar.tsx`, `call-sheet.tsx`, `cs-shell.tsx` |
| CS صف ديبوزت + 4 كروت | طلب ديبوزت من 5000↑؛ صف أخير ملون (شحن/ديبوزت/تراك/بوليصة)؛ دفع محفظة/انستا + من/إلى رقم | `call-sheet.tsx`, `confirmations.ts`, `schema.prisma` |
| CS كارت مقدم الدفع | للأوردرات > 5000ج: كارت اختياري بقيمة المقدم + دفع مؤكد؛ بادجات في القائمة؛ لا يمنع الحفظ | `schema.prisma`, `confirmations.ts`, `call-sheet.tsx`, `cs-queue-client.tsx` |
| CS تراك + طباعة بوليصة | كارتان في صفحة الأوردر لرقم التراك وطباعة البوليصة؛ فلاتر بدون تراك / لم تُطبع للوكيلة والمشرفة | `schema.prisma`, `confirmations.ts`, `call-sheet.tsx`, `cs-queue-client.tsx` |
| شيت تميمة رقم الموديل | عمود المنتجات يستخرج رقم الموديل من اسم المنتج (مثل 10095 من SK-10095) بدل SKU الخام | `cs-queue-client.tsx`, `product-display-code.ts` |
| CS لاغى + فلتر مكررة للمشرف | حالة CANCELLED «لاغى» + زر في ورقة الاتصال؛ فلتر لاغى/لم يرد/مجمّع؛ فلتر المكررة للمشرف فقط | `checklist.ts`, `confirmations.ts`, `call-sheet.tsx`, `cs-queue-client.tsx` |
| شيت طباعة سيد تميمة | مسلسل + عمود المنتجات (SKU) + شحن ثابت 75ج + إجماليات الأوردرات والشحن أسفل الشيت | `cs-queue-client.tsx` |
| CS مكررات + لم يرد | فلتر المكررة (موبايل/اسم+موبايل) مع تلوين المجموعات؛ تسمية FAILED_CONTACT → «لم يرد» | `cs-queue-client.tsx`, `call-sheet.tsx`, `confirmations.ts` |
| Media Usage Badge v1.2 | فحص صورة واحدة/المحدد من قائمة المكتبة (AJAX) + ملاحظات تحت الشارة بدون فتح روابط؛ يبقى الفلتر والتقارير | `wordpress-plugin/snippets/sokany-media-usage-badge-v1.2.php`, `snippets/README.md` |
| Media Usage Badge v1.1 | عمود كاش فقط + «لم يُفحص»؛ فحص دفعات ~8/~8ث من التقارير؛ بدون postmeta LIKE (يصلح تعليق/404 Hostinger من v1.0) | `wordpress-plugin/snippets/sokany-media-usage-badge-v1.1.php`, `snippets/README.md` |
| CS صلاحية التحويلات + تنبيهات مخزون | دور `transfers`؛ `/cs/transfers` مخزون/موديل/حد طلب؛ جرس + واتساب + كرون hourly | `agents.ts`, `stock-alerts.ts`, `cs/transfers`, `api/cron/check-stock-alerts` |
| CS تحويلات تحليلات + أدمن إضافي | دوران/راكد/تسليم/مرتجع يدوي+بوسطة؛ توصيات طلب/إعلان؛ إنشاء أدمن CS من /cs/users | `transfers-analytics.ts`, `transfers-client`, `CsReturnEvent`, `api/cs/transfers/*` |
| CS حالة دفع حقيقية + فلتر 30 يوم | شارات مدفوع/تحت الدفع/عند الاستلام حسب Woo status و date_paid؛ فلتر تاريخ افتراضي يومين وحد أقصى 30 يوماً | `order-window.ts`, `orders.ts`, `confirmations.ts`, `cs-queue-client.tsx`, `assignments.ts` |
| CS تطبيق منفصل cs.tooliano.com | PWA مستقل عن متجر Tooliano؛ توجيه host؛ بطاقة تثبيت v2؛ cs-sw + cs-manifest | `middleware.ts`, `cs-manifest.webmanifest`, `cs-sw.js`, `cs-pwa-install-prompt.tsx` |
| CS موبايل + PWA | داشبورد CS مناسب للموبايل؛ manifest `/cs`؛ نافذة تثبيت أول فتح على الشاشة الرئيسية | `cs-manifest.webmanifest`, `cs-pwa-install-prompt.tsx`, `cs/layout.tsx`, `cs-shell.tsx` |
| CS يوزرنيم + أدوار + بحث فوري | بحث مستقل عن الفلتر؛ تسجيل يوزرنيم/باسورد؛ أدوار agent/supervisor/admin؛ أدمن من متغيرات Vercel لـ /cs و/admin؛ صفحة /cs/users و/cs/reports | `agents.ts`, `auth.ts`, `cs-queue-client.tsx`, `cs/users`, `cs/reports` |
| CS موقع + تقسيم نطاقات | إخفاء محافظة/منطقة عند أكواد (25/EG)؛ تقسيم عادل بنطاقات متتالية غير متداخلة؛ تصغير تشك بوكس الشحن | `resolve-location.ts`, `assignments.ts`, `cs-queue-client.tsx`, `assign-client.tsx` |
| يوزرات CS متعددة + اسم في الهيدر | تسجيل ذاتي من `/cs/login`؛ عرض اسم الوكيلة فوق الداشبورد | `api/cs/register`, `cs-shell.tsx`, `middleware.ts` |
| داشبورد خدمة العملاء M1+M2 | مسار `/cs` منفصل؛ استيراد Woo؛ سكربت مكالمة إلزامي؛ منع التأكيد الناقص؛ شرط قبل التوزيع؛ webhook يضيف للطابور | `src/app/cs/`, `src/lib/cs/`, `api/cs/*`, `auth.ts`, `middleware.ts`, Prisma Cs* |
| tooliano.com على Vercel + MySQL Hostinger | Remote MySQL `srv1729.hstgr.io`؛ موافقة الحملة تنشر Woo؛ قرارات EXTEND/EXECUTE/CANCEL؛ كرون `/api/cron/sync-campaigns` | `publish-woo.ts`, `campaign-decision.ts`, `vercel.json`, `docs/TOOLIANO_MERGE_STATUS_AR.md` |
| حزمة final لهوستنجر | `output: standalone` + مجلد `final/` (config + schema.sql + README + pack) لتعبئة Node.js Web App بدون فقدان الشكل | `final/`, `next.config.ts`, `package.json` |
| تعليقات البوست مقابل Inbox | توضيح أن كارت المنتج في Messages بعد Send message وليس في رد التعليق؛ قالب رد عام + تحديث دليل المودريتور | `docs/MODERATOR_SAVED_REPLIES_AR.md` |
| مودريتور بيزنس سوت + تدقيق كتالوج | تدقيق Woo 2026-08-16 (1400 منشور / 123 بدون صورة / 136 بدون سعر)؛ دليل إرسال كارت المنتج + قوالب Saved replies عربية؛ قائمة إصلاح SK | `docs/MODERATOR_SAVED_REPLIES_AR.md`, `docs/MODERATOR_CATALOG_ISSUES.md`, `scripts/audit-meta-catalog.mjs` |
| فورم تواصل Woo v1.1.3 | نفس v1.1 + إصلاح خطأ nonce/كاش «انتهت صلاحية الجلسة»؛ SMTP إلى info@؛ بدون ميزات v1.1.1/v1.1.2 | `wordpress-plugin/snippets/sokany-contact-form-v1.1.3.php` |
| فورم تواصل Woo v1.1.2 | إرسال عبر Next `/api/contact` (SMTP على Vercel) بدون كلمة مرور في السنابت؛ احتياطي `SOKANY_SMTP_PASS` في wp-config؛ يصلح خطأ SMTP_PASS في v1.1 | `wordpress-plugin/snippets/sokany-contact-form-v1.1.2.php` |
| مقارنة منتجات Woo v1.1.3 | أيقونة مقارنة ظاهرة دائمًا (CSS/JS مباشر في head/footer) فوق السوشيال ديسكتوب + فوتر موبايل؛ بدون Vercel | `wordpress-plugin/snippets/sokany-product-compare-v1.1.3.php` |
| مقارنة منتجات Woo v1.1.2 | نقل أيقونة المقارنة: ديسكتوب فوق أيقونات السوشيال (RTL/LTR تلقائي) + موبايل بجوار سوشيال الفوتر؛ بدون الاعتماد على هيدر البحث | `wordpress-plugin/snippets/sokany-product-compare-v1.1.2.php`, `wordpress-plugin/snippets/README.md` |
| مقارنة منتجات Woo v1.1.1 | إصلاح ظهور أيقونة المقارنة داخل الهيدر قرب البحث عبر selectors أوسع للثيم (خصوصاً WoodMart) + fallback هيدر صارم بدون أيقونة عائمة | `wordpress-plugin/snippets/sokany-product-compare-v1.1.1.php`, `wordpress-plugin/snippets/README.md` |
| مقارنة منتجات Woo v1.1 | إلغاء زر المقارنة المكرر داخل الكارت؛ ربط زر/أيقونة الثيم الأصلية مع localStorage؛ نقل أيقونة المقارنة للهيدر قرب البحث + عداد + صفحة مقارنة موحدة | `wordpress-plugin/snippets/sokany-product-compare-v1.1.php`, `wordpress-plugin/snippets/README.md` |
| تنسيق Woo Cart/Checkout v1.3 | ملء جدول أوردرك + ترجمة الدفع عند الاستلام والشروط + إخفاء دعوة المراجعة؛ استبدل به v1.2 | `wordpress-plugin/snippets/sokany-cart-checkout-style-v1.3.php` |
| تنسيق Woo Cart/Checkout v1.2 | عرض 80vw + flex عمودين قسريين للسلة والتشيك أوت؛ استبدل به v1.1 | `wordpress-plugin/snippets/sokany-cart-checkout-style-v1.2.php` |
| تنسيق Woo Cart/Checkout v1.1 | عرض أوسع + إجمالي جنب المنتجات + تشيك أوت أعرض + إخفاء البلد + Select2 نص أسود؛ استبدل به v1.0 | `wordpress-plugin/snippets/sokany-cart-checkout-style-v1.1.php` |
| تنسيق Woo Cart/Checkout + حفظ بيانات | سنابت Code Snippets: CSS (رسالة خضراء بدل الحمراء + شكل أقرب لـ Next) + JS localStorage لبيانات العميل؛ بدون لمس Next | `wordpress-plugin/snippets/sokany-cart-checkout-style.php` |
| إصلاح Woo lost-password OTP فقط | 1.2.4 = 1.2.3 + `find_user_by_phone` أقوى (صيغ مصر + أرقام بفواصل)؛ بدون لمس Next أو هوكات تأكيد الأوردر | `dist/sokany-whatsapp-otp-1.2.4.zip` |
| إصلاح جذري OTP + واتساب أوردر | تثبيت نظيف 1.2.3 من هوستنجر + بلجن صغير lost-password ZIP؛ توثيق خطوات Hostinger/JWT؛ السبب: namespace sokany-otp غائب من wp-json | `dist/sokany-whatsapp-otp-1.2.3.zip`, `dist/sokany-lost-password-otp.zip`, `wordpress-plugin/sokany-lost-password-otp/` |
| نسيت كلمة المرور بموبايل OTP على Woo | سنابت متوافق مع بلجن 1.2.3: `/request`+`/verify` ثم جلسة عبر admin-ajax + `/login` (بدون lost-password-session) | `wordpress-plugin/snippets/sokany-lost-password-otp.php` |
| Meta Catalog / Pixel على Woo | تدقيق كتالوج Woo؛ Pixel `1249252143469785`؛ فرض sync على قلايات in-stock؛ إصلاح تصنيف حلة بخار داخل قلايات؛ دليل Ads Manager في PROJECT_GUIDE | `scripts/audit-meta-*.mjs`, `scripts/check-meta-pixel.mjs`, `PROJECT_GUIDE.md` |
| محول لغة واحد + وضع اللغة | إصلاح تكرار المحول في هيدر الموبايل؛ إعداد `localeMode` (لغتين / عربي فقط) في الثيم مع فرض العربية عبر middleware | `header.tsx`, `theme-settings.ts`, `settings-form.tsx`, `api/public/locale-mode`, `middleware.ts` |
| ربط Woo الأصلي بـ MazBot + OTP | بلجن v1.3.0: هوك Checkout Blocks + طابور Action Scheduler + OTP في My Account؛ منع تكرار وإعادة محاولة وتشخيص | `wordpress-plugin/sokany-whatsapp-otp/` |
| ثنائية اللغة AR/EN | next-intl؛ افتراضي عربي بدون بادئة؛ `/en/...` للإنجليزي؛ مبدّل لغة؛ ترجمة واجهة المتجر + شِل الأدمن؛ منتجات Woo والثيم كما هي | `messages/`, `src/i18n/`, `middleware.ts`, `[locale]/` |
| إصلاح عدد منتجات السكشن المخصص | السبب: Woo REST يعيد نافداً أولاً فيظهر كرتان فقط؛ الحل: `stock_status=instock` + إكمال العدد من Store API + أبناء التصنيف/over-fetch | `woocommerce.ts`, `product-section-grid.tsx`, `custom-product-section.tsx` |
| تفعيل فورم تواصل معنا | إرسال الاسم/الهاتف/الرسالة إلى `info@sokanyelmaghraby.com` عبر SMTP | `contact-form.tsx`, `api/contact`, `contact-mail.ts` |
| سحب منيو + اسم عرض مخصص | dnd-kit شجري بدل أعلى/أسفل؛ `menuTitle` للفرونت؛ PUT structure؛ أول جذر يظهر يمين الهيدر | `wordpress-menu-builder.tsx`, `category-menu-selection.ts`, `structure` API |
| منيو تصنيفات بواجهة ووردبريس الكلاسيكية | عمودان: إضافة تصنيفات (checkbox) + هيكل القائمة؛ bulk API؛ أعلى/أسفل/أب/أيقونة/إزالة | `wordpress-menu-builder.tsx`, `category-menu-selection/bulk`, `navigation/page.tsx` |
| أيقونة مايك جديدة فوق تقييم صوتي | استبدال المايك بأيقونة خطية شفافة؛ أبيض على أسود / أسود على ذهبي؛ المايك فوق النص | `studio-mic.png`, `customer-reviews-section.tsx` |
| تحسين كارت الآراء (مايك + ألوان) | مايك ستوديو كبير بجانب شراء مؤكد؛ أخضر brand؛ ذهبي `#E8C547`؛ صورة منتج أكبر؛ إزالة شارة المايك من صورة المنتج | `customer-reviews-section.tsx`, `public/reviews/studio-mic.png` |
| إصلاح آراء العملاء (أسود/ذهبي + رفع + مايك) | حفظ بـ POST بدل PUT؛ امتداد صوت من اسم الملف؛ كروت أسود/ذهبي وعكسها؛ صورة المنتج + شارة مايك للتقييم الصوتي | `reviews-settings-form.tsx`, `upload/route.ts`, `theme-settings.ts`, `customer-reviews-section.tsx` |
| منيو أب/ترتيب/أيقونات + آراء صوتية + زوم + إلغاء طلب | تجاوز أب التصنيف في الداشبورد، أيقونات جاهزة، سكشن آراء نص/صوت، lightbox للمنتج، إلغاء طلب من الحساب | `category-menu-selection.ts`, `navigation`, `customer-reviews-section.tsx`, `product-image-gallery.tsx`, `cancel` API |
| Checkout UX + هوتلاين + فوتر + الأكثر مبيعاً | كمية +/- وشحن مجاني وعنوان محفوظ؛ تحكم حجم الهوتلاين؛ لوجو فوتر مستقل؛ كاروسيل صف واحد بـ 5 أعمدة | `checkout-form.tsx`, `header.tsx`, `footer.tsx`, `theme-settings.ts`, `page.tsx` |
| إصلاح ملخص واتساب أوردر v1.2.3 | إرسال بعد اكتمال البنود (REST) بدل `new_order` المبكر؛ ملخص اسم×كمية\|سعر\|قيمة + إجمالي ج.م | `wordpress-plugin/sokany-whatsapp-otp/` |
| إتمام طلب حقيقي COD + فوري + Bosta | checkout مربوط بالسلة والجلسة؛ محافظات/مناطق Bosta؛ إنشاء طلب Woo؛ thank-you للكاش؛ redirect فوري + callback | `checkout-form.tsx`, `api/checkout`, `woocommerce-orders.ts`, `fawry.ts`, `bosta-client.ts` |
| هوت لاين ديسكتوب + شارة سلة + بوب أوردرات | زر 17355 في هيدر الديسكتوب؛ شارة عدد القطع وبوب إضافة بجوار السلة؛ بوب أب إثبات اجتماعي (ويب هوك + عشوائي) 5ث ديسكتوب | `header.tsx`, `header-cart-link.tsx`, `order-social-proof-toast.tsx`, `social-proof.ts` |
| إصلاح تسجيل REST phone_error v1.2.2 | بلجن OTP يمرّر `billing.phone` من JSON إلى `$_POST` ويزيل `phone_error` الكاذب عند إنشاء عميل من المتجر | `wordpress-plugin/sokany-whatsapp-otp/` |
| نصوص الميزة التنافسية + إظهار/إخفاء لكل سكشن | تحديث نص سكشن الشراء من الموقع الرسمي؛ خيار ظاهر/مخفي أمام كل سكشن في ترتيب الصفحة الرئيسية | `page.tsx`, `theme-settings.ts`, `settings-form.tsx` |
| أيقونة سلة على الكارت + إخفاء مخزون صفر | إزالة عداد الكارت؛ أيقونة سلة بجانب مفضلة/مقارنة + toast بعدد القطع؛ إخفاء `outofstock`/`stockQuantity<=0` من المتجر مع `includeUnavailable` للأدمن | `product-action-buttons.tsx`, `cart-provider.tsx`, `woocommerce.ts` |
| عداد كمية + سلة محلية + مشاركة + تابات المنتج | `stockQuantity` من Woo، `CartProvider`/`sokany-cart`، عداد على PDP، مشاركة واتساب/فيسبوك/نسخ/Web Share، تابات مواصفات/مراجعات/شحن | `cart-provider.tsx`, `product-quantity-cart.tsx`, `product-share-buttons.tsx`, `product-detail-tabs.tsx`, `product/[slug]/page.tsx` |
| كاروسيل تصنيفات مستمر | أُضيف ثم **أُلغي** | `b6f361d` → `045b2a4` |
| تحكم كاروسيل التصنيفات من الداشبورد | عدد (ديسكتوب/تابلت/موبايل) + سرعة | `/admin/banners` — `045b2a4` |
| موضع الأزرار العائمة | واتساب / صعود / سوشيال | `/admin/social-media` — `045b2a4` |
| تفعيل/تحقق الشراء الجماعي على tooliano | جداول Gb* موجودة؛ مسار فيندور→موافقة→حجز→Woo ناجح؛ سكشن الرئيسية يظهر حتى بدون حملات + CTA فيندور | `group-buy-home-section.tsx`, `scripts/ensure-group-buy-tables.cjs` |
| ريبراند Tooliano + بحث/سكرول أدمن | سوكاني→توليانو، SOKANY→Tooliano؛ توب بار/شعار Tooliano؛ بحث سايدبار + overflow | `admin-shell.tsx`, `theme-settings.ts`, `messages/*`, `scripts/rebrand-theme-tooliano.cjs` |
| رسائل خطأ دخول العميل أوضح | تمييز اسم مستخدم/باسورد خاطئ عن تعطيل JWT؛ فصل عن بيانات أدمن Next | `customer-account.ts` |
| إصلاح دخول JWT | بحث بريد + `user_id` من JWT | `76e5219`, `8f6531a` — `customer-account.ts` |
| OTP دخول + تغيير كلمة مرور | بلجن WP + API + UI | `46cb115` |
| إصلاح OTP من المتجر | URL صحيح `/wp-json/sokany-otp/v1/...` | `9b7c892` — `whatsapp-otp.ts` |
| واجهة OTP | 11 رقم موبايل + شاشة كود منفصلة | `0f8f082` |
| تبسيط صفحة الدخول | «تسجيل الدخول» + حذف نص JWT | `0f8f082` — `login/page.tsx` |
| MazBot OTP v1.1.4 | منع `/login/login` + ترحيل Base تلقائياً + Resolved URL | `wordpress-plugin/sokany-whatsapp-otp/` |
| MazBot OTP v1.1.5 | دخول ثابت `https://mazbot.net/api/login` + مسح خطأ قديم + filemtime | `wordpress-plugin/sokany-whatsapp-otp/` |
| إشعار أوردر واتساب v1.2.0 | هوك Woo → MazBot قالب أوردر للعميل (`billing_phone`) | `wordpress-plugin/sokany-whatsapp-otp/` |
| صيغة أوردر v1.2.1 | متغيرات اسم/رقم/منتجات/قيمة + زر wa.me تأكيد إلى 01156111015 | `wordpress-plugin/sokany-whatsapp-otp/` |
| تقرير حد الطلب | كميات Woo + حد طلب + PDF يومي للتحويل للمخزن الأونلاين | `/admin/reports/reorder` |

للتاريخ الكامل: `git log --oneline`

---

## ميزات أُضيفت سابقاً (قبل جلسات OTP)

| الميزة | Commit تقريبي |
|--------|---------------|
| wishlist + compare | `86726c4` |
| مواصفات من HTML للمقارنة | `b090249` |
| منتجات ذات صلة | `790d655` |
| تنقل سفلي + درج جانبي + About | `7746434` |
| أزرار عائمة (واتساب، سوشيال، صعود) | `439c88f` |
| تنسيق هيرو split 60/40 → 70/30 | `68e32a0`, `1db5362` |
| main groups section | `87d0aa9` |
| ألوان أزرار عائمة (brand green/gold) | `6fbcd8d` |

---

## أين تجد معلومات إضافية؟

| ماذا | أين |
|------|-----|
| **حزمة نشر هوستنجر (final)** | `final/README_AR.md` |
| **دليل المودريتور (كارت منتج + ردود جاهزة)** | `docs/MODERATOR_SAVED_REPLIES_AR.md` |
| قائمة منتجات ناقصة صورة/سعر | `docs/MODERATOR_CATALOG_ISSUES.md` |
| **دليل شامل (بناء، env، تعديل كل ميزة)** | `docs/SOKANY_HANDBOOK_AR.md` |
| كل الصفحات والـ API | `src/app/` |
| منطق الأعمال | `src/lib/` |
| بلجن OTP | `wordpress-plugin/sokany-whatsapp-otp/` |
| شحن وتوصيل (توثيق DB) | `prisma/migrations/README-shipping-dispatch.md` |
| خطط تنفيذ سابقة | `.cursor/plans/` |
| محادثات Cursor | agent-transcripts في مشروع Cursor |
| نشر تلقائي بعد التعديل | `.cursor/rules/auto-deploy-after-changes.mdc` |
| README (قديم جزئياً) | `README.md` |

---

## كيف تستخدم هذا الدليل مع Cursor؟

1. في الشات اكتب: `@.cursor/PROJECT_GUIDE.md` عند طلب تعديل كبير.
2. القاعدة `project-guide-reference.mdc` توجّه الوكيل لقراءة هذا الملف.
3. بعد أي ميزة جديدة كبيرة: أضف سطراً في «سجل التعديلات» أعلاه.

---

## حالة الميزات (ملخص)

| الميزة | الحالة |
|--------|--------|
| كتالوج منتجات وتصنيفات | جاهز (Woo) |
| كروت منتج للمودريتور (بيزنس سوت) | جاهز جزئيًا — راجع `docs/MODERATOR_SAVED_REPLIES_AR.md` |
| صفحة منتج + SEO | جاهز |
| بحث / compare / wishlist | جاهز |
| حساب عميل + OTP + كلمة مرور | جاهز |
| داشبورد مظهر وبانرات | جاهز |
| طلبات أدمن + Bosta + توزيع | جاهز (يتطلب DATABASE_URL) |
| تطبيق سائق PWA | جاهز |
| سلة محلية (كمية محدودة بالمخزون) + مشاركة + تابات PDP | جاهز |
| سلة + checkout + COD / Fawry + Bosta | جاهز (يتطلب مفاتيح Woo / Bosta؛ فوري اختياري عبر FAWRY_* أو بوابة Woo) |

---

## النشر

```bash
npm run build
git push origin master
npx vercel --prod --yes
```

انظر `.cursor/rules/auto-deploy-after-changes.mdc` للتفاصيل.
