# Landing CTA baseline · LP3-01

The counter went live during December 18, 2026 (Cairo). The first production read returned one recorded click, demo_open in the demo section. The deployment walkthrough recorded a test click. Keep December 18 as a partial setup day.

Use December 19 through December 25 as the first seven complete Cairo dates. Run this read-only query on or after December 26 with authorized reporting access and append the results here. Missing combinations have zero recorded clicks. Check collection uptime before interpreting an empty day.

```sql
SELECT day, kind, section, n AS recorded_clicks
FROM public.landing_cta_daily
WHERE day >= DATE '2026-12-19' AND day < DATE '2026-12-26'
ORDER BY day, kind, section;
```

The figures count clicks. A conversion rate also requires a visit denominator and attributable completed registrations. Signup source and aggregate Web Vitals are still pending.
