# Docs map

What each document is for. **Update only the trackers**; the rest are references you change when the thing they describe changes. Finished plans, old reports and old session prompts are in [archive/](archive/README.md): read them for history, never update them.

## Trackers (update in the same PR as the work)

| File | What it holds |
| --- | --- |
| [../HANDOFF.md](../HANDOFF.md) | Where the work stands right now and the next step. Short; replace, don't append. |
| [LAUNCH.md](LAUNCH.md) | Launch tasks L01–L10 with checkboxes and the dated execution log. **The one task tracker.** |
| [MASTER_REQUIREMENTS.md](MASTER_REQUIREMENTS.md) | Every requirement (✅ / ⬜), conflicts C-xx, security findings S-xx. Source of truth for requirements. |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | Order of work, owner decisions, doc conflicts D-xx. |

## Records (add to them when you find or fix something)

| File | What it holds |
| --- | --- |
| [../Ehlaqly AI.md](<../Ehlaqly AI.md>) | The AI assistant: how it works, providers, privacy, switching it on, what is left. |
| [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | Database functions, RLS, API routes, Launch 03 review. |
| [../BUG_REPORT.md](../BUG_REPORT.md) | Known bugs B-xx. |
| [../TESTING_REPORT.md](../TESTING_REPORT.md) | What was tested, where, and the result. |
| [LAUNCH_SUGGESTIONS.md](LAUNCH_SUGGESTIONS.md) | Prioritized launch suggestions; items 1 to 4 wait for the owner. |
| [LAUNCH_04_REPORT.md](LAUNCH_04_REPORT.md), [LAUNCH_READINESS.md](LAUNCH_READINESS.md) | Launch quality report and the first readiness review. |
| [LP3_WEEK_ONE_BASELINE.md](LP3_WEEK_ONE_BASELINE.md) | Landing CTA baseline. |

## Product and feature references

| Area | Files |
| --- | --- |
| Admin | [Ehlaqly Admin 4.0 - Control Center.md](<Ehlaqly Admin 4.0 - Control Center.md>) (current plan), [ADMIN_DASHBOARD.md](ADMIN_DASHBOARD.md), [ADMIN_3_MASTER_PLAN.md](ADMIN_3_MASTER_PLAN.md), [ADMIN_LEDGER_DESIGN.md](ADMIN_LEDGER_DESIGN.md), [PERMISSIONS_MATRIX.md](PERMISSIONS_MATRIX.md), [BOOKING_RULES_V4.md](BOOKING_RULES_V4.md) |
| Plans and money | [EHLAQLY_COMMERCIAL_V2.md](EHLAQLY_COMMERCIAL_V2.md), [EHLAQLY_COMMERCIAL_RULES.md](EHLAQLY_COMMERCIAL_RULES.md), [SUBSCRIPTION_V2_PLAN.md](SUBSCRIPTION_V2_PLAN.md), [MANUAL_PAYMENT_SYSTEM.md](MANUAL_PAYMENT_SYSTEM.md), [legal/TERMS_SUBSCRIPTION_DRAFT.md](legal/TERMS_SUBSCRIPTION_DRAFT.md) |
| Sign-in | [auth-methods.md](auth-methods.md), [whatsapp-otp.md](whatsapp-otp.md) |
| Location | [LOCATION_SYSTEM_2.0.md](LOCATION_SYSTEM_2.0.md), [OSM_IMPORT_GUIDE.md](OSM_IMPORT_GUIDE.md) |
| Look and landing | [LANDING_PAGE_V3_PLAN.md](LANDING_PAGE_V3_PLAN.md), [الثيم الجلاس.md](%D8%A7%D9%84%D8%AB%D9%8A%D9%85%20%D8%A7%D9%84%D8%AC%D9%84%D8%A7%D8%B3.md), [APP_STARTUP.md](APP_STARTUP.md) |

## Operations

| Area | Files |
| --- | --- |
| Hosting and deploys | [railway.md](railway.md), [ROLLBACK_PLAN.md](ROLLBACK_PLAN.md), [CLOUD_STAGING_MIGRATIONS.md](CLOUD_STAGING_MIGRATIONS.md), [SELF_HOSTED_RUNNER_GUIDE.md](SELF_HOSTED_RUNNER_GUIDE.md) |
| Mobile apps | [android-app.md](android-app.md), [google-play.md](google-play.md), [google-play-listing.md](google-play-listing.md), [app-store.md](app-store.md), [play/](play/) (icon, cover and screenshots) |
| User guide and marketing | [public/guide/ehlaqly-guide.pdf](../public/guide/ehlaqly-guide.pdf) (customers and shops), [guide/ehlaqly-admin-guide.pdf](guide/ehlaqly-admin-guide.pdf) (admin team), [how they are made](../scripts/guide/README.md), [MARKETING_PLAN.md](MARKETING_PLAN.md) |
