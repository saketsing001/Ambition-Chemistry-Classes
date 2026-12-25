# Ambition Chemistry Classes — architecture and tech stack

**First milestone** — Follow the [Priority 1 roadmap](PRIORITY_1_ROADMAP.md). Register a student, select an admin-created batch and verify the pending student through the staff directory API. Keep enrolled access separate.

**Decision status** — The pnpm workspace uses TypeScript, Expo with React Native, Next.js, NestJS on Node.js and Prisma for PostgreSQL. The health endpoint and client connectivity checks are implemented. Domain modules and contracts beyond health are planned. Supporting tools listed below are suggestions unless present in the manifests.

## Architecture review

Review the proposed [data model](DATABASE_SCHEMA.md), [API boundaries](API_CONTRACTS.md) and [module owners](MODULE_OWNERSHIP.md) before adopting any application tables. The following architecture describes the intended direction.

Keep one modular API for four developers. Two clients need the same enrollment, link and batch decisions. Splitting those rules across services would add synchronization work to every feature. Keep controllers thin, call the owning module for writes and let progress read counts without modifying attendance or submissions.

- **backend/** owns persistence, authorization and the [HTTP contract](../backend/contracts/openapi.json). Only GET /v1/health runs today. The batches example is for component development.
- **frontend/mobile/** and **frontend/dashboard/** consume the same versioned API. Public configuration contains addresses only. Keep Prisma and credentials out of client bundles.
- Add workers when notification retries require them. Save the delivery intent alongside the domain change. Deduplicate by event and recipient. Avoid adding a second database or distributed services until measurements justify the complexity.


## 1. How the system fits together

```mermaid
flowchart TD
    M["Expo app · Student or linked guardian"] -->|HTTPS /v1| API
    W["Next.js dashboard · Teacher or admin"] -->|HTTPS /v1| API
    subgraph API["NestJS API · one deployable application"]
        A["Session and permission checks"] --> B["Enrollment and batch access"]
        B --> C["Attendance"]
        B --> D["Assignments and materials"]
        C --> E["Progress and notifications"]
        D --> E
    end
    B --> DB[("PostgreSQL")]
    C --> DB
    D --> DB
```

Start with a **modular monolith**. One backend handles both interfaces. Each module owns its rules and writes. Use shared membership checks for attendance and coursework. The dashboard calls the same API as mobile. Keep database access and scoring out of the clients.

## 2. What to use and why

| Area | Stack and proposed additions | Implementation decision |
|---|---|---|
| Workspace | TypeScript, pnpm workspaces | Keep the apps in one repository with a shared lockfile. Pin compatible runtime and package manager versions when scaffolding. |
| Student and guardian app | React Native, Expo, Expo Router | Share Android and iOS screens. Keep route files thin and put business behavior in feature modules. Test device integrations in development builds. |
| Staff dashboard | Next.js, React, TypeScript | Build browser-based batch lists, rosters and attendance screens. Keep staff UI separate from the mobile bundle. |
| Client data | TanStack Query and local React state | Cache API reads by account, role and resource. Use component state for forms and navigation. Refresh records after writes or when the app resumes. |
| API | Node.js, NestJS, REST, OpenAPI | Use controllers for request validation and response mapping, services for rules and transactions, and a published contract so both clients can develop in parallel. |
| Persistence | PostgreSQL, Prisma | Use migrations, unique constraints and transactions to protect attempts, scores and later fee records. Keep persistence models internal to the API. |
| Verification | Jest, Supertest, Playwright, physical phones | Unit-test scoring, exercise API permissions with a test database, automate the browser workflow and verify mobile restarts on both platforms. |

Use server-confirmed state for check-ins and homework. Show pending uploads separately. Introduce Redis, queue workers or additional API instances only when measured traffic or background delivery warrants them. See the [capacity plan](CAPACITY.md).

## 3. First integration checklist

Use the [developer handoff](DEVELOPER_HANDOFF.md) for module owners and the [security rules](../.agents/SECURITY.md) for access checks.

- [ ] Agree on request and response examples and coordinate migrations before writing dependent operations.
- [ ] Verify the [backend acceptance checks](PRIORITY_1_ROADMAP.md#backend-acceptance-checks) through HTTP and persistent storage.
- [ ] Start frontend work on Day 4 after all in-scope backend checks pass. Continue integration on Day 5. Reuse the verified contracts for both clients.

## 4. Future reference for online tests (§9)

This proposal is deferred until the team schedules online tests.

### Data and state

- An enrollment connects a student to a batch. The teacher must be assigned to that batch. A test belongs to a batch and has a start, end and duration. Freeze the question version for each attempt so later edits cannot change its score.
- An attempt belongs to the authenticated student and a test. For the single-attempt demo, enforce uniqueness on student and test. The server sets the deadline to the earlier of the test end and the attempt start plus duration.
- Store one current answer per attempt and question, with a revision. Store one result per attempt. Keep the publication time and publishing staff identity for review.
- Normal lifecycle is **in progress → submitted → published**. Submission stores the score privately. Publication makes it visible to authorized viewers. Reject new edits after submission or expiry. Agree on the treatment of unfinished attempts before the demo.

### Proposed API contract

All routes use the `/v1` prefix. Derive identity and role from the verified session. Check access to the specific resource on every request. Never accept a client-calculated score.

| Method and path | Caller | Expected behavior |
|---|---|---|
| `GET /tests` | Student | List eligible tests with availability and attempt status |
| `POST /tests/{testId}/attempts` | Student | Start or resume the eligible attempt. Return questions, options, saved revisions, server time and deadline without keys |
| `PUT /attempts/{id}/answers/{questionId}` | Student | Validate the option and expected revision. Return the saved revision or a conflict for stale edits |
| `POST /attempts/{id}/submit` | Student | Apply remaining valid answers, finalize and grade once. Return confirmation without marks |
| `GET /staff/tests/{testId}/results` | Assigned teacher | List submitted attempts, scores and publication status for the authorized batch |
| `POST /staff/results/{attemptId}/publish` | Assigned teacher | Publish a graded result once and return its publication time |
| `GET /attempts/{id}/result` | Student or authorized linked guardian | Return pending status before publication and the score afterward |

For example, the student receives these two responses for the same synthetic attempt, before and after the teacher publishes.

```json
[
  { "attemptId": "demo-01", "status": "pending_publication" },
  { "attemptId": "demo-01", "status": "published", "score": 4, "maximum": 5 }
]
```

### Handle poor connectivity and retries

1. Alok sends the selected option and last confirmed revision. Mark it saved only after the API acknowledges it. On conflict, reload the current answer and reconcile before retrying.
2. Yash serializes saves and submission against the same attempt. For an authorized identical submission retry, return the stored confirmation even if the deadline has since passed. Reject changed or late submissions.
3. For a fresh valid submission, Yash calls Ayush's server grader with the frozen question version and final answers. Commit final answers, submission status and score together. Roll back all three on failure.
4. Ayush checks staff assignment before publication. Alok refreshes the result for the same attempt and clears private cached data on account changes. A guardian can view a linked published result but cannot attempt the test.

## 5. Later release checks

Verify payment events on the server and commit receipts, balances and enrollment together. Exercise the exam workflow with synthetic cohorts and verify hidden marks, duplicate submission and restart recovery. Measure the [2,000-student exam workload](CAPACITY.md) before making a production capacity commitment.
