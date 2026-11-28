# Ehlaqly iPhone release

The iPhone build uses bundle ID `com.ehlaqly.app`. The initial release targets iPhone. The app starts on Explore, lets people browse and book, opens QR codes from the camera, and shares a booking ticket through the iOS share sheet. A local screen handles an unavailable connection.

## Build and test

Use macOS with Xcode 26 or later and Node 22. The iOS verification workflow builds an unsigned Release bundle.

```sh
cd ios-app
npm ci
npm run sync
npx cap open ios
```

In Xcode, pick the Ehlaqly Apple Developer team, run on a physical iPhone, then archive and upload a signed build to TestFlight. Test camera permission allowed and denied, a shop QR, a ticket QR under the ticket holder's account, ticket sharing, lost connection and retry, account deletion, and both customer and barber sign-in. A compatible iPhone with iOS 16 or later is needed for VisionKit scanning. Other supported iPhones can browse and book normally.

## App Review notes

- Review path for customers: Explore → shop → book a turn or choose a time → booking status. A synthetic shop and a password-based customer account should be available throughout review. A second synthetic account with an operating barber desk is needed to accept a booking and demonstrate chat. Supply credentials and example QR codes through the private App Review notes. Use an isolated appointment with no real people involved.
- The iPhone app uses Ehlaqly account credentials. The public website keeps its existing login choices.
- Haircuts are physical services. The iPhone companion shows an existing shop's plan name for reference and has no digital subscription checkout or purchase link. If Apple does not grant companion treatment for the business desk, resolve the billing classification before submission.
- Customer deletion is at Account → Delete account. Shop staff use Settings → Delete account. The admin work queue shows when each request arrived and uses the existing verified deletion flow. Assign the queue a reviewer and complete each request within the published 30-day window.
- Reporting and blocking are available on incoming chat messages and reviews. The administration reviews queue can hide content or close a report. Assign moderators and review the queue daily.
- Camera scan payloads are processed on the device. The app navigates only to an Ehlaqly shop or booking link from a scan. Background iPhone push requires a separate APNs setup. Existing in-app updates remain available.

## App Store Connect

- **Name:** احلقلي
- **Subtitle:** احجز دورك عند الحلاق
- **Category:** Lifestyle
- **Description:** اكتشف الحلاقين القريبين واحجز دورك أو اختار ميعاد يناسبك. تابع حالة الحجز واعرض تذكرتك، وامسح كود المحل بالكاميرا. الحلاق يقدر يدير الحجوزات والدور من الموبايل.
- **Privacy URL:** https://ehlaqly.com/privacy
- **Privacy choices URL:** https://ehlaqly.com/delete-account
- **Support URL:** https://ehlaqly.com/about

Complete the age questionnaire based on private messaging and public reviews. Capture screenshots from the signed TestFlight build with synthetic data. For App Privacy, reconcile the live settings and processor contracts before submitting. The app uses contact details, account identifiers, precise location and home-visit addresses when supplied, photos, booking and payment records, chat messages, reviews, and moderation/support data for app functionality. Check whether any configured diagnostics, search provider, or fraud-prevention data is retained and add the correct categories. Mark each response for collection, linking, purpose, and tracking according to actual use.

### Apple references

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [App Privacy disclosures](https://developer.apple.com/app-store/app-privacy-details/)
- [Account deletion requirements](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/)
- [Preparing for App Review](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/)
