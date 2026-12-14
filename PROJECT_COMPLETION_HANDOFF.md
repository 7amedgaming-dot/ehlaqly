# Commercial execution checkpoint

Updated 2026-12-14, Africa/Cairo. Current branch feat/commercial-pricing-marketing started from main 476df2f.

Owner approved new subscription terms in docs/EHLAQLY_COMMERCIAL_RULES.md and directed marketing order completion through WhatsApp. This branch implements bilingual package and campaign completion links with price and duration, and records both decisions. Existing saved enquiries remain optional. No database migration or paid activation is part of this first change.

Validation so far: marketing-catalog and marketing-request tests, 11 passed. Full CI, merge and staging/production rollout remain pending. Inspect current PR head and remote main before each step.

Next: finish current UI checks and rollout. Then resume Subscription V2 lifecycle from current main, verify all migrations and release gate state, implement approved new-subscription terms while preserving paid and pending terms. Review grace/rewards, branches, proration, atomic quota and cutover before activation. Tax/verification duration proposals remain unresolved. Marketing payments are coordinated over WhatsApp with separate records.

Older local security/deleted-profile-session commit a2d87d4 is an unfinished pre-December-14 investigation. Do not apply its migration or merge stale duplicate security work.
