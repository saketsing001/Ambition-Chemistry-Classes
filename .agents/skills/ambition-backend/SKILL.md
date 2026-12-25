---
name: ambition-backend
description: Design, implement or review NestJS APIs, Prisma models, authorization, transactions and backend integration tests in Ambition. Use for schema proposals and server-side behavior consumed by either client.
---

# Backend

Identify the actor, resource, allowed prior state and expected response. Check the [role matrix](../../SECURITY.md) and the affected route. Keep persistence models private.

## Choose the right artifact

- Review work belongs in the [schema draft](../../../docs/proposals/priority-1.prisma) or [API proposal](../../../docs/API_CONTRACTS.md). Validate a draft from `backend/` with `pnpm exec prisma validate --schema ../docs/proposals/priority-1.prisma`. Never apply this file directly to a database.
- For implementation, compare [active Prisma models](../../../backend/prisma/schema.prisma), [OpenAPI](../../../backend/contracts/openapi.json), controllers and tests. A catalogue example alone does not establish a working endpoint. Keep demo fixtures separate from authenticated identities.
- Confirm shared decisions with the [module owners](../../../docs/MODULE_OWNERSHIP.md). Check response compatibility with the consumer before changing a shared operation.

## Verify the affected operation

- Registration and selection never grant membership. Check the current link, enrollment or staff scope before data access, including retried requests. Scope directory totals before pagination.
- For writes, identify the retry key and uniqueness rule. Exercise a duplicate and a failure before commit on isolated storage. For attendance, race check-in against closure. For notifications, reconcile recipients and persist delivery intent with the source change.
- For progress, count eligible attendance and coursework independently for the same period. Check empty denominators and a fixture with one of two completed.
- If payment or exam work is explicitly in scope, test competing charges as well as repeated callbacks, or finalization racing answer saves. Respect the [security rules](../../SECURITY.md) for receipts and unpublished results.
