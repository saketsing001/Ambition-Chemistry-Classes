# Proposed API contracts

The [OpenAPI contract](../backend/contracts/openapi.json) (`1.0.0`) covers health, batch management and scheduling (#4), [identity and sessions](../backend/README.md) (#5), [private uploads and downloads](ISSUE_6_FILES_HANDOFF.md) (#6), the student directory and enrolled rosters (#8), [linked students](ISSUE_9_ACCESS_HANDOFF.md) (#9), [notifications inbox](ISSUE_10_NOTIFICATIONS_HANDOFF.md) (#10), attendance reads and announcements (#12), [attendance check-in](ISSUE_13_ATTENDANCE_HANDOFF.md) (#13), and [coursework and submissions](ISSUE_14_COURSEWORK_HANDOFF.md) (#14). Other operations below remain proposals. Production storage, file limits and retention still require D6 approval.

**Batch catalogue change.** The free-text `timing` field on `Batch` has been replaced by `medium` (`HINDI` or `ENGLISH`), `defaultStartTime` and `defaultEndTime` (`HH:MM`), `defaultWeekdays` (`MON` through `SUN`), and optional `endsOn` (`YYYY-MM-DD`). Public `GET /batches` and `GET /batches/{id}` require at least one active fee plan.

## Common conventions

- Prefix paths with `/v1`. Use JSON except for the approved private file transfer mechanism. Return opaque string IDs, ISO 8601 UTC instants and calendar dates as YYYY-MM-DD. Format times in the batch time zone.
- Resolve the principal, active role, links and enrollment on the server. Treat path IDs as targets only. Scope before filtering, counting or paginating. Return minimal fields per role. Staff provisioning and guardian-link verification remain separate workflows.
- Staff sign-in requires a verified, enabled [manually provisioned account](DATABASE.md#manual-staff-provisioning) with an active staff grant. Registration and sign-in must never issue staff grants.
- Staff lists accept `cursor` and bounded `limit`. Proposed default 25 and maximum 100. Return `items`, `nextCursor` and authorized `total`. Sort by stable key plus ID. Reset the cursor if filters change. Keep public catalogue responses as arrays until a versioned change is agreed.
- Use `201` for creation, `200` for reads, updates and accepted replays, and `204` for successful revocation. Use a client-generated `Idempotency-Key` for retried creation, submission and publish operations. Same actor, role, route, key and equivalent body return the original resource after fresh authorization. Changed payload returns `409`. Use a revision or conditional write for competing edits.
- Errors use a stable code and safe message. Proposed example `{"error":{"code":"SELECTION_CLOSED","message":"Choose an available batch."}}`. Use 400 for invalid input, 401 for missing or expired identity, 403 for denied actions, 404 to conceal inaccessible records, 409 for conflicts, 413 for oversize files, 429 for throttling and 503 for unavailable dependencies. Avoid exposing identity existence or provider details.

## Operations to agree before implementing

Paths in each row share the named owner. Each contract PR should add the exact schema, parameters, scopes, examples and error responses to OpenAPI before consumers integrate.

| Issue | Proposed operation | Request → successful response | Access and failure case |
| --- | --- | --- | --- |
| #5 Yash | POST /auth/challenges and /auth/verify | Phone and role → challenge ID and expiry. Challenge ID and code → scoped session. | Public initiation with rate limits. Reject replay and expiry. Never echo codes. |
| #5 Yash | GET /me/session and POST /auth/logout | Verified context → role and allowed account state. Logout ends session. | Staff require an existing grant and use a secure cookie. Deny revoked grants. |
| #3 Alok | POST /students and GET /me/student (implemented) | Register once, then read the signed-in student's profile without parameters | Verified student only. Pending registration returns 404. Guardian contact creates no link. |
| #4 Ayush | GET /batches and /batches/{id} | Optional classLevel, medium filters → public summaries or detail with structured schedule and active plan versions | Return only unarchived offers with at least one active fee plan. No student, roster, or staff data. |
| #4 Ayush | POST /staff/batches and PATCH /staff/batches/{id} | Name, classLevel, medium, defaultStartTime, defaultEndTime, defaultWeekdays, startsOn, optional endsOn, timeZone and plan terms → saved batch | Admin only. Validate schedule, positive amounts and schedule sum. Reject date/time-zone changes that strand active, closed, or attendance-bearing sessions (`409 BATCH_DATES_CONFLICT`). Retire old plans without rewriting prior terms. `Idempotency-Key` verifies `grantId`, fingerprint and expiry. |
| #4 Ayush | POST /staff/batches/{id}/sessions/bulk and /sessions | Date range, weekdays, holiday exclusions, optional time overrides & teacherId (bulk); or single `startsAt`, `endsAt`, optional `closesAt` & `teacherId` → generated/created `ClassSession` rows | Admin (any batch) or actively assigned Teacher. Transactional, race-safe overlap exclusion (`409 BATCH_SCHEDULE_CONFLICT` / `TEACHER_SCHEDULE_CONFLICT`), back-to-back allowed. |
| #4 Ayush | GET /staff/batches/{id}/sessions | Optional `from`, `until`, `includeCancelled` → scheduled sessions in batch time zone | Admin or actively assigned Teacher. |
| #4 Ayush | PATCH /staff/sessions/{id} and POST /staff/sessions/{id}/cancel | Reschedule times/teacher or soft-cancel without deleting history | Admin or assigned Teacher (`404` if unassigned). Reject closed, cancelled (on PATCH) or attendance-bearing sessions (`409 SESSION_LOCKED`). Emits `SESSION_RESCHEDULED` / `SESSION_CANCELLED` outbox events. |
| #4 Ayush | GET /me/sessions | Optional `from`, `until`, `batchId`, `includeCancelled` → enrolled batch sessions | Student only (`403` for guardian/staff). Pending/withdrawn selections (`startsAt IS NULL`) return `[]` / `404` with `batchId`. Future enrollments see sessions on/after `startsAt`; expired enrollments return `[]` / `404` for upcoming reads and only in-period sessions for explicit historical `from`/`until` ranges. Date-only filters use UTC. |
| #7 Alok | POST /me/selections and GET /me/selections (implemented) | Batch UUID and optional plan UUID → pending selection or newest-first array | Registered student only. Require a class-matched catalogue batch with an active plan. Reject mismatched or retired plans. A selection never grants access. |
| #9 Yash | GET /me/linked-students | Guardian only. Returns `{ items: [{ studentId, name, classLevel, relation }] }` or `{ items: [] }` | No arbitrary link creation. Recheck access on every child read. |
| #8 Ayush | GET /staff/students and /staff/students/{id} | `search`, `batchId`, `classLevel`, `status`, `limit` (1–100, default 25), `cursor` → `{ items, nextCursor, total }` sorted `registeredAt DESC, id DESC`; profile returns active verified guardians & scoped enrollment history | Admin (all students; search name, email, exact E.164 phone via `phoneLookup`) or Teacher (`ACTIVE` enrollments in actively assigned batches only — pending, withdrawn, upcoming and expired excluded; name search only; `email`/restricted fields omitted; `403` on unassigned `batchId`, `404` on non-active/unrelated profile). Multi-enrollment primary status precedence: `ACTIVE > UPCOMING > PENDING > EXPIRED > WITHDRAWN > REGISTERED`. No secrets, hashes, ciphertexts, or financial/test data. |
| #8 Ayush | GET /staff/batches/{id}/roster | `search`, `limit` (1–100, default 25), `cursor` → `{ batch, items, nextCursor, total }` sorted `startsAt DESC, id DESC` | Admin or actively assigned Teacher (`403` if unassigned, `404` if missing). Strictly `ACTIVE` enrollments only (`startsAt <= now` and `endsAt IS NULL` or `endsAt > now`; `closedAt` does not exclude activated rows). Pending, withdrawn, upcoming and expired enrollments excluded from both items and total. |
| #6 Kishan | POST /assets and GET /assets/{id}/content | Approved purpose and file → validated reference or authorized private download | Verify owner, purpose, type, size and record scope. Never expose raw storage keys. |
| #13 Yash | POST /sessions/{id}/attendance | `assetId`, `captureId`, `latitude`, `longitude`, `accuracyMeters` return a `PRESENT` receipt and server `recordedAt` (201 or replay 200). | Student only. Requires an active window, fresh private evidence and approved location. Closure is internal. |
| #12 Ayush | GET /staff/batches/{id}/attendance | Required `date` (`YYYY-MM-DD`) → per-session roster and `{ eligible, present, absent, unmarked }` totals in batch time zone | Admin or actively assigned Teacher (`403` if unassigned). `UNMARKED` kept distinct from `ABSENT`. Cancelled sessions return `state: CANCELLED` with zero totals. No `evidenceId`, photos, or GPS coordinates. |
| #12 Ayush | GET /students/{id}/attendance | Optional `batchId`, `from`, `until`, `limit` (1–100, default 25), `cursor` → paginated history & `{ eligible, present, absent, unmarked }` totals | Own Student, verified linked Guardian (revoked → `404`), Admin, or Teacher (`ACTIVE` enrollment in assigned batch only; `404` otherwise, `403` on unassigned `batchId`). Date-only filters use batch time zone when `batchId` is provided, otherwise UTC. No photos/coordinates. |
| #12 Ayush | POST /staff/announcements | `title`, `body`, `studentIds` (max 200), `batchIds` (max 50) + optional `Idempotency-Key` → announcement & `{ studentTargetCount, batchTargetCount, distinctActiveAudienceCount }` | Admin only (`403` otherwise). Atomic target validation (rejects missing students & missing/archived batches). `distinctActiveAudienceCount` is the deduplicated union of all directly targeted `studentIds` (regardless of enrollment status) plus `ACTIVE` members of targeted `batchIds` (does not filter `Account.disabledAt`; final recipient resolution & `Notice` delivery belong to #10). Writes one `ANNOUNCEMENT_PUBLISHED` `OutboxEvent` (no PII). |
| #10 Kishan | GET /me/notices and PUT /me/notices/{id}/read | Cursor → scoped notices. Mark read → stable readAt | Session recipient only. Recheck source permissions. |
| #14 Kishan | POST /staff/batches/{id}/materials and /staff/batches/{id}/assignments | Title and file or assignment instructions, deadline → published item | Authorized staff only. Validate asset ownership. Emit assignment event once. |
| #14 Kishan | GET /batches/{id}/materials and /batches/{id}/assignments | Batch and cursor → visible published resources and own work status | Check active membership or teaching scope. No classmates’ work. |
| #14 Kishan | GET /assignments/{id} and POST /assignments/{id}/submissions | Authorized details or validated file ID → submission and server time | Only a student can submit their own work. Enforce deadline and D7 retry policy. |
| #14 Kishan | GET /staff/assignments/{id}/submissions and PUT /staff/assignments/{id}/submissions/{studentId}/completion | Scoped submissions or completion decision → reviewer and completion time | Assigned reviewer only. Reject a missing submission or cross-batch change. |
| #16 Ayush | GET /students/{id}/progress | Batch, from, until → eligible counts and percentages | Own, linked or scoped staff only. Use the same source counts for each authorized viewer. |

## Shared examples

For a verified student who selects a batch, return only pending state. The directory finds the profile immediately. The enrolled roster total stays unchanged.

```json
{"id":"11111111-1111-4111-8111-111111111111","batchId":"22222222-2222-4222-8222-222222222222","state":"pending","planId":null}
```

For a separate fictional enrolled student, use a two-session, two-assignment period. This is a dedicated integration fixture, independent of the fourteen-day demo seed.

```json
{
  "studentId": "student-a",
  "batchId": "batch-a",
  "from": "2026-12-01T00:00:00Z",
  "until": "2026-12-03T00:00:00Z",
  "attendance": {"present":1,"eligible":2,"percent":50},
  "homework": {"completed":1,"eligible":2,"percent":50},
  "tests": null
}
```

No eligible work gives `{"completed":0,"eligible":0,"percent":null}`. Pending homework counts as incomplete once eligible. Never infer a score from unavailable tests.

## Producer and consumer review

- #11 verifies #3–#9 through HTTP. #15 compares the student and guardian responses with #16. #17 verifies attendance and #18 verifies files and delivery. See [developer handoff](DEVELOPER_HANDOFF.md).
- #13 emits an absence after closure. #14 emits an assignment event on publication. #12 supplies announcement targets. Each passes a stable event key, source reference and event time to #10. No public endpoint accepts arbitrary notification recipients from students.
- Keep checkout, manual payment, reminder scheduling, exam creation and reports outside the P1 API. Document any incompatible change and how older clients will continue to work.
