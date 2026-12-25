# Database schema (Priority 1 final)

**P1 schema v3 + batch scheduling · Active PostgreSQL + Prisma schema · Policy decisions D1–D8 remain tracked below**

[Open the editable Priority 1 ER diagram in Eraser](https://app.eraser.io/workspace/p02mNIY10dofM7ITnTZf?origin=share). Use Canvas to trace relationships and Document for the composite keys and review notes. The diagrams below are available without Eraser access.

The [active schema](../backend/prisma/schema.prisma) and sequential SQL migrations — [`202612250001_demo`](../backend/prisma/migrations/202612250001_demo/migration.sql), [`202612250002_priority_one`](../backend/prisma/migrations/202612250002_priority_one/migration.sql), [`202612250003_p1_v3`](../backend/prisma/migrations/202612250003_p1_v3/migration.sql), and [`202612250004_batch_scheduling`](../backend/prisma/migrations/202612250004_batch_scheduling/migration.sql) — supersede the [original draft](proposals/priority-1.prisma). Any future schema change must be added as a new forward migration and documented here. Each grant has its own ID. Sessions, notices and retry keys retain that grant identity (and `RequestKey` replay verifies `grantId`). `Account` holds shared identity (`name`, `email`, phone) across all roles while `Student`, `GuardianLink`, and `TeachingAssignment` remain separate tables. `Selection` is merged into `Enrollment` (`startsAt` is `NULL` for pending/withdrawn choices; non-null for activated membership, enforced by DB triggers on `Attendance` and `Submission`). `Batch` stores structured default schedule fields (`medium`, `defaultStartTime`, `defaultEndTime`, `defaultWeekdays`, optional `endsOn`). `ClassSession` represents each scheduled occurrence with `endsAt`, separate `closesAt` for attendance verification, optional scoped teacher attribution (`teacherId` + `teachingAssignmentId`), `rescheduledAt`, and GiST exclusion constraints preventing overlapping non-cancelled sessions per batch and per teacher while permitting back-to-back classes. Attendance assets require a capture reference and issue time. Services still need to verify freshness, ownership and current permissions. The [seed workflow](DATABASE.md) creates demo records only.

The most important distinction is **registered → selected → enrolled**. If a student registers and picks a batch, Ayush's directory should find the student, Alok's profile should resume the selection, and Yash's membership check should still deny Kishan's private files. The roster count must stay unchanged.

See [what each table stores](#what-each-table-stores) for a guide to the 24 Priority 1 tables and six demo tables.

## Upgrading to v3

The [v3 migration](../backend/prisma/migrations/202612250003_p1_v3/migration.sql) verifies name and choice transfers in one transaction before removing the old fields and table. Existing memberships keep their enrollment IDs, including attendance and submission references. A choice without a membership keeps its selection ID. For an activated choice the former selection ID is retired. Check any external references to those IDs before upgrading a populated environment.

- Store a student's display name on Account in the same transaction as registration. Name and email are optional at account creation. Only collect optional student details when needed. Keep addresses and proposed contacts protected.
- The diagram leaves GuardianRelation values unspecified. This implementation uses FATHER, MOTHER, OTHER and UNSPECIFIED. Old links receive UNSPECIFIED. New links require an explicit value.
- Pending choices have null startsAt and closedAt. A choice closed without a start is withdrawn. Only one pending choice is allowed per student and batch. The selections API continues to use the pending row ID.
- Membership at time t requires startsAt <= t and either no endsAt or t < endsAt. The closedAt field tracks the choice, while endsAt ends membership. Never authorize from the existence of a row alone. Database triggers reject attendance and submissions for unactivated choices. Services must still check the relevant time window, ownership and batch.

## Decisions for the team

Record decisions in a review PR. Each reviewer can accept their rows or propose a specific change with an example. All rows start **pending**. Owner names indicate who prepares the decision.

| ID | Owner and reviewer | Proposed default | Question before adoption |
| --- | --- | --- | --- |
| D1 | Yash + Alok | [Manual staff provisioning](DATABASE.md#manual-staff-provisioning) is confirmed. Proposed defaults are one institute, explicit role grants and one active role per session. | Can a number serve multiple roles? How will staff authenticate and who handles revocation? Is branch isolation needed at launch? |
| D2 | Alok + Yash | A submitted guardian contact grants no access. Separate verified links support siblings and revocation. | Who verifies each link or phone change? Can a student have multiple guardians? How long can pending contacts be kept? |
| D3 | Alok + Ayush | One open selection per student and batch, multiple distinct batches possible, dated enrollment periods | Should selecting a second batch replace the first? Can a student rejoin, transfer or pause? Who authorizes manual entry? |
| D4 | Ayush + Yash | Immutable INR plan versions, dated parts, one-time plan has one part | Are dates fixed or relative to joining? Which verified payment activates enrollment? What happens after refunds? |
| D5 | Yash + Ayush | Multiple sessions per day, one result per eligible student per session, final absence at closure | Who schedules or cancels sessions? Confirm time zone, accuracy threshold, radius, late rules and correction policy. |
| D6 | Kishan + Yash | Private validated assets, strict purpose separation, transient location check | Approve storage, file limits, retention for photos and files, and whether any location evidence must be retained. |
| D7 | Kishan + Ayush | One submitted file per assignment and enrollment, staff completion, no late replacement | Are revisions, multiple files, grace periods, excused work or retroactive assignments needed? |
| D8 | Ayush + all | Progress uses eligible closed classes and due assignments. In-app notices first. | Confirm denominator rules, rounding, assignment recipients, admin audience and any external delivery requirement. |

If D1 requires multiple institutes, revisit every ownership key, uniqueness constraint, query and access test before adoption. A batch is an academic group, not a tenant.

## What each table stores

The table names match the [active Prisma models](../backend/prisma/schema.prisma). The examples describe how the planned APIs should use these records. A database relationship alone does not authorize access.

### Identity and access

| Table | What one row represents |
| --- | --- |
| `Account` | Shared identity, optional name and email, phone verification and account status. |
| `RoleGrant` | One period during which an account holds a role. Granting the same role again after revocation creates a new grant ID. |
| `Challenge` | One OTP challenge, including its verifier, attempt count, expiry, use and invalidation. Verification can begin before an account exists. |
| `AuthSession` | A login tied to a specific role grant, with a token digest, expiry and revocation time. |
| `Student` | Registration and academic details, optional birth date, school, protected address and proposed guardian name for one account. A proposed guardian contact does not grant access. |
| `GuardianLink` | A verified link and relationship type between a guardian account and one student. Siblings need separate links, each independently revocable. |

### Batches and enrollment

| Table | What one row represents |
| --- | --- |
| `Batch` | A class group (morning and evening are separate batches) with academic level, `medium` (`HINDI`/`ENGLISH`), structured `defaultStartTime`/`defaultEndTime` (`TIME(0)`), `defaultWeekdays` (`Weekday[]`), `startsOn`, optional `endsOn`, `timeZone` and archive status. |
| `TeachingAssignment` | One period of a teacher's assignment to a batch. A new assignment has its own ID so earlier assignments remain traceable. Composite unique `(id, teacherId, batchId)` supports scoped session attribution. |
| `FeePlan` | A version of a batch's one-time or installment pricing, with the total in paise. |
| `PlanPart` | One scheduled amount and due date within a fee plan. It does not establish that anyone paid. |
| `Enrollment` | A saved choice with an optional plan and, after activation, a membership period. Use active enrollments for roster counts and batch access. |

### Attendance and coursework

| Table | What one row represents |
| --- | --- |
| `ClassSession` | One scheduled occurrence of a `Batch`, with `startsAt`, `endsAt`, separate `closesAt` for attendance verification, `locationPolicyVersion`, optional scoped teacher attribution (`teacherId` + `teachingAssignmentId`), `rescheduledAt`, `closedAt`, `cancelledAt` and timestamps. Supports multiple non-overlapping classes per day (no unique constraint on batch + date). |
| `Attendance` | One enrollment's attendance result for one class session, with an optional link to private evidence. |
| `Asset` | Metadata for a private file, including ownership, purpose, storage key, validation and removal. Attendance evidence also requires a capture ID and issue time. |
| `Material` | A study file associated with a batch, its author and its publication time. |
| `Assignment` | Homework for a batch, with instructions, an optional attachment, a deadline and publication or cancellation times. |
| `Submission` | One enrollment's uploaded work for an assignment, with submission time, reviewer and completion time. |

**Student progress** is calculated from eligible class sessions, attendance, assignments and submissions. See the [counting example](#attendance-learning-and-progress) for how enrollment dates affect the percentages.

### Announcements and delivery

| Table | What one row represents |
| --- | --- |
| `Announcement` | A staff-authored message with its title, body and creation time. |
| `StudentTarget` | One student selected directly for an announcement. |
| `BatchTarget` | One batch selected for an announcement. Combine its members with direct targets and remove duplicates before delivery. |
| `OutboxEvent` | An event awaiting or completing processing, with a unique event key, source reference, retry count and processing times. |
| `Notice` | An inbox item for one event, recipient and role. It retains the original role grant and records when the recipient read it. |

### Audit and retries

| Table | What one row represents |
| --- | --- |
| `AuditEntry` | A record of who performed an action, in which role, on which record and when. |
| `RequestKey` | A request fingerprint and resulting resource reference for a retry key. Before reusing a result, the service must check the grant, request fingerprint and expiry. |

### Demo data only

The [local seed workflow](DATABASE.md) populates these six isolated tables. Use the Priority 1 models above for feature development.

| Table | What one row represents |
| --- | --- |
| `DemoUser` | A fictional user with optional batch and guardian links. |
| `DemoBatch` | A sample class group and its academic level. |
| `DemoAssignment` | A sample homework task for a demo batch. |
| `DemoSubmission` | One demo student's submission status for an assignment. |
| `DemoAttendance` | A daily present or absent flag for one demo student. |
| `DemoNotice` | A sample inbox message for one demo user. |

## How to read the diagrams

GitHub renders these Mermaid ER diagrams in Markdown preview. `||` means exactly one, `o|` zero or one, and `o{` zero or many. Diagrams show the main joins. The Prisma schema includes secondary references such as authors and reviewers.

### Identity, catalogue and enrollment

```mermaid
erDiagram
  Challenge {
    uuid id PK
    string destinationLookup
    string purpose
    datetime expiresAt
    datetime consumedAt
  }
  Account ||--o{ RoleGrant : holds
  RoleGrant ||--o{ AuthSession : scopes
  Account ||--o| Student : identifies
  Account ||--o{ GuardianLink : guardian
  Student ||--o{ GuardianLink : linked
  Account ||--o{ TeachingAssignment : teacher
  Batch ||--o{ TeachingAssignment : assigned
  Student ||--o{ Enrollment : chooses
  Batch ||--o{ Enrollment : selected
  Batch ||--o{ FeePlan : versions
  FeePlan ||--o{ PlanPart : schedules
  FeePlan o|--o{ Enrollment : quotes
```

| Feature and issue | Read and write rules |
| --- | --- |
| §1 · #3, #5, #7 | A challenge may precede an account. Consume it once for its bound purpose and destination. Persist a protected contact and lookup value only after verification. One profile per student account. Derive role from verified grants. |
| §11 · #9 | Check current grant, active link and target student on every read. Revocation ends access immediately, including cached sessions and deep links. Guardians cannot change links or academic records. |
| §2 · #4 | Archive batches instead of deleting history. Store the advertised timing separately from actual class sessions. Keep one current version per offered plan kind. Freeze accepted terms. |
| §6 · #8 | Build directory rows from Student, not Enrollment. Join only authorized selections and enrollments. An assigned teacher sees the relevant roster, never another batch through a shared student. |
| §§1–2 · #7, #9 | Only a verified payment or audited manual payment may activate a selection. A closed choice without a start date is withdrawn. Use isolated synthetic memberships for P1 tests. No production activation route is proposed in P1. |

### Attendance, learning and progress

```mermaid
erDiagram
  Batch ||--o{ ClassSession : schedules
  Account o|--o{ ClassSession : teaches
  TeachingAssignment o|--o{ ClassSession : scopes
  ClassSession ||--o{ Attendance : records
  Enrollment ||--o{ Attendance : qualifies
  Asset o|--o| Attendance : evidence
  Batch ||--o{ Material : offers
  Asset ||--o{ Material : supplies
  Batch ||--o{ Assignment : publishes
  Asset o|--o{ Assignment : attachment
  Assignment ||--o{ Submission : receives
  Enrollment ||--o{ Submission : submits
  Asset ||--o{ Submission : homework
```

- **§2 Scheduling (`ClassSession`) · #4** — No separate recurring-schedule table is used. Bulk generation expands a date range, weekdays and excluded holidays into `ClassSession` rows using the batch's structured defaults (or explicit overrides) in `batch.timeZone`. Half-open GiST exclusion constraints (`[startsAt, endsAt)`) prevent overlapping non-cancelled sessions for the same batch and for the same assigned teacher under concurrent requests while allowing back-to-back sessions and multiple sessions per day. Cancelled sessions are excluded from overlap checks and attendance. Batch `startsOn`/`endsOn`/`timeZone` updates are rejected (`409 BATCH_DATES_CONFLICT`) if any active, closed, or attendance-bearing session would fall outside the updated bounds. Rescheduling and cancellation emit `SESSION_RESCHEDULED` / `SESSION_CANCELLED` `OutboxEvent` entries transactionally; closed or attendance-bearing sessions cannot be modified or cancelled.
- **§2 Student schedule authorization (`GET /v1/me/sessions`)** — `STUDENT` role only (`403` for guardian/staff). Visibility is evaluated per session occurrence against activated `Enrollment` rows (`startsAt IS NOT NULL`): a session is visible iff `enrollment.startsAt <= session.startsAt` and (`enrollment.endsAt IS NULL` or `session.startsAt < enrollment.endsAt`). `closedAt` tracks the choice state and does not revoke an activated membership. Pending (`startsAt IS NULL, closedAt IS NULL`) and withdrawn (`startsAt IS NULL, closedAt IS NOT NULL`) choices never grant schedule access (`[]` on list, `404` when probing `?batchId=`). Future enrollments see only sessions starting on/after their `startsAt`. Expired enrollments see nothing on default upcoming reads (`from = now`) and `404` with `?batchId=`, while explicit historical `from`/`until` reads return only sessions that occurred during `[enrollment.startsAt, enrollment.endsAt)`. Cancelled sessions are excluded by default.
- **§7 · #13, #17** — Store concrete session windows (`closesAt` remains separate from `endsAt`), server time and the version of the approved location policy. Resolve that version from protected configuration. Validate live capture, accuracy and radius on the server. Rejecting a capture leaves the student unmarked. Serialize check-in and closure on the same session. At closure create absent rows only for eligible missing students and emit the events atomically. A cancelled session contributes nothing.
- **§8 · #6, #14, #18** — Validate the asset owner, purpose, batch entitlement and readiness before attachment or download. A published eligible assignment without a submission is pending. A submission is submitted until completion with a reviewer. Revisions would need a version table before permitting replacements. Retain metadata after purging bytes only for the approved period.
- **§10 · #16** — Derive progress from source facts. Use the same student, batch, period and as-of instant for every viewer. Aggregate attendance and homework separately before joining to avoid multiplying counts. Return `null` for a zero denominator. Do not persist percentages on Student.

**Proposed counting example.** Use half-open periods [start, end). A student's enrollment covers a class if active at its start. Count closed, non-cancelled sessions starting in the period. Count a published, non-cancelled assignment once if due in the period by the as-of instant and the student was enrolled at its due time. Count it as complete only if reviewed by that instant. A transfer must not count one assignment twice. One present of two sessions and one completed of two assignments gives **50% and 50%**. A third session before enrollment and a future assignment change neither figure. Confirm D7–D8 before building.

### Notifications, retries and audit

```mermaid
erDiagram
  Account ||--o{ Announcement : sends
  Announcement ||--o{ BatchTarget : targets
  Batch ||--o{ BatchTarget : audience
  Announcement ||--o{ StudentTarget : targets
  Student ||--o{ StudentTarget : audience
  OutboxEvent ||--o{ Notice : delivers
  RoleGrant ||--o{ Notice : receives
  RoleGrant ||--o{ RequestKey : retries
  Account ||--o{ AuditEntry : performs
```

**§12 · #10, #12, #18.** Commit a source change and its delivery intent together. The outbox stores an event kind and stable reference, without personal content. For attendance use session plus enrollment as the source. For coursework and announcements use the published record ID. These references are application-validated, not database foreign keys. Use a closed set of resolvers and reject unknown sources.

- Deduplicate the union of selected students and batch members. Resolve the audience at publication and recheck permission before delivery and read. For P1, materialize recipient Notice rows in the publishing transaction. If delivery moves fully asynchronous, persist a recipient snapshot before dispatch. Do not expand old announcements to new students.
- One notice per event, account and role. A missed session goes to the student, linked guardians and authorized admins. Never expose another student's information in a notification preview.
- Bind retry keys to the authenticated role, operation and payload fingerprint. Save the resource reference atomically. Identical retries reauthorize and read the existing result. Reject changed input under the same key. Natural uniqueness must survive key expiry.
- Audit sensitive changes with actor, action, subject reference and time. Keep audit writes append-only. Never include raw request bodies, contact details, credentials or media. Define retention and restricted readers before launch.

## What the database can enforce

| Layer | Safeguard | Verification before merge |
| --- | --- | --- |
| Prisma schema | Composite references bind plan to batch, scoped teacher sessions to `TeachingAssignment(id, teacherId, batchId)`, and attendance or submission to the same batch as enrollment. | Try a cross-batch insert for each relationship and expect failure. |
| Prisma schema | Unique profile, one attendance or submission per enrollment and source, unique event and delivery keys. | Race identical requests using two connections. Verify one durable result. |
| SQL migrations | Partial unique indexes for live guardian pairs, open student/batch selections and current batch/plan kinds. GiST exclusion constraints prevent overlapping activated enrollment periods per student/batch and overlapping non-cancelled `ClassSession` windows per batch and per teacher (`[startsAt, endsAt)` allows back-to-back). Triggers block `Attendance`/`Submission` on pending (`startsAt IS NULL`) enrollments. | Test parallel open rows, overlapping and back-to-back periods, pending enrollment triggers, and cancelled session slot reuse. |
| SQL migrations | Check positive amounts and part numbers, structured batch time/date/weekday bounds, `endsAt > startsAt`, paired `teacherId`/`teachingAssignmentId`, valid closure or cancellation, reviewer/completion pairing and evidence on present rows only. | Reject impossible states and reversed dates. |
| Transaction or service | Enforce role validity, upload purpose, enrollment eligibility and plan totals across rows. Lock the plan when validating parts. Use scoped access checks on every read and write. | Inject failure before commit. Recheck totals, attendance, access, notices and audit records after rollback. |

Use UUID identifiers, UTC instants and an institute time zone for local dates. Store money in whole paise and serialize large integer amounts as decimal strings. The draft uses restricted deletes. Define an approved redaction and purge process before collecting personal data. Lookup protection, staff identity provider, storage and communication providers remain open decisions.

## Later extensions for the other five features

These are conceptual connections only. The P1 draft deliberately omits these tables.

```mermaid
erDiagram
  Enrollment ||--o{ Invoice : owes
  Invoice ||--|{ Installment : schedules
  Payment ||--o{ Allocation : applies
  Installment ||--o{ Allocation : settles
  Payment ||--o| Receipt : documents
  Payment ||--o{ Adjustment : reconciles
  Installment ||--o{ FollowUp : tracks
  Batch ||--o{ Exam : offers
  Exam ||--o{ QuestionVersion : freezes
  Exam ||--o{ Attempt : receives
  Enrollment ||--o{ Attempt : qualifies
  Attempt ||--o{ Answer : saves
  QuestionVersion ||--o{ Answer : answers
  Attempt ||--o| ExamResult : grades
```

- **§3 Payments** — Create immutable obligations from the selected plan. Include payer identity, currency, verified amount and source. Deduplicate provider transaction IDs and webhook event IDs separately. Lock applicable obligations before allocation. Two real charges must both be recorded. Reconcile excess without duplicate enrollment. Commit allocations, receipt, applicable enrollment and notification intent together. Manual corrections need an audited adjustment.
- **§4 Reminders** — Derive pending and overdue from unpaid installments in institute time. Key reminders by installment, due version, stage and recipient. Recheck before sending. Upcoming and due reminders go to student and guardian. Overdue adds admin. Successful payment goes to student and admin.
- **§5 Finance and §13 reports** — Compute collections net of adjustments from the ledger, separate expected and collected amounts, and scope exports. Reconcile totals before adding cached summaries. Use enrollment and academic facts for student, batch and attendance reports.
- **§9 Tests** — Preserve immutable question and chapter versions, scoped answer keys, attempt deadlines, revisions and publication timestamps. Bind answers to the attempt's exam version. Serialize finalization against saves. Only published results feed student and guardian history, scores and chapter progress. See [future exam design](ARCHITECTURE.md).

## Review and adoption

1. Compare this draft to [module ownership](MODULE_OWNERSHIP.md) and [API contracts](API_CONTRACTS.md). Record the four reviews below against one revision.
2. Resolve D1–D8 or mark the affected operation blocked. Obtain explicit approval for auth, personal data, payment and permission decisions. Incorporate approved changes in a separate implementation PR.
3. Review generated SQL, extra constraints and rollback on an isolated database. Keep Demo records separate from real identities. Never import fixtures as production accounts or turn demo labels into credentials.
4. Only after review, introduce approved modules in dependency order. Keep the existing seed workflow working. Verify a fresh install and upgrade of a populated development database.

| Reviewer | Evidence requested | Decision and PR |
| --- | --- | --- |
| Alok | Duplicate profile and selection, resumed state, changed phone | Pending |
| Ayush Maurya | Plan revisions, roster totals, progress denominators | Pending |
| Yash Gupta | Auth, revocation, overlapping periods, closure race | Pending |
| Kishan | Asset lifecycle, deadlines, audience snapshot and retries | Pending |
