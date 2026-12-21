# Ehlaqly Landing Page 2.0 — Signature Premium
Owner request 2026-12-13. Baseline main `c0798ae2bd911717b07f3c36cd4ed8b4ba7f46fe`. The existing HeroBookingAnimation sequence is preserved and refined: it retains the 180° rear-to-front phone turn and 15-second booking loop, now pairing it with privacy-safe authentic barber app captures. No database changes, pricing activation, production writes or new dependencies.

| Phase | Status | Evidence / next acceptance |
|---|---|---|
| LP-01 | Implemented, pending CI / visual QA | Scoped design system, existing font, mark, brand tokens |
| LP-02 | Implemented, pending CI | Floating sticky header, responsive menu, language and theme controls, new hero copy and CTAs, same existing animation |
| LP-03 | Partial | Two audience panels with real feature descriptions; actual screen captures pending |
| LP-04 | Partial | 12 feature cards, Bento layout and restrained hover; richer authentic visuals pending |
| LP-05 | Implemented, pending CI and visual QA | Eight-tab lazy-loaded preview uses shared product components and isolated data; the hero now also uses three privacy-safe real barber captures. Client booking panels remain illustrative; the live customer explore page was checked in a mobile viewport, but no static customer capture was added to the hero. |
| LP-06 | Partial | Active plans_public catalogue, monthly/yearly toggle, details and hidden-plan filtering; marketing enquiry entry; optional live feature comparison added; rich growth sections pending |
| LP-07 | Partial | Existing PWA install controls and FAQ. Google Play remains gated; genuine store badge/link, QR, device-specific account audit and verified social proof pending |
| LP-08 | Partial | Expanded footer and official support links; PDF/video resources not yet approved/published |
| LP-09 | Implemented baseline, pending browser verification | Responsive CSS and existing preference provider; full viewport/RTL/LTR and contrast review pending |
| LP-10 | Partial | No new dependencies; lazy public pricing fetch, preserve SSR first paint, browser regression. Core Web Vitals baseline/after, SEO and visual/performance QA pending |
| LP-11 | Pending | Exact-head CI, conflict review, squash merge, staging then production deployment and runtime verification |

Asset audit: the hero uses three user-supplied barber dashboard captures, optimized to WebP with visible personal names covered. The chat capture is excluded. The client-side booking steps remain explicitly illustrative because no privacy-safe customer screen capture was supplied. Official logo and brand tokens are retained; no live customer data, metrics or reviews are shown.
Distribution: README identifies package com.ehlaqly.app, but existing APP_DOWNLOAD_READY gate is false. Public Play availability is unverified. Preserve the gate; no fake EXE, badge or download URL. Existing InstallApp handles PWA/browser and APK options. No commercial changes. V2 release gate stays OFF; #368 is separate and blocked.

Files: src/components/Landing.tsx, src/components/landing/SignaturePlans.tsx, src/components/landing/signature.css, e2e/public-first-paint.spec.ts, e2e/landing-signature.spec.ts. Initial code pass only; no local full checkout available. Existing hero test must pass unchanged; E2E checks first paint, nav, locale/theme, timeline, genuine screenshot loading, responsive device separation and no overflow. No measured performance or deployment result yet. Merge only green and after checking concurrent work.


Follow-up: Foundation #401 merged at 57eb717 after exact-head CI and WebKit passed. Demo branch adds real component previews for ticket, desk summary, request, queue, quick sale, accounting, inventory and payslip. Existing screenshots inspected; not published because they contain names/identifiers. No live queries from demo, no production writes; full new CI and visual QA pending.

## LP-07 / LP-08 / LP-10 — installation and discovery follow-up (2026-12-13)
Owner requested Android APK download and home-screen shortcut actions under hero CTAs. Added distinct /app and browser-install paths, device-specific guidance, local QR to /app, configured social links, root canonical/OG/Twitter metadata, and Organization/WebSite JSON-LD without ratings. Existing account install cards reuse the same implementation; customer routing remains in HomeEntry. No dependency, DB, pricing, or Play activation changes. Fresh CI and release verification pending.

## Next: Landing 3.0
Owner request 2026-12-14: full development plan in [`LANDING_PAGE_V3_PLAN.md`](../LANDING_PAGE_V3_PLAN.md) (LP3-01 … LP3-11: measurement first, hero, barber funnel, plans, real-only trust, local search, MEDIA ZONE, length, accessibility, performance/OG, release).
