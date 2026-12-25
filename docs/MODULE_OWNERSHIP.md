# Proposed module ownership

Use this map for Phase 0 review with the [issue-by-issue handoff](DEVELOPER_HANDOFF.md). Names below are proposed directories under `backend/src/modules/`. They describe one NestJS application. Create a directory when its first approved change lands.

| Owner | Modules and source of truth | Handoffs and reviewer |
| --- | --- | --- |
| Alok | `students` writes Student and the account display name. `selections` manages pending Enrollment rows (`startsAt` null) and resume state. Activation belongs to the verified enrollment workflow. | #3, #7, #11 and #15. Yash reviews identity binding. Ayush consumes directory data and publishes catalogue details. |
| Ayush Maurya | `batches` owns Batch, FeePlan, PlanPart, and `ClassSession` scheduling (generation, rescheduling, cancellation, schedule reads). `directory` owns scoped reads for `GET /staff/students`, `GET /staff/students/:id`, and `GET /staff/batches/:id/roster` (exporting `DirectoryAccess` until #9 lands). `announcements` owns Announcement, targets, `ANNOUNCEMENT_PUBLISHED` outbox intent, and scoped attendance reads (`GET /staff/batches/:id/attendance`, `GET /students/:id/attendance`). `progress` owns scoped progress reads. | #4, #8, #12 and #16. Alok reviews catalogue responses. Yash reviews roster scope, `DirectoryAccess`/`AnnouncementsAccess` → #9 swap, and attendance/session boundaries. Kishan reviews announcement and session-change outbox events. |
| Yash Gupta | `identity` owns Account, Challenge, RoleGrant and AuthSession. `access` owns GuardianLink, TeachingAssignment and Enrollment. `attendance` owns Attendance verification, check-in window closure (`closesAt`/`closedAt`), and absence events on `ClassSession`. | #5, #9, #13 and #17. Alok tests identity and link states. Ayush reviews session totals and `ClassSession` boundary. |
| Kishan | `files` owns Asset. `coursework` owns Material, Assignment and Submission. `notifications` owns OutboxEvent and Notice. | #6, #10, #14 and #18. Yash reviews file access and Ayush reviews counts and recipients. |

## Shared decisions

| Area | Coordinator | How to avoid duplicate work |
| --- | --- | --- |
| Prisma, migrations, connection setup | Yash | Owners propose fields in their PRs. Yash sequences one migration per coherent change and checks cross-module keys. |
| OpenAPI and error format | Yash | Each feature owner supplies their own operations. Agree on shared types first and ask a consumer to review the merged contract. |
| RequestKey and AuditEntry | Yash | Provide shared transactional helpers. The initiating module records its own intent through them. |
| Root tooling and dependency changes | Alok | Coordinate manifest changes, lockfile regeneration and shared checks. |
| Progress and integration evidence | Ayush | Own one calculation. Request eligible counts from Yash and Kishan. Avoid recalculating on either client. |
| Media and event delivery | Kishan | Provide purpose checks and a transactional event writer. Domain owners decide when an event occurs. |

## Boundaries worth testing

1. Alok records interest in a batch. Yash owns the membership predicate. No P1 controller promotes a selection into real enrollment. The payment writer and activation transaction require a later decision.
2. Ayush requests a scoped roster and attendance history. Yash alone decides presence and absence. Kishan alone resolves who receives each notification.
3. A source write and outbox intent must use the same transaction. Pass a transaction-scoped dependency instead of calling a second API or writing another module's tables directly.
4. Agree on interfaces before integration. Avoid circular imports by returning source facts to a coordinating service. Keep shared utilities free of product policy.

## After backend verification

Ayush leads shared components, navigation, Home, Progress and staff workflows. Alok owns registration and Profile. Yash owns attendance and linked guardian views. Kishan owns Academics, teacher coursework and the inbox. Follow the [Day 4–5 handoff](DEVELOPER_HANDOFF.md#frontend-build-and-verification). Use approved designs only.
