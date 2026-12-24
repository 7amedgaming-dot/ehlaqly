# Permissions matrix — verification draft
Baseline: 2026-12-02, `9ae21de`. **Draft acceptance targets**, not an audited representation of every live RPC. Based on the master plan R26, PR #126, and subsequent tracker. Verify actual grants and function bodies before marking anything complete.

| Capability | Owner | Manager | Cashier | Accountant | Barber | Customer |
|---|---|---|---|---|---|---|
| Shop settings and team permissions | Own shop | Deny unless explicitly granted | Deny | Deny | Deny | Deny |
| CRM merge, shift reopen | Own shop | Deny by default | Deny | Deny | Deny | Deny |
| POS, queue, booking processing | Own shop | Assigned shop | Assigned shop | Deny by default | Assigned shop | Own booking only |
| Cash shift operations | Own shop | Assigned shop | Assigned shop | Assigned shop as authorized | Deny by default | Deny |
| Shop-wide financial reports | Own shop | Scoped, exclude restricted payroll data | Deny by default | Assigned shop | Own numbers only where supported | Deny |
| Own payroll and leave/advance requests | Own data where applicable | Own data | Own data | Own data | Own data | Deny |
| Payroll approval, staff settlement | Own shop | Deny unless explicitly granted | Deny | Explicit grant only if approved | Deny | Deny |
| Inventory receipt, transfer, count | Own shop | Proposed scoped grant | Explicit grant only | Explicit grant only | Deny by default | Deny |
| Approval of stock adjustments | Own shop | Deny by default | Deny | Deny | Deny | Deny |

Shop custom roles (R26.1, migration 312): the owner names a role and picks any of `queue, pos, crm, shift, reports, money, audit, search`. `crm_merge`, `shift_reopen`, `team` and `settings` stay with the owner; the manager-only checks (`shop_role(...) in ('owner','admin','manager')`: free prices at the till, invoice edits and returns) stay closed to a custom role.

## Platform roles (احلقلي's own team)

Built in `20261212000221_platform_roles_mfa_audit.sql`. The database decides: every `admin_*` function starts with `platform_can('<permission>')`; the list per role is `platform_role_perms()`. The admin screen only hides the tabs a role cannot use. Tested in `src/lib/db.billing.test.ts` («platform roles, admin 2FA and the audit log»).

| Permission | What it opens | Super admin | Admin | Support | Accountant | Marketing |
|---|---|---|---|---|---|---|
| `stats` | `admin_stats`, `admin_kpi_layout`, `admin_kpi_layout_save` (own card order only), `admin_live_now` (counts only) | ✓ | ✓ | ✓ | ✓ | ✓ |
| `shops.read` | `admin_shops`, `admin_pending_shops` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `shops.edit` | `admin_set_verified`, `admin_review_shop`, `admin_set_badge`, `admin_set_everywhere`, `admin_set_review_suggestions`, `admin_leads*`, `admin_lead_notes`, `admin_lead_note_add`, `admin_do_not_contact` (sales leads, V4 7.2), `admin_sales_stats` (V4 7.3); admin rights inside any shop (`is_admin()` in `require_staff` and RLS) | ✓ | ✓ | – | – | – |
| `shops.assist` (sensitive) | `admin_shop_draft_create`, `admin_shop_draft_invite`, `admin_shop_draft_cancel`; may be given to a custom role | ✓ | ✓ | – | – | – |
| `accounts.read` | `admin_accounts`, `admin_deletion_requests`, `admin_customers` (masked phone) | ✓ | ✓ | ✓ | – | – |
| `accounts.delete` (sensitive) | `admin_delete_account` | ✓ | ✓ | – | – | – |
| `moderation` | `admin_reviews`, `admin_review_hide`, `admin_safety_reports`, `admin_safety_resolve`, `admin_no_show_decide` | ✓ | ✓ | ✓ | – | – |
| `bookings.read` | `admin_bookings` (booking reference and operational status), `admin_no_show_objections` | ✓ | ✓ | ✓ | – | – |
| `support.tickets` | Staff inbox, replies and ticket state changes | ✓ | ✓ | ✓ | – | – |
| `payments` | `admin_pending_payments`, `admin_confirm_payment`, `admin_payment_history`, `admin_subscription_receipt` | ✓ | ✓ | – | ✓ | – |
| `books` | `admin_books`, `admin_expense_add`, `admin_expense_void` | ✓ | ✓ | – | ✓ | – |
| `coupons` | `admin_coupons`, `admin_coupon_save`, `admin_coupon_set_active`, `admin_referral_settings`, `admin_set_invitee_reward`, `admin_reward_refuse` | ✓ | ✓ | – | – | ✓ |
| `listings` | `admin_add_listing`, `admin_listing`, `admin_listing_requests`, `admin_listing_stats`, `admin_set_featured` | ✓ | ✓ | – | – | ✓ |
| `plans.read` | `admin_plans`, `admin_launch_offer` | ✓ | ✓ | – | ✓ | ✓ |
| `plans.edit` (sensitive) | `admin_set_plan`, `admin_set_plan_limits`, `admin_set_pay_targets`, `admin_set_launch_offer` | ✓ | ✓ | – | – | – |
| `audit.read` | `admin_audit_log` | ✓ | ✓ | – | – | – |
| `platform` (sensitive) | `admin_staff_list`, `admin_set_role`, `admin_mfa_require` | ✓ | – | – | – | – |

Rules:
- A platform account has `profiles.role = 'admin'` and a row in `platform_roles`. With `profiles.role = 'admin'` and no row (made by hand in the database, like the owner's account), it counts as super admin.
- `admin_set_role` works by verified phone; it refuses your own account, the last super admin, and a barber or shop owner account (keep staff accounts separate).
- **2FA:** a platform account that has a verified factor, or every one once `admin_mfa_required` is on, needs an `aal2` session; without it every admin function refuses (code `mfa_required`) and `is_admin()` is false in RLS. Turning the switch on needs an `aal2` session (no self lock-out).
- **Sensitive** permissions also need the code entered in the last 15 minutes (code `mfa_recent`), once the account has a factor.
- **Audit:** every change by a platform account to the tables above is in `platform_audit_log` (who, role, 2FA level, before / after); nobody can change or delete it.
- Platform custom roles (migration 262) grant only explicitly selected capabilities. Role administration, global shop edit access, account deletion and plan edits stay with built-in roles.
- Time-limited support sessions into a shop (R25.5) remain open.

## Required evidence per operation
- RPC/route identifier; authenticated/anon grants; RLS and SECURITY DEFINER search_path.
- Positive test for each authorized role; negative tests for cross-shop IDs, other workers' pay, unauthorized roles and anonymous callers.
- Branch membership and tier entitlements, including Basic and System-only restrictions.
- Commit SHA, isolated DB test output, actual result and unresolved exceptions.

No requirement is marked complete by this draft. No code or grants were changed.
