# Issue #17 · Attendance integrity and authorization

**Owner** Yash Gupta (`@yash9359`) · **Reviewer** Ayush Maurya (`@ayush3739`) · **Branch** `test/17-attendance-integrity` · **Base** `origin/main` (`95b5822`)

## Scope

Day 4 verification of attendance integrity, GPS/evidence validation, authorization, concurrency/idempotency, end-to-end absence notification delivery, attendance count reconciliation for Issue #16, and security/privacy hygiene across the merged backend modules. No schema migrations, no new dependencies, no scheduler additions, and no mobile frontend implementation on this branch (see [Frontend readiness and blockers](#frontend-readiness-and-blockers)).

## Existing implementation reviewed

| Area | Modules / files audited |
| --- | --- |
| Attendance (#13) | [attendance.module.ts](../backend/src/modules/attendance/attendance.module.ts), [attendance.service.ts](../backend/src/modules/attendance/attendance.service.ts), [attendance.policy.ts](../backend/src/modules/attendance/attendance.policy.ts), [attendance-closure.service.ts](../backend/src/modules/attendance/attendance-closure.service.ts), [attendance-counts.service.ts](../backend/src/modules/attendance/attendance-counts.service.ts), [session-lock.ts](../backend/src/modules/attendance/session-lock.ts), [close-session.ts](../backend/src/modules/attendance/close-session.ts) |
| Access & identity (#5, #9) | [access/](../backend/src/modules/access/), [identity/](../backend/src/modules/identity/) |
| Files (#6) | [files.module.ts](../backend/src/modules/files/files.module.ts), [files.service.ts](../backend/src/modules/files/files.service.ts), [storage.ts](../backend/src/modules/files/storage.ts), [validation.ts](../backend/src/modules/files/validation.ts) |
| Notifications (#10) | [absence-events.ts](../backend/src/modules/notifications/absence-events.ts), [audience-resolver.service.ts](../backend/src/modules/notifications/audience-resolver.service.ts), [notification-events.ts](../backend/src/modules/notifications/notification-events.ts), [notifications.service.ts](../backend/src/modules/notifications/notifications.service.ts), [notifications.module.ts](../backend/src/modules/notifications/notifications.module.ts) |
| Scheduling & reads (#4, #12) | [sessions.service.ts](../backend/src/modules/batches/sessions.service.ts), [schedule.utils.ts](../backend/src/modules/batches/schedule.utils.ts), [request-keys.ts](../backend/src/modules/batches/request-keys.ts), [attendance-reads.service.ts](../backend/src/modules/announcements/attendance-reads.service.ts), [announcements.controller.ts](../backend/src/modules/announcements/announcements.controller.ts) |
| Schema & contract | [schema.prisma](../backend/prisma/schema.prisma), [openapi.json](../backend/contracts/openapi.json), [attendance.test.cjs](../backend/test/attendance.test.cjs) |

## Missing test coverage identified

The baseline `attendance.test.cjs` covered the core happy path, basic policy checks, parallel retries, outbox rollback, closure replay, and `AttendanceCountsService.forStudent`. The following gaps were identified and added to [attendance.test.cjs](../backend/test/attendance.test.cjs):

1. **Parser & policy validation:** `NaN`/`Infinity`, negative/string accuracy, out-of-range latitude/longitude (`-91`, `±181`), missing required fields, invalid UUIDs, spoofed fields (`studentId`, `enrollmentId`, `batchId`, `result`, `recordedAt`), `±90`/`±180` valid extremes, non-zero latitude `~99.9m` / `100.5m` checks, `closesAt < startsAt + closeOffsetMinutes`, unknown policy versions, and secret-safe startup errors for malformed `ATTENDANCE_POLICIES_JSON`.
2. **Enrollment, capture lifecycle & boundaries:** wrong-batch active student, upcoming enrollment, expired-before-session and expired-after-session enrollments, fresh foreign capture (decoupled from staleness), `MATERIAL`/`ASSIGNMENT` wrong purposes, unvalidated/purged/retention-expired assets, pre-open capture, `121s` stale and future captures, `110s` valid capture, sequential and concurrent capture reuse across separate open sessions (`409 CAPTURE_USED`), and valid `PRESENT` replay after asset purge and from outside radius.
3. **Authorization, idempotency & races:** `TEACHER`/`ADMIN` check-in denial (`403`), mixed Cookie+Bearer (`401`), `Sec-Fetch-Site: cross-site` (`403`), invalid `Idempotency-Key` (`400`), keyless-then-keyed binding, same key across sessions (`409 IDEMPOTENCY_CONFLICT`), expired `RequestKey` replay, cross-grant `Idempotency-Key` conflict (`409 IDEMPOTENCY_CONFLICT`), check-in vs `cancelSession` race, immediate revocation (`AuthSession`, `RoleGrant`, future `grantedAt`, `Account.disabledAt`) on idempotent retry, 0-eligible-student closure, CLI refusal on open session, explicit `SESSION_CLOSED` code on fresh unused asset, and `GET /v1/assets/:id/content` RBAC + security headers (`nosniff`, `private, no-store`, `default-src 'none'; sandbox`).
4. **End-to-end absence notification flow (real PostgreSQL):** real `AttendanceClosureService.close()` → concurrent `NotificationsService.processPendingOutbox()` + replayed `dispatchEvent()` → `GET /v1/me/notices` → `PUT /v1/me/notices/:id/read`. Verifies 3 notices only (student, verified linked guardian, active admin), 0 notices for wrong-batch/pending students, pre-revoked guardian, assigned/unassigned teachers, and disabled/unverified/future-grant admins, stable `readAt`, cross-account `404`, live revocation of guardian after dispatch, and `grantId` isolation on admin re-grant.
5. **Reconciliation & privacy:** `AttendanceCountsService.forStudent` vs `GET /v1/students/:id/attendance` (student, guardian, revoked guardian), cancelled-session exclusion, open unmarked session behavior, IST midnight UTC-fallback behavior when `batchId` is omitted, and regex leak assertions across responses and headers (`Cache-Control: no-store`).

## Bugs discovered and fixes applied

### Fixed in this branch

| Severity | Finding | Fix |
| --- | --- | --- |
| Low–Medium | `IdentityService.authenticate()` ([identity.service.ts](../backend/src/modules/identity/identity.service.ts)) and the locked in-transaction recheck in `AttendanceService.checkIn()` ([attendance.service.ts](../backend/src/modules/attendance/attendance.service.ts)) did not enforce `grant.grantedAt <= now`, unlike `verify()`. A session whose `RoleGrant.grantedAt` was moved into the future remained accepted. | Added `grantedAt <= now` using a single `now` timestamp snapshot in both checks. The HTTP revocation test directly exercises `IdentityService.authenticate()`; the locked in-tx `checkIn()` recheck mirrors the same invariant (not separately race-isolated via HTTP). |

### Noted for team decision (not changed on this branch)

These involve shared contracts, RBAC policies, or schema changes and were intentionally left unchanged:

- **Teacher `ACTIVE`-enrollment asymmetry:** `GET /v1/students/:id/attendance` and `AttendanceCountsService.forStudent` restrict teachers to currently `ACTIVE` enrollments, while `GET /v1/staff/batches/:id/attendance` and `GET /v1/assets/:id/content` (for `ATTENDANCE` photos) allow actively assigned teachers to view historical/expired students in their batch. Confirm intended policy with Ayush and Kishan.
- **`Enrollment.closedAt` schema constraint:** Active eligibility queries ignore `closedAt` (current convention sets `closedAt` only on pending `startsAt IS NULL` withdrawals), and `Enrollment` has no DB `CHECK` forbidding `closedAt IS NOT NULL` when `startsAt IS NOT NULL`.
- **Attendance read & count nuances (see [Attendance count reconciliation](#attendance-count-reconciliation)):** open sessions appear in `GET /students/:id/attendance` (`UNMARKED`) but not in `forStudent`; date-only `from`/`until` without `batchId` evaluates in UTC; shortened `endsAt` after a `PRESENT` mark or closure drifts between `forStudent`/`close()` and read endpoints.
- **CSRF defense-in-depth:** Staff cookie routes check `Sec-Fetch-Site === 'cross-site'` alongside `SameSite=Strict` + `__Host-` cookies, without `Origin`/`Referer` fallback when `Sec-Fetch-Site` is absent.
- **`AccessController` exception filter:** `GET /v1/me/linked-students` does not attach a sanitizing `@UseFilters(...)` filter (unlike the other controllers), so unexpected errors fall back to NestJS default handling without `Cache-Control: no-store`.
- **`studentId` discovery for mobile:** `GET /v1/me/session` omits `studentId` and `GET /v1/me/student` (#3) is not merged on `main`, blocking signed-in students from discovering the UUID required by `GET /v1/students/:id/attendance`.
- **Minor cleanup / UX:** `AbsenceEvents.record()` duplicates event construction from `notification-events.ts` instead of reusing `attendanceAbsentEvent()`. `AttendanceErrors` passes NestJS default exceptions through instead of normalizing to `{ error: { code, message } }`. `POST /v1/sessions/:id/attendance` checks `enrollment.endsAt <= now` before idempotent `PRESENT` replay (matching OpenAPI, differing from a wording line in `ISSUE_13_ATTENDANCE_HANDOFF.md`).

## Test scenarios and actual results

Executed sequentially against disposable local PostgreSQL (`pnpm db:up` healthy) on `test/17-attendance-integrity`:

| Command | Result |
| --- | --- |
| `pnpm --filter api test:attendance` | **17 pass / 0 fail** (1 baseline policy unit test + 1 baseline journey wrapper + 8 subtests + 1 parser/policy unit test + 1 Issue #17 journey wrapper + 5 subtests) |
| `pnpm check` | **1 pass / 0 fail** (`prisma validate`, `prisma generate`, `tsc --noEmit` across `backend`, `frontend/dashboard`, `frontend/mobile`, plus `test/health.test.cjs`) |
| `pnpm --filter api test:access` | **6 pass / 0 fail** |
| `pnpm --filter api test:identity` | **9 pass / 0 fail** |
| `pnpm --filter api test:files:unit` | **12 pass / 0 fail** |
| `pnpm --filter api test:files` | **4 pass / 0 fail** |
| `pnpm --filter api test:notifications:unit` | **10 pass / 0 fail** |
| `pnpm --filter api test:notifications` | **3 pass / 0 fail** |

**Total across all 8 commands: 62 pass / 0 fail / 0 skipped.**

> Note: Uncommitted local changes already present in the working tree (not authored by this run and preserved intact) are `backend/src/modules/attendance/attendance.module.ts` (imports `NotificationsModule` instead of providing `AbsenceEvents` directly), `backend/test/local-api.cjs` (`role === 'TEACHER' || role === 'ADMIN'`), and the `staff counts exclude cancelled sessions and recheck teaching assignments` subtest in `backend/test/attendance.test.cjs`. Tests use fictional fixtures, synthetic JPEG bytes, temporary local storage, and disposable databases. No physical camera, live GPS fix, or external SMS/push provider was exercised.

## Authorization matrix

| Actor | `POST /sessions/:id/attendance` | `GET /students/:id/attendance` | `GET /staff/batches/:id/attendance` | `GET /assets/:id/content` (`ATTENDANCE`) | `GET /me/notices` (`ATTENDANCE_ABSENT`) |
| --- | --- | --- | --- | --- | --- |
| Unauthenticated | `401` | `401` | `401` | `401` | `401` |
| Student (own, active) | `201` / replay `200` | `200` | `403` | `200` (own) / `404` (others) | Own notices only |
| Student (wrong batch / pending / expired / upcoming) | `403 NOT_ENROLLED` | Own activated history (or `404` for unactivated `batchId`) | `403` | `200` (own) / `404` (others) | None for other batches |
| Guardian (verified link) | `403` | `200` (linked) / `404` (unlinked) | `403` | `404` | Linked student absence notices |
| Guardian (revoked / future link) | `403` | `404` | `403` | `404` | Hidden immediately (`items: []`), `404` on mark-read |
| Teacher (assigned batch) | `403` | `200` (`ACTIVE` enrollments) / `404` otherwise | `200` | `200` (batch selfies) | None (teachers excluded from `ATTENDANCE_ABSENT`) |
| Teacher (unassigned / revoked) | `403` | `403` (explicit batch) / `404` | `403` | `404` | None |
| Admin (active grant) | `403` | `200` | `200` | `200` | Active admin absence notices (`grantId`-scoped) |

## Attendance count reconciliation

Verified against `batchA` (`Asia/Kolkata`) with one closed `PRESENT` session, one closed `ABSENT` session, and one cancelled session:

| Source | Eligible | Present | Absent | Unmarked | Cancelled | Percentage |
| --- | --- | --- | --- | --- | --- | --- |
| `AttendanceClosureService.close()` (sum across 2 closed sessions) | `2` | `1` | `1` | `0` | Rejected (`409`) | — |
| `AttendanceCountsService.forStudent()` (`asOf = now`) | `2` | `1` | — | — | Excluded | `1 / 2 = 50%` |
| `GET /v1/students/:id/attendance` (student & linked guardian, closed period) | `2` | `1` | `1` | `0` | Excluded | `50%` |
| Empty period / cancelled-only period | `0` | `0` | `0` | `0` | Excluded | `null` (unavailable) |
| Separate batch with 1 open unmarked session | `1` (history) / `0` (`forStudent`) | `0` | `0` | `1` (history) | — | Wait for closure in progress |

**Key reconciliation notes for Ayush (#16):**
1. Use `AttendanceCountsService.forStudent(actor, studentId, { batchId, from, until, asOf })` as the canonical progress numerator/denominator (`present / eligible`, returning `null` when `eligible === 0`). It only counts closed, non-cancelled sessions (`closedAt <= asOf`).
2. `GET /v1/students/:id/attendance` intentionally keeps `OPEN` sessions visible as `UNMARKED` (included in `totals.eligible`), so its `totals.eligible` can exceed `forStudent().eligible` while sessions are still open.
3. Passing date-only `from`/`until` without `batchId` evaluates day boundaries in `UTC` rather than batch `timeZone` (verified with a `2026-12-10T19:00Z` / `2026-12-11 00:30 IST` fixture). Progress queries should always pass `batchId` (or explicit UTC instants).
4. If an admin shortens `Enrollment.endsAt` after a `PRESENT` mark or closure, read endpoints drop that session while `forStudent` and `close()` still count the persisted `Attendance` row.

## Remaining limitations

- Background outbox scheduler and automatic session-closure scheduler remain deferred (closure runs via internal `pnpm --filter api attendance:close <sessionId>` and dispatch via `NotificationsService.processPendingOutbox()`).
- External SMS/push delivery, production object storage, D6 file-limit/retention approvals, and real institute GPS policy configuration remain outside this branch.
- Physical-device verification of live camera capture, mock-location flags, OS permission prompts, and real GPS drift remains open until mobile integration.
- No `progress` module (`GET /v1/students/:id/progress`) or `coursework` module (#14) is merged on `main` yet.

## Backend sign-off status

**Status: SIGNED OFF (attendance backend scope — #5, #6, #9, #10, #12 reads, #13).**
All attendance integrity, authorization, concurrency, idempotency, real-DB notification delivery, privacy, and count-reconciliation checks passed (62/62 tests across 8 suites). Shared Priority 1 backend sign-off remains **pending** merge and verification of #3 (`GET /me/student`), #7 (batch selection), #14 (coursework/submissions), and #16 (`GET /students/:id/progress`).

## Frontend readiness and blockers

Mobile frontend implementation in `frontend/mobile/` was **not started**, per [PRIORITY_1_ROADMAP.md](PRIORITY_1_ROADMAP.md#backend-acceptance-checks) and [DEVELOPER_HANDOFF.md](DEVELOPER_HANDOFF.md#frontend-build-and-verification). Current blockers:

1. **Shared backend acceptance gate not met:** #3, #7, #14, and #16 are not merged on `main`.
2. **No `studentId` discovery endpoint on `main`:** `GET /v1/me/session` omits `studentId` and `GET /v1/me/student` (#3) is unmerged, blocking student calls to `GET /v1/students/:id/attendance`.
3. **No shared mobile shell from Ayush (#16):** `frontend/mobile/` is still the starter health-check scaffold with no navigation, 5-tab bar (`Home · Academics · Progress · Fees · Profile`), Home shortcut, design tokens, Manrope fonts, or reusable components.
4. **No mobile auth/API client from Alok (#15):** no OTP login UI, secure token storage, or account-switch cache clearing.
5. **Missing mobile dependencies & native config:** no camera, location, secure-store, navigation, SVG/font, or test packages in `frontend/mobile/package.json`; no permission plugins in `frontend/mobile/app.json`.
6. **Check-in window metadata gap:** `GET /v1/me/sessions` does not yet expose `opensAt`, effective `cutoff`, `closedAt`, or current attendance status.
7. **Design reference note:** local `Ambition - Final Mobile App.pdf` exists (`docs/designs/`), `ambition ui.fig` is not present locally; omit QR per `DEVELOPER_HANDOFF.md` (*"No new QR requirement"*).

## Handoff notes for Ayush (#16)

- Consume `AttendanceCountsService.forStudent(actor, studentId, { batchId, from, until, asOf })` for the `attendance` object in `GET /v1/students/:id/progress` (`eligible: 2, present: 1 → 50%`; `eligible: 0 → percent: null`).
- Pass explicit `from`/`until` UTC instants or include `batchId` when reconciling `GET /v1/students/:id/attendance` with batch-local `GET /v1/staff/batches/:id/attendance?date=YYYY-MM-DD`.
- Coordinate the `studentId` discovery path (`GET /v1/me/student` from #3 or adding `studentId` to `GET /v1/me/session`) and confirm teacher historical-enrollment visibility policy before starting mobile Issue #17 UI.
- Remember `Cache-Control` returns `no-store` on `/v1/sessions/:id/attendance`, `/v1/students/:id/attendance`, and error responses, and `private, no-store` on `/v1/assets/:id/content`.
