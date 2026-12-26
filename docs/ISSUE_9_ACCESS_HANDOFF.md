# Issue #9 · Guardian links and batch access

**Owner** Yash Gupta · **Consumer review** Alok · [GitHub issue](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/9)

The [identity module](ISSUE_5_AUTH_HANDOFF.md) verifies who signed in. The [access module](../backend/src/modules/access/access.module.ts) checks what that user can read or do. The database schema is unchanged. This issue adds one read endpoint and shares authorization rules across existing features.

## Guardian API

Send `GET /v1/me/linked-students` with a guardian mobile bearer session. The API gets the guardian account ID from the session. It does not accept a phone number or a child ID as proof of a link.

```json
{
  "items": [
    {
      "studentId": "00000000-0000-4000-8000-000000000009",
      "name": "Fixture A",
      "classLevel": "11th",
      "relation": "OTHER"
    }
  ]
}
```

| Result | Meaning |
| --- | --- |
| 200 with `items` | One summary per current verified link, ordered by student ID. A missing display name is `null`. |
| 200 with `{"items":[]}` | No verified links are active. Show the unlinked state. |
| 401 | The session is missing, expired or revoked. Sign in again. |
| 403 | The authenticated role cannot use the guardian endpoint. |

Only the four fields shown above are returned. `studentId` identifies the student profile, not the login account. Use the [OpenAPI contract](../backend/contracts/openapi.json) for the allowed class and relationship values.

The client should refresh the list when switching accounts and clear the previous selection on logout. The response uses `Cache-Control: private, no-store`. A saved ID does not grant access. If a link is revoked, the next attendance request for that child returns 404 even with the same valid session. Other verified links remain available.

Registration contact details do not create links. There is no guardian link creation, approval or enrollment activation endpoint in this change. Who can verify a link or a new number remains a separate [D2 decision](DATABASE_SCHEMA.md#decisions-for-the-team).

## Shared code

Import `AccessModule` into the consuming NestJS module. Use `AuthGuard` from `IdentityModule` on protected routes. Always pass the server-issued `Principal` from `@CurrentUser()`. Never build it from request data.

| File | Functions and use |
| --- | --- |
| [access.module.ts](../backend/src/modules/access/access.module.ts) | Registers the guardian controller and exports the four services. The controller requires the guardian role. |
| [guardian-access.service.ts](../backend/src/modules/access/guardian-access.service.ts) | `getLinkedStudents` lists summaries. `assertGuardianAccess` checks the current guardian and target student together. Use it again for each allowed child read. |
| [enrollment-access.service.ts](../backend/src/modules/access/enrollment-access.service.ts) | `assertStudentOwnership` matches the student profile to the account. `hasActiveEnrollment` tests for any membership. `getActiveBatchIds` lists eligible batches. `assertEnrollment` returns IDs for one specific batch or rejects the request. |
| [staff-access.service.ts](../backend/src/modules/access/staff-access.service.ts) | `teacherBatchIds` reads active assignments. `getStaffBatchScope` distinguishes admins from teachers. `assertCanAccessBatch` checks a specific staff target. |
| [access.service.ts](../backend/src/modules/access/access.service.ts) | `resolveStudentAttendanceScope` combines ownership, guardian link, staff scope and attendance history rules. `assertCanAccessBatch` delegates staff checks. |
| [access.filters.ts](../backend/src/modules/access/access.filters.ts) | `activeEnrollmentWhere`, `activeTeachingWhere` and `verifiedLinkWhere` are reusable Prisma filters. Apply them before counting, paging or returning rows. |

**Design patterns.** NestJS dependency injection supplies Prisma and the access services. Each service owns a group of rules. The attendance service uses `AccessService` as a facade so it does not need to implement all four role checks. The shared filters can also run inside an existing Prisma transaction.

## Integration rules

- **Alok · registration and selection.** A pending or withdrawn choice has no `startsAt`. It never authorizes protected content. Use the student profile ID for enrollment and the verified account ID for ownership.
- **Ayush · directory and scheduling.** Teachers need an assignment that has started and has no revocation. The directory restricts teacher results to currently enrolled students. Schedule reads keep their own date-range rules for future and historical classes.
- **Kishan · files and notifications.** An upload that requires any active enrollment can use `hasActiveEnrollment`. Access to a specific batch requires that batch's membership. Keep file ownership, purpose, publication and recipient checks in the feature service. A guardian cannot upload attendance evidence or submit homework.
- **Yash · attendance.** A student can read their own history. A guardian needs a current verified link. Students, linked guardians and admins can read past activated periods. Teachers need both an active assignment and current student membership. Check-in and absence events belong to #13.

An enrollment is active when `startsAt <= now` and `endsAt` is either null or strictly later than `now`. This includes the start instant and excludes the end instant. Use a server timestamp. For a write, recheck eligibility in the transaction that saves the change.

## Repeat the checks

Use a local PostgreSQL instance set up with [the database instructions](DATABASE.md). From the repository root, run the following commands.

```powershell
pnpm.cmd db:up
pnpm.cmd check
pnpm.cmd --filter api test:access
```

The [integration suite](../backend/test/access.test.cjs) creates a random test database, applies migrations and signs in through the real HTTP challenge and verification routes with fictional identities. It uses the local inbox on port 14009. The test database is removed at the end. No real SMS or login bypass is needed.

The tests cover empty lists, siblings, swapped IDs, future and revoked links, revoked grants, rejected guardian uploads, enrollment boundaries and teacher assignment changes. They also verify attendance reads using the same session before and after revocation.

The suite creates fictional student profiles and enrollment records directly because the registration and selection routes are separate work. Repeat the full HTTP journey with #3, #7 and #11 after integration. The mobile views belong to #21.
