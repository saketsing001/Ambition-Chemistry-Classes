# Issue #14 · Coursework publishing and homework submissions

**Owner** Kishan (`@kishan-7070`) · **Reviewer** Yash Gupta (`@yash9359`) · **Branch** `feature/14-coursework`

## Summary

Adds coursework publishing, authorized batch material/assignment reads, deadline-enforced student submissions, staff completion review, and `CourseworkCountsService.forStudent()` for #16 progress aggregation. Reuses #6 (`FilesService.assertAssetUsable`), #9 (`StaffAccessService`, `EnrollmentAccessService`, `AccessService`), and #10 (`recordOutboxEvents`, `NotificationsService.deliverEventInTx`). No schema migration, new dependency, or frontend change.

## Files changed

| File | Purpose |
| --- | --- |
| [coursework-counts.service.ts](../backend/src/modules/coursework/coursework-counts.service.ts) | Internal `#16` input returning `{ eligible, submitted, completed }` per student and period. Submitted-only work never counts as completed. |
| [coursework.service.ts](../backend/src/modules/coursework/coursework.service.ts) | Material/assignment publishing (transactional `ASSIGNMENT_PUBLISHED` notice delivery), batch reads, deadline-checked submissions (`PENDING → SUBMITTED → COMPLETED`), idempotency (`RequestKey`) and audit entries. |
| [coursework.controller.ts](../backend/src/modules/coursework/coursework.controller.ts) | Exposes all 8 endpoints under `/v1`. |
| [coursework.module.ts](../backend/src/modules/coursework/coursework.module.ts) | Wires module dependencies and exports `CourseworkService` and `CourseworkCountsService`. |
| [app.ts](../backend/src/app.ts), [package.json](../backend/package.json), [openapi.json](../backend/contracts/openapi.json), [API_CONTRACTS.md](API_CONTRACTS.md) | Registered module, added test scripts and bumped OpenAPI to `1.0.0`. |
| [coursework-unit.test.cjs](../backend/test/coursework-unit.test.cjs) | No-DB HTTP test covering RBAC, wrong purpose/batch, deadlines, idempotency, atomic notice delivery, completion transitions and #16 counts. |
| [coursework.test.cjs](../backend/test/coursework.test.cjs) | Disposable local PostgreSQL integration test matching `identity.test.cjs`. |

## Policy defaults (D7 pending team confirmation)

- No late submission or replacement after `dueAt` (`409 ASSIGNMENT_DEADLINE_PASSED`); idempotent retries with the original `Idempotency-Key` still replay `200`.
- Only `ADMIN` or assigned `TEACHER` can mark submissions `COMPLETED` (idempotent, audited).
- Guardians cannot upload submissions, download raw coursework, or mutate academic records.

## Verification

```powershell
pnpm check
pnpm build
pnpm --filter api test:coursework:unit
# Requires local PostgreSQL:
pnpm --filter api test:coursework
```

- **Simulated in `test:coursework:unit`**: `PrismaService` and `IdentityService.authenticate` are mocked in-memory.
- **Not run on this workstation**: `pnpm --filter api test:coursework` requires local PostgreSQL (not installed here). Please run it during PR review.
