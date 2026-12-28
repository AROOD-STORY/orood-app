# عروض

تطبيق عروض عربي متصل بـ Supabase. لا تُحمّل الواجهة متاجر أو عروضاً أو بنرات تجريبية؛ عند غياب إعداد Supabase تعرض الواجهة حالات فارغة بدلاً من بيانات محلية.

## التشغيل المحلي

```powershell
npm install
npm run dev
```

أنشئ `.env` من `.env.example` وأضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY`. لا تضع مفتاح `service_role` في الواجهة. يستخدم GitHub Actions أسرار المستودع بالاسمين نفسيهما للبناء والنشر.

## إعداد Supabase

نفّذ الملفات التالية في SQL Editor بالترتيب، بعد ضبط مشروع Supabase:

1. `supabase-schema.sql`
2. `supabase-migration-otp-approval.sql`
3. `supabase-migration-notifications.sql`
4. `supabase-migration-admin-login.sql`
5. `supabase-migration-live-sync.sql`
6. `supabase-migration-realtime.sql`
7. `supabase-migration-store-cover.sql`
8. `supabase-migration-no-profiles.sql`
9. `supabase-migration-final.sql` (ينشئ حاوية `orood-media` وسياساتها، ويفعّل Realtime، ويضبط صلاحيات الإدارة الكاملة)

لإنشاء حساب التاجر دون OTP، عطّل **Confirm email** ضمن إعدادات Supabase Auth لمزوّد Email. عند بقاء تأكيد البريد مفعلاً لن يسمح التطبيق بإنشاء المتجر قبل وجود جلسة Auth، ويعرض إرشاداً واضحاً.

تُربط حسابات التجار مباشرة بصفوف `public.stores` عبر `merchant_id`، وتُحفظ بيانات المالك في `owner_name` و`owner_email`. سجّل بريد المدير في `public.app_settings` ضمن `admin_email` / `admin_emails` أو استخدم `admin@orood.app`. لا توجد بيانات دخول افتراضية.

البيانات العامة تُقرأ من `stores` و`offers` و`banners` و`notifications`. لوحة الإدارة والتاجر تكتب مباشرة إلى Supabase، وتُحدّث الواجهات عبر Realtime مع إعادة الجلب عند عودة التطبيق إلى الواجهة. يجب أن تسمح سياسات RLS للمستخدمين المصرح لهم بالعمليات الملائمة لأدوارهم.

اختيار الصور يتم من منتقي الملفات/المعرض (`accept="image/*"`) دون فرض فتح الكاميرا. تُضغط جميع الصور على جهاز العميل بصيغة JPEG أقل من 80KB ثم تُرفع إلى bucket `orood-media` ضمن `stores/{storeId}/{cover|offers|banners}/{uuid}.jpg`، ويُحفظ رابط `publicUrl` فقط. تعرض البطاقات الصور بـ `loading="lazy"`.

## لوحة الإدارة المستقلة

لوحة الإدارة منفصلة تماماً عن تطبيق الزبون والتاجر ونسخة Android، ولا تظهر لها روابط أو أزرار داخل التطبيق. تصل إليها من:

- الويب: `https://arood-story.github.io/orood-app/admin-95.html`
- المصدر: `public/admin-95.html`

تسجّل الدخول بحساب إدارة Supabase المصرّح له في `admin@orood.app` أو في `public.app_settings` (`admin_email` / `admin_emails`). تتحكم هذه اللوحة في المتاجر والتجار والعروض والبنرات والإشعارات، مع تحديث فوري عبر Realtime.

## البناء

```powershell
npm run build
```

ينشر سير العمل `.github/workflows/deploy-web.yml` نسخة GitHub Pages، ويبني `.github/workflows/build-android.yml` ملف APK تجريبياً ويرفعه كـ artifact وإصدار GitHub.

## Android محلياً

يتطلب إنشاء APK محلياً Node.js 22 أو أحدث وAndroid Studio مع Android SDK. بعد تثبيت المتطلبات:

```powershell
npm run android:setup
```

لإنشاء APK تجريبي محلياً:

```powershell
npm run android:apk
```

يُحفظ APK في `android/app/build/outputs/apk/debug/app-debug.apk`. لبناء AAB موقّع للنشر على Google Play، افتح مجلد `android` في Android Studio واختر **Build > Generate Signed Bundle / APK > Android App Bundle**.
