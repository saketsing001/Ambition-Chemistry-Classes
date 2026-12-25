# Ambition Chemistry Classes — architecture and tech stack

**First milestone** — A student submits five MCQs on Android or iOS. A teacher publishes the score from the web dashboard. The student reopens the same attempt and sees the published result. Use this journey to test the whole system before adding payments or attendance.

**Decision status** — React Native, Expo and TypeScript are selected for mobile. The dashboard, server, database and supporting libraries below are recommendations for team review before scaffolding. This repository currently contains planning documents. All paths, endpoints and examples below describe the proposed implementation.

## 1. How the system fits together

```mermaid
flowchart TD
    M["Expo app · Student or linked guardian"] -->|HTTPS /v1| API
    W["Next.js dashboard · Teacher or admin"] -->|HTTPS /v1| API
    subgraph API["NestJS API · one deployable application"]
        A["Session and permission checks"] --> B["Enrollment and batch access"]
        B --> C["Tests and attempts"]
        C --> D["Grading and result publication"]
    end
    B --> DB[("PostgreSQL")]
    C --> DB
    D --> DB
```

Start with a **modular monolith**. One backend handles both interfaces. Each module owns its rules and writes. Keeping submission and grading in one application lets the team commit a five-question result in one database transaction. The dashboard calls the same API as mobile. Keep database access and scoring out of the clients.

## 2. What to use and why

| Area | Recommended tools | Implementation decision |
|---|---|---|
| Workspace | TypeScript, pnpm workspaces | Keep the apps in one repository with a shared lockfile. Pin compatible runtime and package manager versions when scaffolding. |
| Student and guardian app | React Native, Expo, Expo Router | Share Android and iOS screens. Keep route files thin and put exam behavior in feature modules. Test device integrations in development builds. |
| Staff dashboard | Next.js, React, TypeScript | Build browser-based batch lists, review and publication screens. Keep staff UI separate from the mobile bundle. |
| Client data | TanStack Query and local React state | Cache API reads by account, role and resource. Use component state for the selected option and navigation. Refresh the result after publication or when the app resumes. |
| API | Node.js, NestJS, REST, OpenAPI | Use controllers for request validation and response mapping, services for rules and transactions, and a published contract so both clients can develop in parallel. |
| Persistence | PostgreSQL, Prisma | Use migrations, unique constraints and transactions to protect attempts, scores and later fee records. Keep persistence models internal to the API. |
| Verification | Jest, Supertest, Playwright, physical phones | Unit-test scoring, exercise API permissions with a test database, automate the browser workflow and verify mobile restarts on both platforms. |

Start with server-persisted answers. Show pending changes separately from acknowledged saves. Decide on protected local draft storage before promising offline recovery. Introduce Redis, queue workers or additional API instances only when measured traffic or background delivery warrants them. See the [capacity plan](CAPACITY.md).

## 3. Where each teammate works

| Owner | Proposed paths | First deliverable |
|---|---|---|
| Alok | `apps/mobile/app/`, `apps/mobile/src/features/exams/` | Test list, instructions, timer, saved answers, submission and published result |
| Yash | `apps/api/src/modules/identity/`, `batches/`, `attempts/`, `apps/api/prisma/`, `packages/contracts/` | Verified sessions, enrolled batch fixture, attempt API, migrations and shared response types |
| Ayush Maurya | `apps/dashboard/`, `apps/api/src/modules/grading/`, `apps/api/src/modules/results/` | Staff review, server scoring, publication and access tests |
| Kishan | `tests/fixtures/` and demo review notes | Draft five synthetic questions, check labels and verify the expected 4/5 walkthrough |

Yash coordinates API contract changes with both client owners. Generate shared TypeScript request and response types from the API's OpenAPI document once both clients consume it. Keep server-only scoring fixtures, answer keys and database models out of the shared package. Ayush checks the key before Yash seeds the isolated demo database.

Follow the [design guide](designs/design.md) and [screen handoff](designs/Ambition_Developer_Handoff.md) for mobile. Match frames 1, 2 and 9–12. Keep the [team roadmap](MVP_ROADMAP.md) as the source for daily assignments.

## 4. Implement the first exam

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

## 5. First integration checklist

- [ ] Confirm the proposed stack, staff sign-in, OTP sandbox, test devices and unfinished-attempt policy. Follow the [security and privacy rules](../.agents/SECURITY.md).
- [ ] Create the workspace, three applications and isolated development database. Document actual setup commands and placeholder environment names in the README once verified.
- [ ] Agree on synthetic request and response examples for success, expired attempts, denied access and revision conflicts. Use them for component tests while the API is being built.
- [ ] Connect a physical phone and browser to the same reachable development API. A phone's localhost points to the phone itself. Check that both clients show the same batch and test.
- [ ] Run migrations and seed fresh synthetic cohorts. Exercise the 4/5 journey twice with different students. Verify duplicate submission, unauthorized reads, hidden marks and restart recovery.
- [ ] Before merging, run formatting, type checks, unit and API tests, and the relevant client build. Record device coverage and any checks that remain unavailable.

## 6. Extend after the demo

Add fees, attendance and learning materials as separate API modules following the [feature specification](FEATURES.md). Verify payment events on the server and commit receipts, balances and enrollment together. Store uploads privately and authorize each download. Validate attendance time and radius on the server. Move notifications and exports to workers as those features arrive.

The December demo demonstrates functionality. Establish capacity separately by measuring the [2,000-student exam workload](CAPACITY.md), including simultaneous saves and final submissions, before making a production capacity commitment.
