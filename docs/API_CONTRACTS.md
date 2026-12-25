# Proposed API contracts

Health, the four #5 identity operations and the two #6 private file operations are implemented. See [OpenAPI](../backend/contracts/openapi.json), [local authentication](../backend/README.md) and the [Issue #6 handoff](ISSUE_6_FILES_HANDOFF.md). Production storage vendor, limits and retention remain pending D6 approval. The catalogue remains an example. Other operations below are proposals.

## Common conventions

- Prefix paths with `/v1`. Use JSON except for the approved private file transfer mechanism. Return opaque string IDs, ISO 8601 UTC instants and calendar dates as YYYY-MM-DD. Format times in the batch time zone.
- Resolve the principal, active role, links and enrollment on the server. Treat path IDs as targets only. Scope before filtering, counting or paginating. Return minimal fields per role. Staff provisioning and guardian-link verification remain separate workflows.

- Resolve the principal, active role, links and enrollment on the server. Treat path IDs as targets only. Scope before filtering, counting or paginating. Return minimal fields per role. Auth transport and guardian verification require approval.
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
| #3 Alok | POST /students and GET /me/student | Name, classLevel, fatherName, proposed guardian mobile → own profile and registration status | Verified identity only. Duplicate profile cannot change ownership. Guardian contact creates no link. |
| #4 Ayush | GET /batches and /batches/{id} | Class filter → public summaries or detail with schedule and plan versions | Return only available offers. No student or staff data. |
| #4 Ayush | POST /staff/batches and PATCH /staff/batches/{id} | Name, classLevel, timing, startsOn, timeZone and plan terms → saved batch | Admin only. Validate positive amounts and schedule sum. Retire old plans without rewriting prior terms. |
| #7 Alok | POST /me/selections and GET /me/selections | Batch ID and optional offered plan ID → pending selection or current list | Student only. Reject mismatched or retired plans. A selection never grants access. |
| #9 Yash | GET /me/linked-students | Current verified guardian → limited linked summaries or empty list | No arbitrary link creation. Recheck access on every child read. |
| #8 Ayush | GET /staff/students and /staff/students/{id} | Search, status and batch filters → scoped directory or profile | Admin or permitted assigned staff. Restrict sensitive fields and reject unrelated batch reads. |
| #8 Ayush | GET /staff/batches/{id}/roster | Batch, cursor → active members and total | Enrolled only. Do not count pending selections. |
| #6 Kishan | POST /assets and GET /assets/{id}/content | Approved purpose and file → validated reference or authorized private download | Verify owner, purpose, type, size and record scope. Never expose raw storage keys. |
| #13 Yash | POST /sessions/{id}/attendance | Fresh capture reference and location evidence → accepted check-in and recordedAt | Enrolled student only. Reject poor accuracy, expired window and conflicting evidence. Closure is internal. |
| #12 Ayush | GET /staff/batches/{id}/attendance | Local date → per-session roster and status totals | Assigned staff only. Unmarked stays distinct from absent. |
| #12 Ayush | GET /students/{id}/attendance | Batch and period → authorized history | Own, linked or scoped staff reads. No raw photo or coordinates. |
| #12 Ayush | POST /staff/announcements | Title, body, studentIds, batchIds → announcement ID and accepted audience count | Admin only. Reject invalid targets atomically. Delegate union and delivery to #10. |
| #10 Kishan | GET /me/notices and PUT /me/notices/{id}/read | Cursor → scoped notices. Mark read → stable readAt | Session recipient only. Recheck source permissions. |
| #14 Kishan | POST /staff/batches/{id}/materials and /staff/batches/{id}/assignments | Title and file or assignment instructions, deadline → published item | Authorized staff only. Validate asset ownership. Emit assignment event once. |
| #14 Kishan | GET /batches/{id}/materials and /batches/{id}/assignments | Batch and cursor → visible published resources and own work status | Check active membership or teaching scope. No classmates’ work. |
| #14 Kishan | GET /assignments/{id} and POST /assignments/{id}/submissions | Authorized details or validated file ID → submission and server time | Only a student can submit their own work. Enforce deadline and D7 retry policy. |
| #14 Kishan | GET /staff/assignments/{id}/submissions and PUT /staff/assignments/{id}/submissions/{studentId}/completion | Scoped submissions or completion decision → reviewer and completion time | Assigned reviewer only. Reject a missing submission or cross-batch change. |
| #16 Ayush | GET /students/{id}/progress | Batch, from, until → eligible counts and percentages | Own, linked or scoped staff only. Use the same source counts for each authorized viewer. |

## Shared examples

For a verified student who selects a batch, return only pending state. The directory finds the profile immediately. The enrolled roster total stays unchanged.

```json
{"id":"selection-a","batchId":"batch-a","state":"pending","planId":null}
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
