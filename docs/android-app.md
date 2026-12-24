# أبليكيشن أندرويد (Capacitor)

الأبليكيشن الجديد في `android-app/` هو أبليكيشن أندرويد حقيقي بيفتح الموقع `https://ehlaqly.com` جوّاه.
مفيهوش شريط كروم، ولا رسالة «قيد التشغيل في Google Chrome». وأي تحديث في الموقع بيوصله لوحده.

- **الاسم:** `com.ehlaqly.app`، نفس اسم أبليكيشن جوجل بلاي القديم. لما يتوقّع بنفس ملف المفتاح، بيتسطّب فوق القديم كتحديث.
- **نسخة التجربة:** اسمها «احلقلي (تجربة)» (`com.ehlaqly.app.dev`)، وبتتسطّب جنب الأبليكيشن العادي. محتاج تسمح بتسطيب التطبيقات من مصادر غير معروفة.

## البناء (أوتوماتيك على GitHub)

أي تعديل في `android-app/` بيشغّل **Actions ← Android app** على GitHub، وتقدر تشغّله بإيدك بزرار **Run workflow**.
بعد ما يخلص، الملفات بتنزل من صفحة التشغيل نفسها تحت **Artifacts**:

| الملف | امتى بيطلع |
|---|---|
| `ehlaqly-test-N.apk` | دايمًا. نسخة تجربة. |
| `ehlaqly-N.apk` | بس لما أسرار ملف المفتاح تكون متضافة. ده اللي يتحط على `/app`. |
| `ehlaqly-N.aab` | بس لما أسرار ملف المفتاح تكون متضافة. ده اللي يترفع على جوجل بلاي. |

## 1. أسرار ملف المفتاح (إنت، مرة واحدة)

ملف المفتاح وكلمة السر ما يتحطوش في الكود أبدًا. بيتحطوا كأسرار في GitHub:
**الريبو ← Settings ← Secrets and variables ← Actions ← New repository secret**

1. افتح PowerShell وشغّل السطر ده. هو بينسخ ملف المفتاح بصيغة نص للـ clipboard، من غير ما يظهر على الشاشة:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Desktop\New folder\احلقلي - Google Play package\signing.keystore")) | Set-Clipboard
   ```
2. اعمل سر اسمه `ANDROID_KEYSTORE_BASE64`، والصق فيه (Ctrl+V).
3. افتح ملف `signing-key-info.txt` اللي في نفس الفولدر، وخد منه:
   - `ANDROID_KEYSTORE_PASSWORD`: كلمة سر ملف المفتاح (Key store password).
   - `ANDROID_KEY_ALIAS`: اسم المفتاح (Key alias).
   - `ANDROID_KEY_PASSWORD`: كلمة سر المفتاح (Key password).
4. ارجع لـ **Actions ← Android app ← Run workflow**.

## 2. الإشعارات (Firebase، إنت، مرة واحدة)

جوّا الأبليكيشن، إشعارات المتصفح مش بتشتغل. الإشعارات بتوصل عن طريق Firebase، ولحد ما تتظبط بتفضل مقفولة.
الأبليكيشن نفسه شغال عادي من غيرها.

1. افتح https://console.firebase.google.com واعمل مشروع اسمه `ehlaqly` (من غير Google Analytics).
2. **Add app ← Android**، واكتب الـ package name: `com.ehlaqly.app`. نزّل ملف `google-services.json`.
3. في GitHub اعمل سر اسمه `FIREBASE_GOOGLE_SERVICES_JSON`، والصق فيه كل اللي جوّا الملف.
4. في Firebase: **Project settings ← Service accounts ← Generate new private key**. هينزل ملف JSON.
5. في Railway: **الخدمة `ehlaqly` ← Variables**، وضيف `FIREBASE_SERVICE_ACCOUNT`، والصق فيه كل اللي جوّا الملف ده.
   - ده مفتاح سري: ما تبعتوش لحد، وما تحطوش في الكود.
6. شغّل **Run workflow** تاني، واعمل نشر للموقع.

## ملاحظات للمطوّر

- **الإعدادات:** `android-app/capacitor.config.json`. فيه `server.url`، ودومين الموقع في `allowNavigation`؛ أي لينك بره الدومين ده بيفتح بره الأبليكيشن.
- **الأيقونات:** بتتعمل من `public/icons/maskable-512.png` بالأمر `powershell -File android-app/make-icons.ps1`.
- **الموقع جوّا الأبليكيشن:**
  - الموقع بيعرف إنه جوّا الأبليكيشن عن طريق `window.Capacitor` (`src/lib/native.ts`).
  - الإشعارات بتشتغل بس لو الأبليكيشن اتبنى ومعاه Firebase. ساعتها CI بيضيف `EhlaqlyFCM` للـ user agent.
  - لو الإشعارات اشتغلت من غير Firebase، الأبليكيشن بيقفل.
- **الموقع (GPS):** `EhlaqlyLocationPlugin.java` بيقول للموقع حالة الإذن وخدمة الموقع، وبيفتح شاشة الإعدادات المناسبة. النسخ القديمة من غيره شغالة، بس بتشرح مكان الزرار بدل ما تفتحه (`src/lib/location-status.ts`).
- **السيرفر:** `src/lib/server/fcm.ts`، وبيبعت لتوكنات `push_tokens` من `/api/push/flush`.
- **ربط اللينكات:** `public/.well-known/assetlinks.json` فيه بصمتين: بصمة ملف المفتاح بتاعنا (للـ APK اللي بيتنزل من `/app`)، وبصمة مفتاح جوجل (Play App Signing، للنسخة اللي من جوجل بلاي). البصمة التانية من Play Console ← توقيع التطبيق.
- **جوجل بلاي:** حساب المطوّر MEDIA ZONE (شخصي)، والتطبيق «احلقلي» `com.ehlaqly.app`. أول نسخة (110) اترفعت على الاختبار الداخلي. قبل النشر للناس لازم اختبار مغلق مع 12 شخص لمدة 14 يوم، وصفحات «محتوى التطبيق» وبطاقة المتجر.
- **الأسرار:** لو ملف المفتاح أو كلمات السر اتلصقوا غلط، شغّل `scripts/copy-signing-secrets.ps1`. بينسخ كل سر للـ clipboard ويفتح صفحته في GitHub. البناء بيطبع أطوال الأسرار بس (المفتاح 3556) عشان يبان لو فيه لصق غلط.
- **رقم النسخة:** `versionCode` = 100 + رقم تشغيل الـ workflow، فكل بناء رقمه أكبر من اللي قبله.
- **تنبيه التحديث:** الأبليكيشن القديم بيظهر فيه «فيه نسخة جديدة» ومعاه لينك Google Play. بعد ما النسخة الجديدة تظهر للناس على صفحة المتجر (مش قبلها)، حط رقمها في `ANDROID_PLAY_BUILD` في `src/lib/android-update.ts` وانشر الموقع. رقم النسخة اللي على أي موبايل مكتوب آخر صفحة «حسابي» بين قوسين.
