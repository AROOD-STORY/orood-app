# OROOD project status

## Completed in this revision
- Admin offer, banner, and notification inserts now generate text IDs and preserve existing IDs during edits.
- Notification audience handling hides and clears the store selector for global/customer messages and requires a store for merchant messages.
- Google OAuth uses `prompt: select_account` in the admin and merchant flows.
- Merchant signup drafts persist per user and restore text fields without touching image inputs.
- Explicit `?view=customer` and `?view=merchant` routes are honored after session bootstrap and cleaned from the URL; merchant sessions remain active while browsing as a customer.
- Removed the hard-coded merchant `+2 this week` statistic.
- Added `build-src/supabase-repair-v3.sql` with repeatable text ID defaults, tolerant admin identity checking, the exact store application RPC signature, and schema reload.
- Applied the concise equivalent SQL in Supabase SQL Editor and independently verified `is_admin`, `is_orood_admin`, `submit_store_application`, and ID defaults.
- Re-ran the Realtime publication refresh in Supabase; the editor returned `Success. No rows returned`.
- Follow-up commit `30fd532` scopes notification drafts to their own draft key.

## Verification
- `node --check build-src/public/admin-95.js` passed.
- `node --check build-src/auth-enhancements.js` passed.
- `node --check build-src/app.js` passed.
- `pnpm run build` passed, including `create-pages-404.mjs`.
- `git diff --check` passed.

## Not proven in this session
- A live Google OAuth round trip and authenticated admin UI session.
- Android native GPS permission and Storage upload on a physical device.
- A full production merchant approval and customer propagation scenario with new test data.

## Notification repair v4
- Fixed trg_notify_new_offer schema mismatch and unified notification audience filtering.
## Storage repair v5
- Root cause: storage.objects policies evaluated storage.foldername(s.name) instead of storage.objects.name, so merchant uploads failed RLS. Corrected policies to evaluate the object path and constrain stores/{storeId}/{offers|cover|banners}.

## Phase 2 — customer home, stores, and product cards
- Reworked the customer home into a dark mobile-first layout with search, today strip, horizontal categories, rotating banners, filter tabs, compact approved-store rows, and a four-item bottom navigation.
- Added store detail presentation with cover, logo, verified metadata, directions, internal search, category tabs, and a two-column offer grid.
- Product imagery uses contain sizing with a clean background; offer cards show discount, old/new prices, remaining quantity, countdown, favorite, and share actions.
- Store offer counts are synchronized after live data loading; missing distance and rating data now display explicit unavailable states.
- Built with local Vite after pnpm network access was unavailable; root Pages artifacts were synchronized.

## Phase 2 verification
- `node --check build-src/app.js` passed.
- `node --check build-src/auth-enhancements.js` passed.
- Local Vite build and Pages 404 generation passed.
- `git diff --check` pending after final artifact sync.

## Phase 3 — profile and location
- Added a local visitor account page with avatar choices, name, optional phone and age, address description, saved location summary, support, notifications, merchant entry, favorites, and local data removal.
- Added a location editing flow with GPS accuracy settings (high accuracy, 15 second timeout, zero cache), deferred save, manual address description, and fallback messaging when GPS or reverse geocoding fails.
- Preserved visitor browsing without authentication and kept profile/location data local.

## Phase 3 verification
- `node --check build-src/app.js` passed.
- `node --check build-src/auth-enhancements.js` passed.
- `git diff --check` passed.

## Phase 4 — search, favorites, and assistant
- Added a dedicated search modal with store/product tabs, Arabic text matching across names, descriptions, categories, and areas, category chips, recent query state, and sorting by nearest, price, discount, and newest.
- Kept favorites split between stores and offers with local persistence and immediate heart updates.
- Expanded the Arabic assistant with live offer/store matching, nearest, cheapest, largest discount, open store, today offers, product lookup, and clickable result cards.
- Added four-item bottom navigation routes for home, offers, favorites, and account.
- Preserved notifications, realtime refresh, Google OAuth, merchant/admin routes, and local visitor browsing.

## Phase 4 verification
- `node --check build-src/app.js` passed.
- `node --check build-src/auth-enhancements.js` passed.
- `git diff --check` passed.
- Local Vite build and Pages 404 generation passed.
- Root Pages artifacts synchronized after the local build.

## Phase 5 — merchant workspace
- Continued the shared Leaflet location picker with OpenStreetMap tiles, draggable marker, map click selection, GPS update, and deferred save behavior.
- Improved merchant workspace presentation with product search and filters for all, active, ended, sold out, and paused offers; mobile offer tables become responsive cards.
- Kept merchant quantity controls, edit/delete/toggle actions, image upload path, drafts, Realtime refresh, approval states, and Google OAuth intact.
- Merchant statistics remain sourced from loaded offers; unavailable metrics are not treated as confirmed values.

## Phase 5 verification
- JavaScript syntax checks passed for app, auth enhancements, and admin files.
- `git diff --check` passed.

## المرحلة السادسة — لوحة الأدمن وإدارة البنرات

- تم تطوير بطاقات الإحصاءات الحقيقية للمتاجر والمنتجات والعروض المنتهية والبنرات والإشعارات، مع إبقاء الاعتماد عبر RPC والتحقق الحالي من هوية الأدمن وRealtime.
- أضيف بحث محلي وفلاتر حالة للمتاجر والعروض، وأضيف محرر بنر مع معاينة مباشرة، نوع صورة فقط أو صورة مع سعر، مقاس مقترح، ربط متجر/عرض، رفع صورة كاملة، ترتيب، وتحقق من السعر والخصم.
- الحفظ يستخدم أعمدة البنرات المتاحة في build-src/supabase-migration-final.sql: title/description/discount_percent/category_name/emoji/image/target_store_id/old_price/new_price/offer_id/is_active/sort_order. لم تُنفذ تغييرات على قاعدة البيانات الحية.
- متطلبات معلقة تحتاج migration منفصلاً قبل تفعيلها: نمط/مقاس البنر، خيارات إظهار وموضع السعر والخصم ولون النص، جدولة الظهور، اختيار شريط صغير مقابل بانر كبير، وتفضيلات عرض البنر. قيم النموذج الحالية للعرض/المعاينة فقط حيث لا يوجد لها عمود تخزين أو مستهلك في واجهة الزبون.
- لا تزال إدارة التصنيفات وإعدادات التطبيق بحاجة إلى مخطط وواجهات صريحة؛ لم تُخترع بيانات أو جداول خلال هذه المرحلة.
- الفحوص الناجحة: node --check لملفات JavaScript المعدلة، git diff --check، بناء Vite المحلي، إنشاء dist/404.html، ومزامنة مخرجات dist إلى جذر النشر.

## المرحلة السابعة — ترقية مخطط v6 وربط البيانات

- أضيف `build-src/supabase-upgrade-v6.sql` كترحيل إضافي قابل لإعادة التشغيل. يحافظ على المعرّفات النصية والجداول الحالية، يضيف التصنيفات والتقييمات وحالة قراءة الإشعارات وإعدادات التطبيق وحقول جدولة/تنسيق البنرات، ويفعّل RLS وسياسات الملكية وRealtime دون تطبيقه على قاعدة الإنتاج.
- رُبطت واجهة التطبيق بالتقييمات الحقيقية من 1 إلى 5 مع تعليق اختياري، قيد تقييم واحد لكل متجر وحساب، منع تقييم التاجر لمتجره عبر trigger/RLS، وحساب المتوسط والعدد من السجلات المرئية.
- رُبطت جدولة البنرات ونمط الصورة/السعر والشريط الصغير وأماكن السعر والخصم ولون النص بالحفظ والقراءة، مع تصفية البنرات غير المجدولة في واجهة الزبون.
- أضيف تحميل أولي للتصنيفات والإعدادات والتقييمات وقراءة الإشعارات لكل مستخدم، مع الحفاظ على Google OAuth والتصفح دون تسجيل ورفع الصور.

## المرحلة السابعة verification

- `node --check` مرّ على `build-src/app.js` و`build-src/auth-enhancements.js` و`build-src/supabase.js`.
- تمت مراجعة SQL v6 دون تشغيله على قاعدة البيانات الحية.

## المرحلة الثامنة — فحص البناء واللقطات

- نجح Vite المحلي مباشرة عبر `node node_modules/vite/bin/vite.js build --emptyOutDir=false` بعد تعذر تنزيل الحزم عبر pnpm بسبب صلاحيات الشبكة.
- أُنشئت `build-src/dist/404.html`، وزُمنت `index.html` و`404.html` و`assets/` المطلوبة إلى جذر النشر.
- `git diff --check` مرّ بعد مزامنة المخرجات.
- لم يثبت في هذه البيئة اتصال Google OAuth أو جلسة Supabase موثقة أو كتابة بيانات اختبار حية؛ لم تُعدل قاعدة البيانات ولم يُنفذ push.

- تم فحص التطبيق المحلي عند 360/390/412/430 بكسل عبر متصفح محلي. أُنشئ تقرير المراجعة في `E:/عروض/Orood-Review/phase8`; لم تُحفظ صور PNG فعلية: واجهة الالتقاط والمتصفح headless المتاحان لم يُرجعا ملفات قابلة للكتابة، لذلك لم تُدّعَ مقارنة بصرية كاملة.
- أعيد بناء Vite بعد تصحيح ربط التقييمات وجدولة البنرات، وزُمنت الأصول الجديدة إلى جذر النشر.

## المرحلة التاسعة — تدقيق لوحة التاجر

- تمت مراجعة المسارات الفعلية في `build-src/auth-enhancements.js`: بحث عروض التاجر، فلاتر النشطة والمنتهية والنافدة والمتوقفة، تحديث الكمية، ساعات العمل، حالة الاعتماد، تعديل بيانات المتجر والغلاف، ورفع صور العروض عبر الضاغط الحالي.
- لم تُنسخ وحدات kit إلى المشروع لأن التنفيذ الحالي أكمل ويرتبط بواجهات البيانات والملكية الفعلية؛ تجنبنا إنشاء واجهة تاجر ثانية أو تغيير مخطط قاعدة البيانات.
- لم تُجرَ كتابة قاعدة بيانات حية أو تغيير OAuth/RLS.

## المرحلة العاشرة — اختبار الخروج والمزامنة

- نجحت فحوص `node --check` لملفات التطبيق والتاجر والأدمن، ونجح `git diff --check`.
- نجح `node test.mjs` داخل الحزمة (`OK` و`GPS mock OK`) دون اتصال خارجي.
- نجح بناء Vite المحلي وإنشاء `dist/404.html`، ثم زُمنت `index.html` و`404.html` و`assets/` إلى جذر النشر حسب آلية المشروع.
- لم تُستخدم قاعدة البيانات الحية، ولم يُنفذ `git push` أو نشر. لم يُشغّل اختبار متصفح تفاعلي جديد؛ تبقى مراجعة جلسات OAuth وSupabase وGPS الأصلي والرفع على جهاز فعلي غير مثبتة.

## المرحلة الحادية عشرة — إصلاح عقد الواجهة وربط المرجع

- أضيف build-src/layout.css إلى مدخل build-src/index.html وربطت قواعده بعناصر DOM الفعلية.
- أضيفت decorateVisualContract() إلى build-src/auth-enhancements.js بعد كل رندر لتعيين سمات الواجهة للشاشة الفعلية النشطة مع إبقاء مسار المصادقة والرندر الموحد.
- ثُبتت خلفية الساحل المحلية coast-night.png عبر --coast.
- قُصت مراجع الشاشات الست إلى E:/عروض/Orood-Review/visual-fix/ref-*.png خارج المستودع.

## التحقق

- node --check app.js وnode --check auth-enhancements.js وnode --check scripts/create-pages-404.mjs مرّت.
- نجح بناء Vite المحلي وإنشاء dist/404.html.
- لم يتغير Supabase أو OAuth أو RLS ولم يُنفذ push.

## Current revision � unified theme and customer experience
- Added shared light and dark theme tokens for application surfaces, inputs, borders, text, icons, buttons, navigation, and mobile spacing.
- Kept the approved splash and welcome layouts and the transparent logo asset.
- Reworked the customer account screen with selectable SVG avatars, optional local photo upload, profile fields, saved location summary, coordinate-aware preview, map editing, and local persistence.
- Consolidated customer categories into one horizontal row and connected Offers in the four-section bottom navigation.
- Kept merchant product, image, quantity, store hours, and gateway behavior intact while applying shared surface styling.
- Updated the standalone admin OAuth callback to return to dmin-95.html and preserve independent authorization checks.

### Verification
- 
ode --check passed for uild-src/app.js, uild-src/auth-enhancements.js, and uild-src/public/admin-95.js using the existing local Node runtime.
- ite build passed and generated uild-src/dist/404.html.
- git diff --check passed.
- Vite remains available at http://172.20.1.18:4175/orood-app/.

### External configuration still required
- Supabase Auth must allow https://arood-story.github.io/orood-app/admin-95.html as a redirect URL. Add the local development callback used for testing if needed. Google OAuth provider settings must continue to use the Supabase project callback.
- No live Supabase settings, database records, firewall settings, or PWA launcher icons were changed.

## Current revision: unified theme and customer experience
- Added shared light and dark theme tokens for surfaces, inputs, borders, text, icons, buttons, navigation, and mobile spacing.
- Preserved the approved splash and welcome layouts and transparent logo asset.
- Redesigned the customer account with SVG avatars, local photo upload, profile fields, saved location summary, coordinate-aware preview, map editing, and local persistence.
- Kept one horizontal customer category row and connected Offers in the four-section bottom navigation.
- Applied shared surface styling while preserving merchant gateway and product management behavior.
- Updated the standalone admin OAuth callback to return to admin-95.html while preserving independent authorization checks.

### Verification
- Node syntax checks passed for app.js, auth-enhancements.js, and public/admin-95.js.
- Vite production build passed and generated dist/404.html.
- git diff --check passed.
- Vite remains available at http://172.20.1.18:4175/orood-app/.

### External configuration still required
- Supabase Auth must allow https://arood-story.github.io/orood-app/admin-95.html as a redirect URL. Add the local development callback used for testing if needed. Google OAuth provider settings must continue to use the Supabase project callback.
- No live Supabase settings, database records, firewall settings, or PWA launcher icons were changed.

## Selective visual rollback � 2027-01-01

- Restored the approved customer home proportions with one horizontal category row, compact cards, and four equal bottom navigation sections.
- Kept the transparent logo, SVG category icons, Offers navigation, search, filtering, and Supabase data behavior.
- Scoped profile color treatment to `.customer-profile-screen` so dark mode uses dark surfaces and readable text while light mode uses white cards and light inputs.
- Preserved the approved coastal welcome and splash designs; added viewport and safe-area sizing so the coastline fills mobile height without a dark strip.
- Merchant screens were not changed in this rollback.
- Admin Google OAuth remains standalone at `admin-95.html` and retains email plus `is_admin` authorization checks. Supabase still needs `https://arood-story.github.io/orood-app/admin-95.html` in the Auth redirect allowlist.

### Verification

- Node syntax checks passed for `build-src/app.js`, `build-src/auth-enhancements.js`, and `build-src/public/admin-95.js` using the existing local runtime.
- Vite production build passed and generated `build-src/dist/404.html`.
- `git diff --check` passed.
- Existing Vite preview responds with HTTP 200 at `http://172.20.1.18:4175/orood-app/`.
- Commit: `4004c76 fix: selectively restore customer visuals`.

## Merchant auth restoration and scoped customer polish � 2027-01-01

- Cause: the selective rollback removed the unified visual contract that previously colored merchant `.access-screen`, `.access-card`, fields, and primary buttons with the approved navy and turquoise treatment. Legacy green/light rules then won the cascade.
- Restored merchant auth styling through the scoped `.merchant-auth-screen` rules only. Login, registration, OTP, store creation, Google auth, validation, upload, location, and approval flows remain intact.
- Added mobile-first spacing, 50px inputs, single-column registration layout, safe-area padding, and a non-overlapping back button.
- Repaired customer bottom navigation SVG sizing and stroke rendering.
- Kept transparent header logos and scoped customer profile avatar/background improvements.
- Connected the header location control to the existing shared Leaflet picker used by the profile, preserving saved locations and manual/GPS marker selection.
- Replaced visible merchant approval status identifiers with natural Arabic wording where displayed.

### Verification

- JavaScript syntax checks passed for `build-src/app.js`, `build-src/auth-enhancements.js`, and `build-src/public/admin-95.js`.
- Vite production build passed and generated `build-src/dist/404.html`.
- `git diff --check` passed.
- Vite preview remains available at `http://172.20.1.18:4175/orood-app/` and returned HTTP 200.
- Commit: `9aff940 fix: restore scoped merchant auth design`.

Manual mobile verification is still recommended for merchant login, long registration scrolling, customer navigation, profile avatar selection, and the shared map picker at narrow viewport heights.
