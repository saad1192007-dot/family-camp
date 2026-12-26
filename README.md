# مخيم أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله

تطبيق ويب عائلي خاص بلقاء المخيم السنوي لمدة 3 أيام في حائل (حتى 40 عضواً، بتكلفة تشغيل 0 ريال)، مبني بالكامل بـ **HTML5 + CSS3 + Vanilla JavaScript (ES Modules)** و **Supabase Free Tier** (PostgreSQL + Auth + Storage + Row Level Security)، ومهيّأ للنشر المجاني عبر **GitHub Pages**.

---

## هيكل المشروع

```text
family-camp/
├── index.html                  # الصفحة الرئيسية (الواجهة الكاملة، الترحيب، الإعلانات، الأعضاء، المعرض عند تفعيله)
├── members.html                # دليل الأعضاء النشطين، حالات الحضور، وتعديل الملف الشخصي
├── gallery.html                # معرض الذكريات المحمي بروابط موقّعة مؤقتة (يُفتح/يُغلق من الإدارة)
├── announcements.html          # إعلانات وتوجيهات المخيم
├── login.html                  # تسجيل الدخول، إنشاء حساب (بانتظار الموافقة)، واستعادة كلمة المرور
├── shopping.html               # إدارة المقاضي والمصروفات التقديرية والفعلية (حصري للمشرفين)
├── dashboard.html              # لوحة التحكم الإدارية + المعاينة المباشرة + سجل التدقيق
├── css/
│   ├── style.css
│   ├── navbar.css
│   ├── homepage.css
│   ├── members.css
│   ├── gallery.css
│   ├── dashboard.css
│   └── responsive.css
├── js/
│   ├── config.js               # إعدادات Supabase والروابط الافتراضية
│   ├── supabase.js             # عميل Supabase والروابط الموقّعة وترجمة الأخطاء
│   ├── auth.js                 # تسجيل الدخول والتسجيل واستعادة كلمة المرور
│   ├── permissions.js          # حراس الواجهة لحالات الحساب (pending / active / suspended)
│   ├── main.js                 # الهيكل المشترك، الشريط العلوي، ضغط الصور، ومنطق الرئيسية
│   ├── members.js
│   ├── gallery.js
│   ├── announcements.js
│   ├── shopping.js
│   └── dashboard.js
├── assets/
│   ├── logo/camp-logo.svg
│   ├── images/hail-hero.svg
│   ├── images/avatar-placeholder.svg
│   ├── images/photo-placeholder.svg
│   ├── icons/favicon.svg
│   └── fonts/fonts.css
└── database/
    ├── schema.sql              # 1) الجداول، القيود، مشغّلات الحماية، وسجل التدقيق
    ├── policies.sql            # 2) دوال التحقق وسياسات Row Level Security
    └── storage.sql             # 3) حاويات التخزين وسياسات storage.objects
```

---

## خطوات الإعداد والتشغيل (Supabase Free + GitHub Pages)

### 1) إنشاء مشروع Supabase مجاني
1. أنشئ حساباً مجانياً على [Supabase](https://supabase.com) ثم أنشئ مشروعاً جديداً (اختر أقرب منطقة جغرافية متاحة).
2. من القائمة الجانبية افتح **SQL Editor** ونفّذ ملفات قاعدة البيانات **بهذا الترتيب الإلزامي**:
   1. `database/schema.sql`
   2. `database/policies.sql`
   3. `database/storage.sql`

> جميع الملفات مكتوبة بشكل آمن لإعادة التشغيل (`IF NOT EXISTS` / `CREATE OR REPLACE` / `DROP POLICY IF EXISTS`).

### 2) ربط الواجهة الأمامية بـ Supabase
1. من **Project Settings → API** في Supabase انسخ:
   - **Project URL**
   - **anon / public key** (المفتاح العام فقط — **يُمنع منعاً باتاً** وضع مفتاح الإدارة السري `service_role` في ملفات الواجهة الأمامية).
2. افتح الملف [`js/config.js`](./js/config.js) واستبدل القيمتين:
   ```js
   export const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
   export const SUPABASE_ANON_KEY = 'YOUR-SUPABASE-ANON-PUBLIC-KEY';
   ```
3. (اختياري) عدّل `DEFAULT_MAP_URL` إلى رابط إحداثيات موقع المخيم في حائل على خرائط Google، كما يمكنك تعديله لاحقاً في أي وقت من لوحة التحكم.

### 3) ضبط روابط المصادقة واستعادة كلمة المرور (Auth Redirect URLs)
من لوحة Supabase اذهب إلى **Authentication → URL Configuration**:
- **Site URL**: ضع رابط موقعك على GitHub Pages، مثال:
  `https://<username>.github.io/<repo-name>/`
- **Redirect URLs**: أضف الروابط التالية:
  - `https://<username>.github.io/<repo-name>/login.html`
  - `https://<username>.github.io/<repo-name>/login.html?mode=recovery`
  - (للتجربة المحلية اختيارياً): `http://localhost:5500/login.html` و `http://localhost:5500/login.html?mode=recovery`

### 4) إنشاء حساب وترقية أول مشرف (First Admin Promotion)
بسبب الحماية الصارمة ضد الترقية الذاتية، يُنشأ كل حساب جديد تلقائياً بدور `member` وحالة `pending`. لترقية أول مشرف:
1. افتح صفحة `login.html` وسجّل حسابك الأول عبر تبويب **"حساب جديد"** (وأكّد بريدك الإلكتروني إذا كان تأكيد البريد مفعّلاً في Supabase Auth).
2. افتح **Supabase SQL Editor** ونفّذ الأمر التالي (مع استبدال البريد ببريدك):
   ```sql
   SELECT public.promote_first_admin('admin@example.com');
   ```
   *(بديل مكافئ مباشر من SQL Editor)*:
   ```sql
   UPDATE public.profiles
   SET role = 'admin', account_status = 'active'
   WHERE lower(email) = lower('admin@example.com');
   ```
3. سجّل الدخول من `login.html` وستظهر لك فوراً صفحات **المقاضي** و **لوحة التحكم** في الشريط العلوي.

### 5) النشر المجاني على GitHub Pages
1. ارفع جميع ملفات هذا المجلد إلى مستودع GitHub (عام أو خاص بحسب خطة حسابك؛ للمستودع العام فإن GitHub Pages مجاني بالكامل مع HTTPS، ولا تتضمن ملفات الواجهة أي بيانات خاصة لأن جميع البيانات محمية خلف RLS).
2. من إعدادات المستودع افتح **Settings → Pages**.
3. تحت **Build and deployment** اختر:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` والمجلد `/ (root)` ثم احفظ.
4. خلال دقيقة سيصبح الموقع متاحاً عبر HTTPS، وجميع المسارات داخل الموقع نسبية (`./`) لتعمل بسلاسة تحت أي مسار فرعي مثل `/family-camp/`.

---

## نموذج التخزين والخصوصية (Storage Buckets)

| الحاوية (Bucket) | الوضع | الغرض | الحماية |
|---|---|---|---|
| `site-assets` | عام (`public = true`) | الشعار وخلفية الواجهة الرئيسية فقط | قراءة عامة، والرفع/التعديل/الحذف للمشرف النشط فقط |
| `avatars` | خاص (`public = false`) | الصور الشخصية لأفراد العائلة | تُعرض عبر روابط موقّعة مؤقتة (5 دقائق) للأعضاء النشطين فقط |
| `gallery-photos` | خاص (`public = false`) | صور وأغلفة ألبومات معرض الذكريات | تُعرض عبر روابط موقّعة مؤقتة، وتُحجب تماماً عن الأعضاء العاديين عند إغلاق `gallery_enabled` |

---

## التحقق اليدوي من سياسات الأمان (RLS Verification)

يمكنك التحقق من صلابة السياسات بعد التشغيل عبر هذه الاختبارات:
1. **منع الترقية الذاتية**: سجّل دخولك كعضو عادي (`member`) وحاول من وحدة تحكم المتصفح تنفيذ تحديث لعمود `role = 'admin'` أو `account_status = 'active'` على جدول `profiles` — يجب أن يرفضه PostgreSQL برسالة خطأ صلاحية (`42501`).
2. **حماية آخر مشرف نشط**: حاول سحب صلاحية المشرف الوحيد أو إيقاف حسابه أو حذفه — يجب أن يمنعه مشغّل `protect_profile_security()`.
3. **عزل جدول المقاضي (`shopping_items`)**: سجّل دخولك كعضو عادي وحاول فتح `shopping.html` أو استدعاء `supabase.from('shopping_items').select('*')` — يجب أن تعيد قاعدة البيانات صفراً من الصفوف وتمنع أي إدراج/تعديل.
4. **إغلاق المعرض الشامل (`gallery_enabled = false`)**: أغلق المعرض من لوحة التحكم ثم جرّب بحساب عضو عادي قراءة `albums` أو `photos` أو طلب `createSignedUrl` من `gallery-photos` — يجب أن تُمنع جميعها على مستوى قاعدة البيانات والتخزين.
5. **عزل الحسابات المعلقة والموقوفة**: أنشئ حساباً جديداً (حالته `pending`) وحاول قراءة `profiles` لغير صفك أو `announcements` — يجب ألا تظهر أي بيانات عائلية قبل اعتماد المشرف.

---

## ملاحظات مهمة حول الخطة المجانية في Supabase

- **إيقاف المشروع عند الخمول (Inactivity Pause)**: تقوم Supabase بإيقاف مشاريع الخطة المجانية تلقائياً بعد **7 أيام متواصلة بدون أي استعلام**. قبل موعد المخيم بأيام، افتح لوحة Supabase للتأكد من أن المشروع نشط (أو اضغط **Restore Project** في حال توقفه).
- **حدود التخزين والبيانات المجانية**: توفر الخطة المجانية 500 MB لقاعدة البيانات و 1 GB للتخزين؛ وبفضل **الضغط التلقائي للصور على جهاز المستخدم** (بصيغة WebP/JPEG مع إزالة EXIF)، يكفي 1 GB لآلاف الصور العائلية بسهولة تامة لتجمع من 40 عضواً.
- **حدود رسائل البريد الإلكتروني (Auth Emails)**: توفر خدمة البريد الافتراضية في Supabase عدداً محدوداً من الرسائل في الساعة (عادةً رسالتان إلى 4 رسائل/ساعة). إذا سيسجّل 40 عضواً في وقت متقارب، يُنصح إما بتعطيل خيار *Confirm email* مؤقتاً (مع الاعتماد على موافقة المشرف الإلزامية على كل حساب `pending`) أو ربط خادم SMTP مجاني (مثل Resend/Brevo) في **Authentication → SMTP Settings**.
