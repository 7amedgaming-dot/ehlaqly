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

Platform roles: super admin, admin, support, accountant, marketing, custom — **pending verification/design under R26**. Use deny by default, server-side role enforcement, time-limited support access and audit records; confirm 2FA/re-auth for sensitive changes. Do not treat a hidden button as authorization. Do not grant new production permissions based on this draft.

## Required evidence per operation
- RPC/route identifier; authenticated/anon grants; RLS and SECURITY DEFINER search_path.
- Positive test for each authorized role; negative tests for cross-shop IDs, other workers' pay, unauthorized roles and anonymous callers.
- Branch membership and tier entitlements, including Basic and System-only restrictions.
- Commit SHA, isolated DB test output, actual result and unresolved exceptions.

No requirement is marked complete by this draft. No code or grants were changed.