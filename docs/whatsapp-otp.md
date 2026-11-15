# كود التأكيد على واتساب (WhatsApp Cloud API من Meta)

احلقلي بيبعت كود من 6 أرقام على واتساب في حالتين:
- **حساب جديد:** الحساب مبيتعملش غير لما الكود يتكتب صح، والرقم بيتسجل «متأكد منه».
- **نسيت كلمة السر:** الكود + كلمة سر جديدة.

لحد ما الإعدادات دي تتحط، الحسابات الجديدة بتتعمل من غير كود (الرقم بيفضل «مش متأكد منه»)، و«نسيت كلمة السر» بيقول «كلّم الدعم».

## الحماية
- الكود صالح 10 دقايق، و5 محاولات بس، وبيتستخدم مرة واحدة.
- الكود نفسه مش متخزن، متخزن بصمة منه بس.
- كود واحد كل دقيقة للرقم، 3 كل ربع ساعة، 10 في اليوم.
- «نسيت كلمة السر» بيرد نفس الرد سواء الرقم عليه حساب أو لأ، عشان محدش يعرف مين متسجل.

## الإعداد (صاحب الحساب)

1. **حساب Meta Business:** https://business.facebook.com
2. **أبليكيشن:** https://developers.facebook.com ← My Apps ← Create App ← Business ← ضيف **WhatsApp**.
3. **رقم الإرسال:** WhatsApp ← API Setup ← Add phone number. لازم رقم **مش** متسجل على أبليكيشن واتساب العادي. هتأكده بكود SMS أو مكالمة.
4. **توثيق النشاط (Business verification):** من Business Settings ← Security Center. مطلوب عشان تبعت لأي رقم وتعلّي عدد الرسايل.
5. **قالب الرسالة:** WhatsApp Manager ← Message templates ← Create template
   - Category: **Authentication**
   - Name: `ehlaqly_code`
   - Language: **Arabic** (`ar`)
   - Code delivery: **Copy code**
   - ابعته للموافقة (عادة بيتوافق عليه بسرعة).
6. **مفتاح دائم:** Business Settings ← Users ← System users ← Add (Admin) ← Assign assets (الأبليكيشن + حساب واتساب) ← Generate token بالصلاحيات `whatsapp_business_messaging` و`whatsapp_business_management`.
7. **Phone number ID:** من WhatsApp ← API Setup.
8. **حط الإعدادات في Vercel بنفسك** (Project ← Settings ← Environment Variables ← Production). متبعتهاش في الشات:

| الاسم | القيمة |
|---|---|
| `WHATSAPP_TOKEN` | المفتاح الدائم من خطوة 6 |
| `WHATSAPP_PHONE_NUMBER_ID` | من خطوة 7 |
| `WHATSAPP_TEMPLATE` | `ehlaqly_code` |
| `WHATSAPP_TEMPLATE_LANG` | `ar` |
| `OTP_SECRET` | أي كلام عشوائي طويل (40 حرف أو أكتر) |

9. قولّي «حطيت الإعدادات» وأنا أنشر نسخة جديدة وأجرّب.

## التكلفة
Meta بتحاسب على كل رسالة كود (Authentication) حسب الدولة. لازم تضيف وسيلة دفع في Meta Business. شوف الأسعار: https://developers.facebook.com/docs/whatsapp/pricing
