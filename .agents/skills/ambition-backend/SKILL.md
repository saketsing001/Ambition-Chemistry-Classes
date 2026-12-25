---
name: ambition-backend
description: Design, implement or review Ambition API contracts, database transactions and background jobs for enrollment, fees, attendance or exams.
---

# Backend correctness

Read the [domain lifecycles](../../CONTEXT.md) and [security rules](../../SECURITY.md). For each operation identify the authorized actor, allowed prior states, atomic writes, retry identity and externally visible outcome. Keep persistence models private. Check older mobile clients against changed response shapes.

- Verify payment events and expected amounts before applying them. Deduplicate provider transactions and separately serialize competing payments against the installment. Test two distinct successful charges as well as duplicate callbacks. Preserve excess payments for reconciliation.
- Commit balance, receipt, applicable enrollment and notification intent together. Retry delivery separately and recheck reminder eligibility against the [recipient rules](../../../docs/FEATURES.md).
- For exams, serialize finalization against answer revisions. Return the stored result of an authorized identical replay after the deadline while rejecting fresh edits. Test concurrent saves, stale revisions and unlinked reads.
- For attendance, enforce one accepted check-in per applicable attendance window. Test invalid location accuracy and a retry after commit.
- Run relevant integration tests against isolated storage. Check rollback on injected failure and reconcile persisted results, including jobs, after retry.
