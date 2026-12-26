# Issue #10 · Notification storage and authorized inbox APIs

**Owner** Kishan (`@kishan-7070`) · **Reviewer** Ayush Maurya (`@ayush3739`) · **Branch** `feature/10-notifications`

## Summary

Adds server-side audience resolution, idempotent `OutboxEvent` → `Notice` delivery, and account-scoped inbox APIs (`GET /v1/me/notices`, `PUT /v1/me/notices/:id/read`). Uses the existing `OutboxEvent` and `Notice` tables with no schema migration, no new dependencies and no frontend changes.

## Files changed

| File | Purpose |
| --- | --- |
| [notification-events.ts](../backend/src/modules/notifications/notification-events.ts) | Closed P1 event contract (`ATTENDANCE_ABSENT`, `ANNOUNCEMENT_PUBLISHED`, `ASSIGNMENT_PUBLISHED`, `SESSION_RESCHEDULED`, `SESSION_CANCELLED`) and `recordOutboxEvents()` helper. Payment and exam events are rejected. |
| [audience-resolver.service.ts](../backend/src/modules/notifications/audience-resolver.service.ts) | Server-side recipient resolution with `(recipientId, role)` deduplication and live source access rechecks (hides revoked guardian links immediately). |
| [notifications.service.ts](../backend/src/modules/notifications/notifications.service.ts) | `dispatchEvent()`, `deliverEventInTx()`, `processPendingOutbox()`, cursor-paginated `listMyNotices()`, and race-safe `markRead()` with stable `readAt`. |
| [notifications.module.ts](../backend/src/modules/notifications/notifications.module.ts) | Registers `GET /v1/me/notices` and `PUT /v1/me/notices/:id/read` and exports notification services for #12, #13 and #14. |
| [app.ts](../backend/src/app.ts), [package.json](../backend/package.json), [openapi.json](../backend/contracts/openapi.json), [API_CONTRACTS.md](API_CONTRACTS.md) | Wired module, added test scripts and bumped OpenAPI to `0.9.0`. |
| [notifications-unit.test.cjs](../backend/test/notifications-unit.test.cjs) | No-DB HTTP + delivery tests (overlapping targets, retries, revoked links, grant mismatch, pagination, deferred event denial). |
| [notifications.test.cjs](../backend/test/notifications.test.cjs) | Disposable local PostgreSQL integration test matching `identity.test.cjs`. |

## Verification

```powershell
pnpm check
pnpm build
pnpm --filter api test:notifications:unit
# Requires local PostgreSQL:
pnpm --filter api test:notifications
```

- **Simulated in `test:notifications:unit`**: `PrismaService` and `IdentityService.authenticate` are mocked in-memory.
- **Not run on this workstation**: `pnpm --filter api test:notifications` requires local PostgreSQL (`ambition_dev` via Docker), which is not installed here. Please run it during PR review.
- **Deferred**: Payment, installment reminder and exam events; external push/SMS channels; background outbox scheduler; frontend screens.
