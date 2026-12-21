# نقل الموقع لـ Railway (الداتابيز بتفضل على Supabase)

الموقع (Next.js) بيتنقل لـ Railway، وكل حاجة تانية بتفضل زي ما هي على Supabase: الداتابيز، والدخول، والصور، والتحديثات اللايف، والمهام اللي بتشتغل كل دقيقة.
الكود جاهز (`railway.json`، و`/api/health`، و`NEXT_PUBLIC_SITE_URL`).

## ليه محتاجين دومين خاص (مثلًا `ehlaqly.com`)

عنوان الموقع دلوقتي `ehlaqly.vercel.app`، وده ملك Vercel. لو نقلنا من غير دومين، العنوان هيتغير لعنوان تبع Railway، وساعتها:
- أكواد QR المطبوعة على أبواب المحلات هتفضل تفتح العنوان القديم.
- الأبليكيشن ولينكات «احجز تاني» والإشعارات مربوطين بالعنوان القديم.
- لو اشترينا دومين بتاعنا (حوالي 10 لـ 15 دولار في السنة)، أي نقلة بعد كده بتبقى تغيير DNS بس، والعنوان ميتغيرش تاني.

## خطواتك (مرة واحدة)

1. **الدومين:**
   - اشتري دومين من Namecheap أو Cloudflare (مثلًا `ehlaqly.com` أو `ehlaqly.app`)، وقولّي اسمه.
2. **حساب Railway:**
   - اعمل حساب على https://railway.com بحساب GitHub بتاعك، واختار خطة **Hobby** (5$ في الشهر).
3. **المشروع:**
   - من Railway: **New Project ← Deploy from GitHub repo ←** `mediazone2025-web/ehlaqly`.
   - من **Settings ← Region**: اختار **EU West (Amsterdam)**، عشان يبقى قريب من الداتابيز اللي في فرانكفورت.
4. **المتغيرات (Variables):**
   - انسخ كل المتغيرات من Vercel (**Project ← Settings ← Environment Variables**، الخاصة بـ Production) لـ Railway (**Variables ← Raw Editor**).
   - ما تبعتهاش في الشات، ولا تحطها في الكود.
   - ضيف كمان `NEXT_PUBLIC_SITE_URL=https://<الدومين بتاعك>`.
   - **ما تحطش** `OTP_DEV_ECHO`.
5. **ربط الدومين:**
   - من Railway: **Settings ← Networking ← Custom Domain**، واكتب الدومين.
   - Railway هيديك سجل CNAME، حطه عند الشركة اللي اشتريت منها الدومين.

## خطواتي بعد ما الدومين يشتغل على Railway

1. **Supabase:**
   - أضيف الدومين الجديد في Supabase (**Auth ← URL Configuration**).
   - أغيّر رابط المهمة اللي بتبعت الإشعارات كل دقيقة (pg_cron) للدومين الجديد. ده migration جديد.
2. **الأبليكيشن:**
   - أغيّر عنوان الموقع اللي الأبليكيشن بيفتحه، وأبني نسخة جديدة.
   - ملف `assetlinks.json` بيتنقل لوحده مع الموقع على الدومين الجديد.
3. **Vercel:**
   - يفضل شغال، بس كل اللي بيعمله إنه يحوّل `ehlaqly.vercel.app` للدومين الجديد.
   - كده أكواد QR القديمة واللينكات القديمة تفضل شغالة.
4. **واتساب:**
   - لو Meta اتظبطت، رابط الـ webhook يتغير للدومين الجديد.
5. **التجربة:** أجرب الدخول والحجز والإشعارات على الدومين الجديد، وأتأكد إن الموقع شغال، قبل ما أقفل أي حاجة على Vercel.

## للمطوّر

- **البناء والتشغيل:**
  - Railway بيبني بـ `npm run build` ويشغّل بـ `npm start`.
  - `next start` بياخد البورت من متغير `PORT` لوحده.
  - Railway بيتأكد إن الموقع شغال من `GET /api/health` قبل ما يحوّل الزباين للنسخة الجديدة.
- **الـ Headers:** اللي كانت في `vercel.json` (ملف `sw.js` وملف `assetlinks.json`) اتنقلت لـ `next.config.ts`، فبتشتغل على أي هوست.
- **كود الـ OTP التجريبي:** `OTP_DEV_ECHO` مقفول على Vercel وعلى Railway، وبيشتغل على جهاز المطوّر بس.

## الحالة (18 نوفمبر 2026)

- **المشروع:** اسمه `resourceful-charisma` في منطقة EU West. فيه خدمة واحدة اسمها `ehlaqly`، وبتتنشر لوحدها مع كل push على `main`.
- **العنوان المؤقت:** https://ehlaqly-production.up.railway.app، وشغال على الداتابيز الحقيقية.
- **المتغيرات:** 8 بس، الخاصة بالموقع. مفيش `NODE_ENV`، لأن npm ساعتها مش بيسطّب أدوات البناء.
- **إعدادات الخدمة:** Railway بطّل يقرا `railway.json` للخدمات الجديدة (Config as Code اتلغى). فحص الصحة (`/api/health`) والمنطقة متظبطين من لوحة Railway نفسها.
- **فولدر `video/`:** مش داخل في فحص الأنواع (tsconfig exclude)، لأن مكتبات Remotion مش متسطّبة على السيرفر.

## الحالة بعد الدومين (18 نوفمبر 2026)

- **الدومين:** `ehlaqly.com` متسجّل على Hostinger، والـ DNS بيتظبط من hPanel:
  - `@`: سجل ALIAS بيشاور على `ea5785wv.up.railway.app`.
  - `www`: سجل CNAME بيشاور على `twbfngu6.up.railway.app`.
  - سجلات `_railway-verify` و`_railway-verify.www`: سجلات TXT.
  - سجلات الإيميل بتاعة Hostinger (MX وSPF وDKIM وDMARC) زي ما هي.
- **حد الدومينات:** خطة Hobby بتسمح بدومينين خاصين بس، وهم الاتنين دول.
- **الإشعارات:** مهمة pg_cron اللي اسمها `ehlaqly-push` بتنده كل دقيقة على `https://ehlaqly.com/api/push/flush`.
- **متغيرات Vercel المحمية:** Vercel مش بيطلّع قيم المتغيرات المحمية (Sensitive)، وبيرجّع بدالها كلمة `[SENSITIVE]`. عشان كده `VAPID_PRIVATE_KEY` اتاخد من `.env.local`. `VAPID_SUBJECT` مش موجود على Railway، والكود بيستخدم عنوان الموقع بداله. `GOOGLE_MAPS_API_KEY` مش متحط.
- **العنوان القديم:** `ehlaqly.vercel.app` بيحوّل للدومين الجديد عن طريق `vercel.json`، ما عدا `/api` و`/.well-known`. التحويل بيشتغل بعد نشر على Vercel.

## الإيميل (18 نوفمبر 2026)

- **ليه Resend:** خطة Railway Hobby بتقفل منافذ SMTP، فالإيميلات بتطلع عن طريق **Resend** (HTTPS) من `no-reply@ehlaqly.com`.
- **حساب Resend:** متعمل بحساب GitHub بتاع صاحب المشروع. الدومين `ehlaqly.com` متأكد عليه، ومنطقته eu-west-1.
- **سجلات DNS في Hostinger:** `resend._domainkey` (TXT)، و`send` (CNAME لـ `send.forge.rmta.net`)، و`rsend` (CNAME لـ `rsend-euw1.forge.rmta.net`). سجلات إيميل Hostinger (MX/SPF) زي ما هي.
- **المفتاح:** `RESEND_API_KEY` في Railway هو المفتاح `ehlaqly-railway-2`، صلاحيته إرسال بس ومن `ehlaqly.com` بس.
- **متغيرات `SMTP_*`:** لسه موجودة في Railway، بس مش بتتستخدم طول ما `RESEND_API_KEY` موجود.
- **تجربة 18 نوفمبر:** كود تأكيد اتبعت لـ `ehlaqly@ehlaqly.com` ونجح.

## Google Places (صور وتقييمات المحلات)

1. تفعيل Places API (New) في المشروع المصرح به وضبط الفوترة والحصص وتنبيهات الاستهلاك في Google Cloud Console.
2. تقييد المفتاح على Places API (New)، وتقييد مصدر طلباته إذا كانت بيئة الاستضافة توفر عنوان خروج ثابتًا. حفظه في متغير السيرفر `GOOGLE_MAPS_API_KEY`.
3. **المتغير هو مفتاح التشغيل الوحيد:** بمجرد ضبط `GOOGLE_MAPS_API_KEY` في بيئة، تظهر بيانات Google لكل زوارها فورًا. لا يوجد متغير `GOOGLE_NEARBY_ENABLED` ولا مفتاح في لوحة الإدارة يتحكم فيها (الكود لا يقرأهما، رُوجع في 2026-12-21). لذلك يُضبط على Staging أولًا.
4. التحقق من الاستعلامات والحصة وإسناد المصدر ببيانات Google الحقيقية على Staging. لا يُضبط المفتاح على Production إلا بعد التحقق.
5. مراجعة مؤشرات Places API في Google Cloud. السيرفر يسجل حالة توقف المزود أو تجاوز الحصة فقط من دون المفاتيح أو إحداثيات العملاء في الرسالة. بيانات Google لا تُخزَّن في قاعدة التطبيق.

[دليل Nearby Search](https://developers.google.com/maps/documentation/places/web-service/nearby-search) · [إسناد Google Maps](https://developers.google.com/maps/documentation/places/web-service/policies)

## النشر بعد كل merge

الـ push على `main` مش بيتنشر لوحده. بعد كل merge افتح الـ service `ehlaqly` في Railway ← Deployments ← **Deploy**. لو فضل واقف على «Waiting for CI» والـ CI على GitHub أخضر، اضغط Ctrl+K ← «Deploy latest commit». استنى «Deployment successful» وبعدين اتأكد إن ehlaqly.com بيفتح.
