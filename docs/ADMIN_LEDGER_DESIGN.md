# Admin OS 4.0 — A4-04 Platform Ledger Design

**Status:** schema and automatic posting live (A4-04b/c); treasuries, transfers and other income in A4-05 part 2.
**Scope:** احلقلي's own company money only. Shop receipts, POS and shop accounts (`receipts`, `acc_*`) never enter this ledger.

## 1. What exists today (audited 2026-12-14)

| Source | Table / function | What it records | Gap for a ledger |
|---|---|---|---|
| Plan revenue | `invoices` (`status = 'paid'`, `egp`, `provider`, `settled_at`, `pay_to`) via `settle_invoice` / `admin_confirm_payment` | One paid invoice per collected transfer | No treasury link (only `provider` + `pay_to` snapshot); **cascades from `shops`**: `admin_purge_shop` deletes the financial history |
| Refunds | `plan_refunds` via `admin_refund_payment` (sum ≤ invoice, reason, method) | Money sent back | `on delete cascade` from `invoices` (same purge risk) |
| Expenses | `platform_expenses` via `admin_expense_add` / `admin_expense_void` | Category, amount, day, note; void with reason (A4-05 part 1, #439) | Treasury, recurring schedule and a private receipt picture (`platform_expense_receipts`) were added later, then the supplier (`platform_expense_suppliers`, beside the write-once row). Amounts owed to suppliers are not tracked |
| Report | `admin_books(p_from, p_to)` | Revenue, refunds, expenses, profit, MRR/ARR, renewals (expected, kept apart) | Computes on the fly from the three sources; no balances per treasury, no transfers, no period close |
| Audit | `platform_audit_row` trigger on `invoices`, `platform_expenses`, … → `platform_audit_log` (write-once) | Every change | Already enough; the ledger tables get the same trigger |

**Dry run 2026-12-14** (`scripts/ledger-dry-run.cjs`, read-only transaction, counts and sums only):
- Production: 3 invoices, **0 paid**, 0 refunds, 0 expenses → nothing to backfill; all checks pass.
- Staging: 1 paid invoice (250 EGP, Vodafone Cash) → 1 balanced entry; ledger totals = `admin_books` all-time totals.
- So the ledger can start empty on production with no data migration risk. Backfill code still ships (idempotent, by source id) for staging and for any payment confirmed before the switch.

## 2. Model

Double entry in **piasters (`bigint`)**. Each journal entry has ≥ 2 lines; the lines of one entry sum to 0 (debit +, credit −), checked by a deferred constraint trigger at commit.

```
platform_treasuries   id, key unique, name, kind (cash|vodafone_cash|instapay|bank|paymob_clearing|unassigned),
                      currency 'EGP', active, opening_day, created_by
platform_journal      id, ref bigint identity (shown as J-000123), day date (Cairo), kind
                      (revenue|refund|expense|transfer|fee|adjustment|opening|reversal),
                      source_type + source_id text  → unique: one entry per source (no double posting),
                      request_id uuid unique         → retried call returns the same entry,
                      reverses uuid unique → platform_journal (one reversal per entry),
                      memo, reason (required for adjustment/reversal), created_by, created_at
platform_journal_lines journal_id, account text, treasury_id (for treasury lines), category, amount_piasters bigint <> 0
platform_periods      month (date, first day), closed_at, closed_by, reopened_at, reopened_by, reason
```

Accounts (text keys, closed list in a check): `treasury`, `revenue:subscriptions`, `revenue:branches`, `revenue:quota_addon` (extra bookings), `revenue:other:<category>`, `contra_revenue:refunds`, `expense:<category>`, `fee`, `equity:opening`, `equity:partner`, `suspense`.

Rules:
- **Immutable.** No update or delete on journal or lines (trigger, like `platform_expenses_no_delete`). Corrections = a `reversal` entry linked by `reverses` + a new entry, both with a reason.
- **No FK to `invoices` / `shops`.** `source_id` is a text snapshot, so a shop purge never removes company money history.
- **Posting happens in the same transaction as the source event:** `settle_invoice` (paid, `egp > 0`, not `coupon`) posts revenue; `admin_refund_payment` posts the refund; `admin_expense_add` posts the expense; `admin_expense_void` posts its reversal. A failure rolls back both.
- **Transfers** between treasuries: one entry, two treasury lines, never revenue or expense. A real fee is its own `fee` line.
- **Closed month:** posting with `day` inside a closed period fails (hint `period_closed`); reopening needs `books.close` permission, a reason, and is audited.
- **Balances** are sums of lines, never a stored number that can drift.
- Free / coupon / unpaid / temporary activation = no entry (plan rule F02). Campaign money held for clients (MEDIA ZONE) goes to a separate `liability:client_funds` account later, never revenue.

## 3. Permissions (existing `platform_can`)

| Action | Permission |
|---|---|
| Read ledger, balances | `books` |
| Add expense / manual revenue / transfer | `books` |
| Adjustment, reversal | `books` + reason (later `books.adjust`) |
| Close / reopen month | `books.close` (new, granted to super admin only at first) |
| Export | `books` (+ CSV formula-injection guard: `toCsv(..., { literalText: true })` in `acc-lib`) |

## 4. Rollout (one PR each)

1. **A4-04a (this PR):** design + `scripts/ledger-dry-run.cjs` + unit test. No schema.
2. **A4-04b (implemented 2026-12-14, `20261214205326_platform_ledger.sql`; period close moved to A4-07):** migration: tables, balance + immutability triggers, `platform_ledger_post` (internal, revoked from browser roles), read RPC `admin_ledger(p_from, p_to, p_treasury)`. DB tests: balanced only, unique source, request id retry, no update/delete, closed period, permission denied, purge of a shop keeps entries.
3. **A4-04c (implemented 2026-12-14 as AFTER triggers on `invoices`, `plan_refunds`, `platform_expenses` instead of copying each function, `20261214212419_platform_ledger_posting.sql`):** hook posting into `settle_invoice`, `admin_refund_payment`, `admin_expense_add/void` (copy each live version via `db-map.cjs`); idempotent backfill by source id; dry run again → ledger totals = `admin_books` totals before and after.
4. **A4-05 part 2 (`20261215050134_platform_treasuries_ui.sql`):** treasuries UI, opening balances, transfers with a fee, other income, reversal of hand-written entries, expense treasury. Plan payments and refunds go to the one active treasury of their payment method; none or several → `unassigned`. Still open: private receipt image on an expense.
5. **Month close (in code 2026-12-17, `20261217090000_admin_month_close.sql`):** `platform_period_closes` keeps every close and reopen with the month's totals. Months close in order, after they end. Everything up to the last closed month refuses new entries (`period_closed`) and expense voids; a manual entry is corrected by a reversal dated today. Open items need a note. Super admin only, checked by role instead of a new `books.close` permission.

Each: staging migration first, backup, production, `ledger-dry-run.cjs` on both, then deploy.

## 5. Owner decisions (2, 3 and 4 approved as recommended on 2026-12-15)

1. **Treasury list and opening balances**: which real accounts (Vodafone Cash numbers in `pay_targets`, InstaPay, bank, cash box) and their balance on the start day. The owner adds them himself in admin «السيستم» → «الخزائن»; until then lines go to `unassigned`. No invented balances.
2. **Paymob**: when switched on, money lands in a `paymob_clearing` treasury until the payout arrives. **Approved.**
3. **Basis**: operating reports stay **cash basis** (collected / paid); accrual, tax and depreciation wait for a written policy (plan §F07). **Approved.**
4. **Who may close a month** super admin only. **Approved** (built in A4-07).

None of these changes prices, subscriptions or any shop's money.
