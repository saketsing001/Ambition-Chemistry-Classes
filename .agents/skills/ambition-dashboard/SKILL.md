---
name: ambition-dashboard
description: Build or review admin and teacher dashboard screens, paginated directories, grading and financial reports.
---

# Staff dashboard

Apply the [design guide](../../../docs/designs/design.md) and [role matrix](../../SECURITY.md). Map each view to an allowed staff action before connecting queries.

- Keep list filters, sorting and pagination consistent across pages. Reset the cursor when filters change. Compute totals over the full authorized result on the server. Label any stale summary with its refresh time.
- Separate grading drafts from publication. Test that a failed publication leaves results hidden and that a teacher cannot open an admin-only financial report by direct URL.
- For manual payments, show the student, installment and balance before confirmation. Reconcile against the returned ledger after a retry. Request exports with the same filters and enforce authorization on download.
- Exercise loading, empty, denied and retry states with synthetic records. Use browser tests when available and compare totals with a small independently calculated fixture.
