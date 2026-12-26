# Issue #18 · Private coursework and notification verification

**Owner** Kishan (`@kishan-7070`) · **Reviewer** Yash Gupta (`@yash9359`) · **Branch** `test/18-coursework-notifications` · **Base** `origin/main` (`eecc1f4`)

## Scope

Day 4 backend verification exercising **#6 (files)**, **#10 (notifications)**, **#12 (announcements)**, **#13 (attendance closure / absence events)**, and **#14 (coursework & submissions)** together. No schema migrations, no new dependencies, and **no mobile UI implementation on this branch** (see [Frontend readiness and blockers](#frontend-readiness-and-blockers)).

## Test suites added

| File | Purpose |
| --- | --- |
| [issue-18-unit.test.cjs](../backend/test/issue-18-unit.test.cjs) | No-DB HTTP + real `LocalPrivateStorage` verification: interrupted uploads (polling cleanup), spoofed files, authorized download headers (`nosniff`, `private, no-store`, `default-src 'none'; sandbox`), cross-batch/guardian download & write denials, past publish deadline (`400`), late submission (`409`), post-deadline idempotent replay (`200`), submission asset reuse (`409`), `2 eligible / 2 submitted / 0 completed → 1 completed (50%)` + `0/0/0` empty period, exact recipient sets for announcement/assignment/absence events, transient failure retry (`attempts === 1`, `0` partial notices), and live guardian revocation. |
| [issue-18.test.cjs](../backend/test/issue-18.test.cjs) | Disposable local PostgreSQL integration test covering the same end-to-end assertions against real SQL migrations and constraints (restores `process.env` and records real `AuthSession.id`). |
| [package.json](../backend/package.json) | Added `test:issue18:unit` and `test:issue18` scripts. |

## Verification results

| Command | Result |
| --- | --- |
| `npx --yes pnpm@10.34.10 check` | **PASS** (`prisma validate`, `prisma generate`, all 3 typechecks, API build, `test/health.test.cjs`: `1 pass / 0 fail`) |
| `npx --yes pnpm@10.34.10 --filter api test:issue18:unit` | **PASS** (`4 pass / 0 fail`: wrapper + 3 cross-module subtests) |
| `git diff --check` | **PASS** (clean) |
| `pnpm --filter api test:issue18` (real PostgreSQL) | **NOT RUN** — Docker / PostgreSQL is not installed on this workstation; please run during PR review against disposable local PostgreSQL. |

> Simulated in `test:issue18:unit`: `PrismaService` and `IdentityService.authenticate` are mocked in-memory while HTTP routing, guards, `LocalPrivateStorage`, `FilesService`, `CourseworkService`, `CourseworkCountsService`, `AnnouncementsService`, `AttendanceClosureService`, `NotificationsService`, and `AudienceResolverService` execute directly.

## Completion count reconciliation for Ayush (#16)

Verified via `CourseworkCountsService.forStudent(actor, studentId, { from, until, asOf, batchId })` with two eligible assignments in `batchA` (a third cancelled assignment is excluded):

| State | `eligible` | `submitted` | `completed` | Derived % |
| --- | --- | --- | --- | --- |
| Both submitted, neither reviewed | `2` | `2` | `0` | `0%` (**submitted alone does not count**) |
| 1 marked `COMPLETED` (all 4 viewers: student, linked guardian, assigned teacher, admin) | `2` | `2` | `1` | `50%` |
| Empty period | `0` | `0` | `0` | `null` (unavailable) |

## Notification recipient & retry evidence

| Event | Source | Exact verified recipients | Verified invariants |
| --- | --- | --- | --- |
| `ANNOUNCEMENT_PUBLISHED` | `POST /v1/staff/announcements` | `studentA:STUDENT`, `studentB:STUDENT`, `pendingStudent:STUDENT` only | Overlapping targets produce **1 notice** per exact account; idempotent HTTP replay returns `200`; re-dispatch returns `{ processed: false, createdCount: 0 }`. |
| `ASSIGNMENT_PUBLISHED` | `POST /v1/staff/batches/:id/assignments` | `studentA:STUDENT` only | Delivered atomically on publish (**1 notice** per assignment); re-dispatch returns `{ processed: false, createdCount: 0 }`; no other actor notified. |
| `ATTENDANCE_ABSENT` | `AttendanceClosureService.close()` | `studentA:STUDENT`, `guardian:GUARDIAN`, `admin:ADMIN` only | Double-closing emits 1 event; transient failure leaves `attempts === 1`, `processedAt === null`, and `0` partial notices; retry delivers exact 3 recipients (0 to `disabledAdmin`, `revokedGuardian`, `studentB`, `pendingStudent`, teachers); revoking guardian link hides notice (`items: []`) and returns `404` on mark-read. |

## Frontend readiness and blockers

Mobile UI for **Academics, materials, and assignments** (PDF pages 12, 16–18) was **NOT started** and remains **blocked / open**, per Issue #18 and `docs/PRIORITY_1_ROADMAP.md`:

1. Shared backend sign-off across **#15–#18** (including real PostgreSQL execution of `test:issue18`, `test:files`, `test:notifications`, and `test:coursework`) is not yet complete.
2. `frontend/mobile/` is still the starter health-check app — Ayush's **#16** shared UI components, design tokens, and 5-tab navigation shell are not yet on `main`.
3. Online exams remain deferred outside Priority 1.
