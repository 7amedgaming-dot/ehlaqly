# Landing CTA baseline · LP3-01

The counter went live during December 18, 2026 (Cairo). The first production read returned one recorded click, demo_open in the demo section. The deployment walkthrough recorded a test click. Keep December 18 as a partial setup day.

Use December 19 through December 25 as the first seven complete Cairo dates. Run this read-only query on or after December 26 with authorized reporting access and append the results here. Missing combinations have zero recorded clicks. Check collection uptime before interpreting an empty day.

```sql
SELECT day, kind, section, n AS recorded_clicks
FROM public.landing_cta_daily
WHERE day >= DATE '2026-12-19' AND day < DATE '2026-12-26'
ORDER BY day, kind, section;
```

The figures count clicks. A conversion rate also requires a visit denominator and attributable completed registrations.

## Result: 19 to 25 December 2026

Read from production on 26 December (read only). The team's own test clicks are included.

| Day | 19 | 20 | 21 | 22 | 23 | 24 | 25 | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Clicks | 18 | 18 | 13 | 9 | 36 | 19 | 6 | 119 |

- By button: register 48, install 34, book 14, open Google Play 10, demo 8, APK download 2, web app installed 2, marketing WhatsApp 1.
- By place: hero 71, audience cards 17, Android 10, demo 8, shops 5, iPhone 4, download 2, marketing 1, menu 1.
- Visits are counted for the whole site, and only since late on 23 December: 356 visits by 328 visitors. Of the visitors, 74% came from Facebook; 63% used an Android browser, 28% iPhone, 6% the app, 3% computer. Two full days are too few for a conversion rate.

Page speed of real landing visits, share rated «good» (Google asks for 75%):

| LCP (main content) | FCP (first paint) | INP (response to a tap) | CLS (layout shift) | TTFB (server and network) |
|---:|---:|---:|---:|---:|
| 86% of 1224 | 84% of 1353 | 76% of 983 | 85% of 1073 | 64% of 453 |

All of these are from before #875 (64 KB less JavaScript) went live. INP is the one with no room to spare.
