# WordPress Code Snippets (Woo only)

ملفات جاهزة للصق داخل بلجن **Code Snippets**.  
**لا تلمس موقع Next.js.**

---

## جاليري المنتج على الموبايل v1.0 (`sokany-eg.com`) — إظهار الصورة الكبيرة فوق المصغرات

ملف: [`sokany-product-gallery-mobile-v1.0.php`](sokany-product-gallery-mobile-v1.0.php)

### المشكلة
في صفحة المنتج على الموبايل، مكان الصورة الكبيرة يفضل فاضي أبيض، والأسهم ظاهرة، والصور المصغرة تبان تحت الفراغ. السبب: ووردبريس حاطط `loading="lazy"` على صورة الجاليري الرئيسية، والصورة جوه سلايدر WoodMart، فعلى الموبايل أحياناً ما بتترسمش. الصور المصغرة مسارها مختلف فتظهر.

### من غير سنابت
1. WoodMart → Theme Settings → Performance → Lazy loading → فعّل **Disable native WordPress lazy loading**
2. LiteSpeed Cache → تأكد إن Lazy Load Images مقفول
3. امسح كاش LiteSpeed وافتح الصفحة من الموبايل تحديث قوي

### التثبيت (Code Snippets)
1. على `sokany-eg.com` → Snippets → Add New
2. Title: `SOKANY Product Gallery Mobile Fix v1.0`
3. الصق محتوى الملف **بدون** سطر `<?php`
4. Run: **Only run on site front-end**
5. Save & Activate
6. امسح كاش LiteSpeed/Hostinger
7. افتح صفحة منتج من الموبايل وتأكد إن الصورة الكبيرة ظاهرة فوق المصغرات

---

## حماية الوصف الطويل v1.0 (`sokany-eg.com`) — منع ARP/API من مسح Description وصور الإيديتور

ملف: [`sokany-protect-long-description-v1.0.php`](sokany-protect-long-description-v1.0.php)

### المشكلة
الداتا انتري بيكتب الوصف الطويل في إيديتور المنتج ويحط صور جوه الوصف، وبعد شوية النص والصور بيختفوا. السبب الشائع: تكامل ARP/ERP يعمل تحديث Woo REST ويرسل `description` فاضي فيمسح `post_content`. الصور اللي جوه الإيديتور جزء من نفس الحقل، فبتتمسح مع الوصف. مش من Tooliano storefront. حماية الوصف القصير لوحدها مش بتحمي الوصف الطويل.

### التثبيت (Code Snippets — الموصى به)
1. على `sokany-eg.com` → Snippets → Add New
2. Title: `SOKANY Protect Long Description v1.0`
3. الصق محتوى الملف **بدون** سطر `<?php`
4. Run: **Everywhere**
5. Save & Activate
6. امسح كاش الموقع (Hostinger / LiteSpeed / أي كاش)
7. سيب سنابت حماية الوصف القصير شغال لو كان مفعّل

### بديل mu-plugin
1. ارفع الملف إلى `wp-content/mu-plugins/sokany-protect-long-description.php`
2. لو المجلد مش موجود أنشئه
3. تأكد إن أول سطر في الملف `<?php` موجود (في نسخة الريبو الملف يبدأ بتعليق؛ لو رفعت كـ mu-plugin أضف `<?php` في أول سطر)

### التحقق
1. افتح منتج → اكتب وصف طويل وحط صورة جوه الإيديتور → حدّث
2. خلّي ARP يعمل sync (أو أي تحديث API)
3. الوصف والصور لازم يفضلوا موجودين
4. WooCommerce → **حماية الوصف الطويل**: لو حصل منع مسح، هتشوف Product ID + URI + User Agent في السجل

### ملاحظات
- المسح اليدوي من شاشة المنتج في الأدمن **مسموح**
- للسماح بالمسح عبر API لمنتج نادر: meta `_sokany_allow_clear_long_description` = `yes`
- بعد ما تعرف مصدر المسح من السجل، أصلّح إعدادات ARP بحيث متبعتش `description` فاضي؛ وخلي السنابت شغال كشبكة أمان
- السنابت بيمنع المسح الفاضي فقط. لو الـ API بعت وصف جديد غير فاضي، الاستبدال يتم

---

## حماية الوصف القصير v1.0 (`sokany-eg.com`) — منع ARP/API من مسح Short Description

ملف: [`sokany-protect-short-description-v1.0.php`](sokany-protect-short-description-v1.0.php)

### المشكلة
الداتا انتري بيكتب Short Description في ووردبريس، وبعد شوية يختفي. السبب الشائع: تكامل ARP/ERP يعمل تحديث Woo REST ويرسل `short_description` فاضي فيمسح الـ excerpt. مش من Tooliano storefront.

### التثبيت (Code Snippets — الموصى به)
1. على `sokany-eg.com` → Snippets → Add New
2. Title: `SOKANY Protect Short Description v1.0`
3. الصق محتوى الملف **بدون** سطر `<?php`
4. Run: **Everywhere**
5. Save & Activate
6. امسح كاش الموقع (Hostinger / LiteSpeed / أي كاش)

### بديل mu-plugin
1. ارفع الملف إلى `wp-content/mu-plugins/sokany-protect-short-description.php`
2. لو المجلد مش موجود أنشئه
3. تأكد إن أول سطر في الملف `<?php` موجود (في نسخة الريبو الملف يبدأ بتعليق؛ لو رفعت كـ mu-plugin أضف `<?php` في أول سطر)

### التحقق
1. افتح منتج → اكتب Short Description → حدّث
2. خلّي ARP يعمل sync (أو أي تحديث API)
3. الوصف لازم يفضل موجود
4. WooCommerce → **حماية الوصف القصير**: لو حصل منع مسح، هتشوف Product ID + URI + User Agent في السجل

### ملاحظات
- المسح اليدوي من شاشة المنتج في الأدمن **مسموح**
- للسماح بالمسح عبر API لمنتج نادر: meta `_sokany_allow_clear_short_description` = `yes`
- بعد ما تعرف مصدر المسح من السجل، أصلّح إعدادات ARP؛ وخلي السنابت شغال كشبكة أمان

---

## أوتليت v1.0 (`sokany-outlet-fields-v1.0.php`)

ملف: [`sokany-outlet-fields-v1.0.php`](sokany-outlet-fields-v1.0.php)

### التثبيت
1. Snippets → Add New → Title: `SOKANY Outlet Fields v1.0`
2. الصق المحتوى **بدون** `<?php`
3. Run: **Everywhere** → Save & Activate
4. يتأكد من وجود تصنيف منتج slug = `outlet` (أوتليت)

### رفع الموظف
- **قطعة فريدة:** منتج جديد → تصنيف أوتليت فقط → كمية 1 → صور → صندوق «أوتليت — العيب والخصم» → سعر عادي + Sale → نشر
- **موديل كتالوج:** افتح المنتج → أضف تصنيف أوتليت → اكتب العيب → Sale price → تحديث
- نسبة الخصم تظهر تلقائيًا على المتجر من فرق السعر العادي والتخفيض
- العرض للعميل: `https://tooliano.com/outlet` (وصفحة المنتج)

---

## 0) SOKANY Media Usage Badge v1.2 (`sokany-eg.com`) — ارتباط صور المكتبة

ملف: [`sokany-media-usage-badge-v1.2.php`](sokany-media-usage-badge-v1.2.php)  
(قديم — لا تفعّلي: v1.1 / v1.0)

### الطريقة الأسهل يومياً (بدون فتح روابط)

1. Media → Library → **List view**
2. بجانب أي صورة: اضغطي **فحص** → تظهر الشارة + اسم المنتج تحتها فوراً
3. أو حدّدي عدة صور → **فحص المحدد** (حد 5 لكل ضغطة)

### ماذا يفعل؟

- عمود **الارتباط** + ملاحظات ظاهرة تحت الشارة (بدون hover وبدون فتح المرفق)
- فحص AJAX لصورة واحدة أو للمحدد
- فلتر: مرتبطة / راجعي / غير مرتبطة
- صفحة **تقارير الارتباط** + CSV للدفعات الجماعية
- بدون حذف تلقائي وبدون فحص ثقيل عند فتح المكتبة

### التثبيت (استبدال v1.1 / v1.0)

1. Snippets → **عطّل أو احذف** أي `SOKANY Media Usage Badge` أقدم
2. Add New → Title: `SOKANY Media Usage Badge v1.2`
3. الصق محتوى `sokany-media-usage-badge-v1.2.php` **بدون** `<?php`
4. Run: **Only run in administration area**
5. Save & Activate
6. Media → Library → **List view** → فحص / فحص المحدد
---

## 1) SOKANY Contact Form v1.1.3 (`sokany-eg.com`)

ملف: [`sokany-contact-form-v1.1.3.php`](sokany-contact-form-v1.1.3.php)

### ماذا يفعل؟

- **نفس v1.1** (شكل الفورم + SMTP إلى `info@sokanyelmaghraby.com`)
- إصلاح خطأ «انتهت صلاحية الجلسة» الناتج عن كاش الصفحة
- بدون ميزات إضافية من v1.1.1 / v1.1.2

### التثبيت (مهم)

1. عطّل **كل** سنابتات Contact Form القديمة (v1.0 → v1.1.2)
2. Snippets → Add New → Title: `SOKANY Contact Form v1.1.3`
3. الصق الملف **بدون** `<?php`
4. غيّر `SOKANY_CF113_SMTP_PASS` لكلمة مرور بريد Hostinger
5. Run: **Run everywhere**
6. Save & Activate
7. امسح الكاش وافتح `/contact-us/` وأرسل رسالة تجريبية

---

## 2) CMaster Mobile Overflow Fix v1.0 (`cmaster-eg.com`)

### لو تستخدم HFCM (Header Footer Code Manager) — الموصى به عندك

ملف: [`cmaster-mobile-overflow-fix-v1.0-hfcm.html`](cmaster-mobile-overflow-fix-v1.0-hfcm.html)

1. احذف أي لصق PHP قديم من HFCM
2. HFCM → Add New
3. Snippet Type: **HTML**
4. Location: **Header**
5. Site Display: **Site Wide**
6. الصق محتوى ملف `-hfcm.html` كاملًا (style + script) **بدون أي PHP**
7. Active → Save → امسح الكاش واختبر الموبايل

### لو تستخدم بلجن Code Snippets (PHP)

ملف: [`cmaster-mobile-overflow-fix-v1.0.php`](cmaster-mobile-overflow-fix-v1.0.php)

1. Title: `CMaster Mobile Overflow Fix v1.0`
2. الصق الملف **بدون** `<?php`
3. Run: **Only run on site front-end**
4. Activate → امسح الكاش

> خطأ HFCM الأحمر يظهر لأنك لصقت PHP داخل HFCM. HFCM يقبل HTML/CSS/JS فقط.

---

## 2) Product Compare v1.1.3 (الحالي — الصق هذا)

ملف: [`sokany-product-compare-v1.1.3.php`](sokany-product-compare-v1.1.3.php)

### ماذا يفعل؟

- ديسكتوب: أيقونة مقارنة **ظاهرة دائمًا** فوق منطقة السوشيال الجانبية (ثابتة، بدون الاعتماد على selectors ضعيفة)
- موبايل: بجوار سوشيال الفوتر، ولو الفوتر مش موجود تظهر ثابتة أسفل الشاشة
- CSS/JS يُطبعان مباشرة في `wp_head` / `wp_footer` (أضمن من enqueue الفارغ)
- مزامنة زر المقارنة الأصلي للثيم + صفحة `/compare-products/`
- بدون زر إضافي داخل كارت المنتج

### التثبيت (مهم)

1. عطّل **كل** سنابتات المقارنة القديمة (v1.0 → v1.1.2)
2. Snippets → Add New (أو استبدل محتوى السنابت الحالي بالكامل)
3. Title: `SOKANY Product Compare v1.1.3`
4. الصق محتوى الملف **بدون** سطر `<?php`
5. Run: **Only run on site front-end**
6. Save & Activate
7. Settings → Permalinks → Save مرة واحدة
8. امسح كاش LiteSpeed/Cloudflare ثم Ctrl+F5

> هذا كود ووردبريس فقط — لا يحتاج Vercel.

---

## 3) Cart + Checkout Style v1.3 (الحالي)

ملف: [`sokany-cart-checkout-style-v1.3.php`](sokany-cart-checkout-style-v1.3.php)

### ماذا يفعل؟

- كل ميزات v1.2 (عرض 80vw + عمودين + إخفاء البلد + Select2 أسود + حفظ بيانات)
- جدول منتجات **أوردرك** يملأ عرض الصندوق بالكامل
- ترجمة: `Cash on delivery` → **الدفع عند الاستلام**
- ترجمة الشروط → **أوافق على الشروط والأحكام**
- إخفاء جملة دعوة مراجعة الطلب

### استبدال v1.2 / الأقدم

1. Snippets → عطّل أو احذف v1.2 (وأي أقدم)
2. Add New → Title: `SOKANY Cart Checkout Style v1.3`
3. الصق محتوى `sokany-cart-checkout-style-v1.3.php` **بدون** `<?php`
4. Run: **Only run on site front-end**
5. Save & Activate
6. امسح كاش LiteSpeed/Cloudflare
7. اختبر `/checkout/`

---

## 4) Lost Password OTP (احتياطي)

> **المفضّل الآن:** ارفع البلجن الصغير `dist/sokany-lost-password-otp.zip` بدل Code Snippets.

ملف السنابت (احتياطي): [`sokany-lost-password-otp.php`](sokany-lost-password-otp.php)
