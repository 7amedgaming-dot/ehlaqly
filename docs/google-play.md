# نشر احلقلي على Google Play

> **الوضع في ديسمبر 2026:** التطبيق منشور: https://play.google.com/store/apps/details?id=com.ehlaqly.app. النسخة الحالية Capacitor ([android-app.md](android-app.md))، وخطوات PWABuilder تحت للتاريخ بس.

الأبليكيشن على جوجل بلاي هو نفس الموقع ملفوف بطريقة جوجل الرسمية (Trusted Web Activity).
أي تحديث في الموقع بيوصل للأبليكيشن لوحده، من غير ما ترفع نسخة جديدة.

## اللي جاهز في الموقع

- ملف الأبليكيشن (manifest) فيه الاسم والألوان والأيقونات بكل المقاسات: `public/manifest.webmanifest` و`public/icons/`.
- Service worker بيخلي الأبليكيشن يفتح بسرعة، وفيه صفحة «مفيش إنترنت»، وجاهز للإشعارات: `public/sw.js`.
- صفحة سياسة الخصوصية: https://ehlaqly.com/privacy
- صفحة مسح الحساب (جوجل بتطلبها): https://ehlaqly.com/delete-account
- صفحة الشروط: https://ehlaqly.com/terms

## الخطوات

### 1. حساب Google Play Console (إنت)
1. ادخل https://play.google.com/console واعمل حساب مطوّر. الرسوم 25 دولار مرة واحدة.
2. جوجل هتطلب تأكيد شخصيتك (بطاقة أو باسبور) وتأكيد رقم موبايل.
3. **لو الحساب شخصي وجديد:** قبل ما تنشر للكل، جوجل بتطلب اختبار مقفول (Closed testing) مع **12 شخص على الأقل لمدة 14 يوم متواصلين**. ابدأ جمّع الـ 12 من دلوقتي (حلاقين وصحاب).
   لو هتعمل الحساب باسم شركة، الشرط ده مش مطلوب، بس محتاج رقم D-U-N-S للشركة.

### 2. بناء ملف الأبليكيشن (PWABuilder)
1. افتح https://www.pwabuilder.com وحط اللينك: `https://ehlaqly.com`
2. دوس **Package for stores** ← **Android** ← **Generate Package**.
3. الإعدادات:
   - **Package ID:** `com.ehlaqly.app` (مينفعش يتغير بعد النشر).
   - **App name:** احلقلي — **Short name:** احلقلي
   - **Host / Start URL:** زي ما هم.
   - **Signing key:** اختار «Create new». **احتفظ بملف المفتاح وكلمة السر في مكان آمن**؛ لو ضاعوا مش هتقدر تحدّث الأبليكيشن.
4. هتنزل ملف zip فيه: ملف `.aab` (اللي بيترفع على جوجل)، وملف المفتاح، وملف `assetlinks.json`.

> **اتعمل (15 نوفمبر 2026) — ده الباكدج النهائي لـ v1.0، متبنيش واحد جديد (المفتاح هيتغير):** الباكدج اتبنى بـ Package ID `com.ehlaqly.app`، والملف على سطح المكتب: `احلقلي - Google Play package.zip`. وملف `assetlinks.json` اترفع على الموقع، وجوجل أكدت الربط.

### 3. ربط الأبليكيشن بالموقع (أنا)
ابعتلي محتوى ملف `assetlinks.json` من الـ zip (مش ملف المفتاح). هحطه في الموقع على:
`https://ehlaqly.com/.well-known/assetlinks.json`
ده اللي بيخلّي الأبليكيشن يفتح بملء الشاشة من غير شريط المتصفح.

بعد ما ترفع على Play Console وتفعّل **Play App Signing**، جوجل بتدّيك بصمة SHA-256 تانية
(Setup ← App signing ← App signing key certificate). ابعتهالي هي كمان وهضيفها لنفس الملف.

### 4. رفع الأبليكيشن (إنت، وأنا أساعدك في الكلام)
في Play Console: **Create app** ← ارفع الـ `.aab` في **Testing ← Closed testing**، وضيف إيميلات الـ 12 شخص.

## نصوص المتجر وإجابات الاستبيانات والصور

كلها في مكان واحد عشان ما تختلفش: [google-play-listing.md](google-play-listing.md). الصور في [play/](play/).
