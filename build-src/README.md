# عروض — اكتشف عروض المتاجر القريبة منك

واجهة ويب تجريبية عربية باتجاه RTL، مناسبة للجوال وسطح المكتب. تعمل ببيانات تجريبية من دون حساب أو إعداد خلفي.

## التشغيل

شغّل خادم Vite المحلي داخل هذا المجلد، ثم افتح `http://127.0.0.1:4174`. يستمع الخادم على الشبكة المحلية أيضاً؛ افتح عنوان IPv4 لجهازك متبوعاً بـ`:4174` على هاتف متصل بالشبكة نفسها:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

اترك نافذة الخادم مفتوحة أثناء المعاينة، واضغط `Ctrl+C` لإيقافه. يحتاج المشروع إلى Node.js وملفات الاعتماد (`npm install`) لأن Vite يحل وحدات JavaScript المستخدمة في الواجهة.

فتح `index.html` مباشرة أو تقديم الملفات بخادم ثابت بسيط قد يمنع تحميل وحدات JavaScript الخارجية. استخدم `start.ps1` أو `npm run dev`.

## تجربة الواجهات

- يبدأ التطبيق بشاشة اختيار الدور. الزبون يتصفح دون حساب، بينما بوابة التجار ولوحة الإدارة تتطلبان تسجيل الدخول.
- في وضع المعاينة استخدم `merchant@wafra.demo` / `DemoMerchant!2026`. لوحة المدير تظهر فقط على `/admin-portal-secret`، وبيانات المعاينة المؤقتة `admin@wafra.demo` / `DemoAdmin!2026`.
- إنشاء متجر تجريبي يعرض رمز OTP محلياً على الشاشة (ولا يرسل بريداً) ثم يضع الطلب في قائمة مراجعة الإدارة. وافق عليه من حساب المعاينة لتجربته كمتجر ظاهر.
- لوحة التاجر تدعم إضافة العروض وتعديلها ومخزون `+` و`−`. الوصول إلى صفر يخفي العرض. تفاصيل المتجر توفر اتجاهات الخرائط وواتساب، وبطاقات العروض توفر المشاركة والعد التنازلي عند تعيين الانتهاء.
- بيانات المعاينة محفوظة في `localStorage` على الجهاز نفسه وتشمل الملفات والعروض والطلبات والشرائح، ولا تنتقل إلى جهاز آخر. بيانات المدير التجريبية ظاهرة في تطبيق الواجهة ولا تصلح للحماية الفعلية؛ استبدلها بمصادقة Supabase قبل النشر العام.

## Capacitor وأندرويد

المشروع يضم إعداد Capacitor 8 وVite وإضافتي GPS والكاميرا. يلزم Node.js 22 أو أحدث، وAndroid Studio مع Android SDK لإنشاء تطبيق أندرويد. بعد تثبيت المتطلبات:

```powershell
npm install
npm run android:setup
```

للتحديث بعد تعديل الواجهة:

```powershell
npm run android:sync
```

ينشئ `android:setup` مجلد `android/` ويضيف أذونات الموقع والكاميرا إلى `AndroidManifest.xml`. اختيار الصور يستخدم Photo Picker الخاص بأندرويد، فلا يحتاج إلى إذن قراءة كامل لمكتبة الصور. يطلب النظام أذونات الموقع أو الكاميرا عند استخدام الميزة.

لإنشاء APK تجريبي للتثبيت على جهاز:

```powershell
npm run android:apk
```

الملف الناتج: `android/app/build/outputs/apk/debug/app-debug.apk`.

لإنشاء AAB للنشر، افتح مجلد `android/` في Android Studio، ثم اختر **Build > Generate Signed Bundle / APK > Android App Bundle**. أنشئ keystore واحتفظ به وكلمة مروره في مكان آمن؛ يستخدم Google Play حزمة AAB موقّعة.

التسجيل بحساب التاجر وإنشاء الملف هنا للمعاينة فقط، وكذلك حفظ العروض محلي في الذاكرة أثناء الجلسة. ربط الدخول والحفظ الفعليين ما زال يحتاج إعداد Supabase وسياسات RLS المناسبة.

## ربط Supabase والمصادقة الفعلية

1. أنشئ مشروع Supabase ونفّذ `supabase-schema.sql` ثم `supabase-migration-otp-approval.sql` في SQL Editor.
2. فعّل تأكيد البريد الإلكتروني في إعدادات Auth، واضبط قالب رسالة التسجيل ليحتوي `{{ .Token }}` حتى يرسل رمز OTP. إعداد SMTP مخصص مطلوب للتشغيل الفعلي خارج حدود الإرسال التجريبية لدى Supabase.
3. في التطوير المحلي، ضع `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` في ملف `.env.local`. للبناء عبر GitHub Actions، أضف القيمتين كـ Repository secrets بالاسمين نفسيهما. لا تضع `service_role` في الواجهة.
4. أنشئ مستخدم المدير من Auth (مع تأكيد البريد)، ثم أنشئ ملفه وامنحه دور الإدارة من SQL Editor أو خادم موثوق:

```sql
insert into public.profiles (id, role, name, email, is_active)
select id, 'admin', coalesce(raw_user_meta_data->>'full_name', 'مدير المنصة'), email, true
from auth.users where email = 'admin@example.com'
on conflict (id) do update set role = 'admin', is_active = true;
```

لا توجد صفحة تسجيل عام للمدير.

بعد تأكيد الرمز ينشئ التطبيق طلباً بحالة `pending_review`. سياسات RLS تحصر عرض المتاجر والعروض العامة في المتاجر المعتمدة، وتسمح للمدير بمراجعة الطلبات. عند غياب مفاتيح Supabase يعمل التطبيق محلياً ببيانات المعاينة ورمز OTP محلي غير مرسل بالبريد.

عند ضبط Pages في إعدادات المستودع على **GitHub Actions**، ينشر سير العمل `.github/workflows/deploy-web.yml` نسخة الويب تلقائياً. ويبني `.github/workflows/build-android.yml` ملف Debug APK ويرفعه كـ artifact وينشئ إصدار GitHub جديداً يحتوي `orood-app-debug.apk`.
