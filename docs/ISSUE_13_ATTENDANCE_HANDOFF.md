# Issue #13 - Attendance check-in and closure

**Owner** Yash Gupta - [GitHub issue](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/13) - [OpenAPI](../backend/contracts/openapi.json)

The backend records a student check-in and closes a class session through an internal command. Check-in requires a configured location and time window. No institute coordinates or live check-in schedule are included in this branch.

## Mobile flow

1. Sign in as a student through [identity](ISSUE_5_AUTH_HANDOFF.md). Choose a session from `GET /v1/me/sessions`.
2. Capture a fresh image with the camera. Upload the raw image to `POST /v1/assets?purpose=ATTENDANCE` using the [private files API](ISSUE_6_FILES_HANDOFF.md). Keep the returned `id` and `captureId`.
3. Get a fresh location fix with accuracy in meters. If the camera or location is unavailable, stop and show a retry option. Do not send a saved photo, a cached location or a client-side pass flag.
4. Send `POST /v1/sessions/{id}/attendance` with the student bearer credential, JSON body and an optional random `Idempotency-Key`. The path ID is the class session ID. The table below describes the complete body.
5. Show success only after the server confirms the check-in. On a lost response, repeat the request with the same key and evidence IDs. Avoid putting request bodies, location, private photos or credentials in logs.

| Field | Value |
| --- | --- |
| `assetId` | UUID from the upload response's `id` |
| `captureId` | Server-issued capture UUID from the same upload |
| `latitude` | Number between -90 and 90 |
| `longitude` | Number between -180 and 180 |
| `accuracyMeters` | A positive number no greater than 30 |

### Receipt

```json
{
  "result": "PRESENT",
  "recordedAt": "2026-12-26T04:30:00.000Z"
}
```

| Status | Meaning |
| --- | --- |
| 201 | The server recorded a new mark. |
| 200 | The same evidence was already accepted. The server returns the original timestamp. |
| 400 | Invalid input, poor accuracy, wrong file purpose or invalid capture. |
| 401 | The session is missing, expired or revoked. |
| 403 | The user is outside the radius, lacks membership or has the wrong role. |
| 404 | The class or private asset is unavailable to this user. |
| 409 | The window is closed or not open yet, the session was cancelled, or the evidence conflicts with a prior request. |
| 503 | The policy is missing or check-in is temporarily unavailable. |

A failed check-in leaves the student unmarked. Only closure records an absence. A retry cannot replace an existing photo. The retry fingerprint contains the session and evidence IDs. GPS data is checked for a new mark and is never stored in the receipt, database or outbox.

## Server configuration

The approved limits are a 100 m radius, a maximum reported accuracy of 30 m and a maximum capture age of 120 seconds. Distance is calculated on the server. Capture age starts at the server-issued upload timestamp. The upload must also fall inside the session window. A recent upload cannot by itself prove a live camera capture or a genuine device location. Physical-device verification remains open for #17.

Set these keys in protected backend configuration before scheduling real sessions. Restart the API after changing the configuration.

| Key | Purpose |
| --- | --- |
| `ATTENDANCE_LOCATION_POLICY_VERSION` | The scheduler copies this version onto each new session. A missing version results in `unconfigured`. |
| `ATTENDANCE_POLICIES_JSON` | JSON object keyed by version. Each entry requires numeric `latitude`, `longitude`, `openOffsetMinutes` and `closeOffsetMinutes`. Never commit actual coordinates. |

Use whole-minute offsets relative to `startsAt`. The opening instant is inclusive. The earlier of the closing offset and `closesAt` is exclusive. For example, the synthetic tests use offsets 0 and 15. These are test values only. Until a custom rule is configured, the server rejects check-in and closure for unconfigured sessions. Choose a new version when the policy changes and keep earlier versions available for existing sessions. Sessions already marked `unconfigured` need explicit remediation before use.

## Code and design

| Component | Responsibility |
| --- | --- |
| [AttendanceModule](../backend/src/modules/attendance/attendance.module.ts) | NestJS dependency injection, student-only guard, safe errors and receipt formatting. |
| [AttendancePolicy](../backend/src/modules/attendance/attendance.policy.ts) | Validates request fields, resolves the session's version and checks the configured window, distance and accuracy. |
| [AttendanceService.checkIn](../backend/src/modules/attendance/attendance.service.ts) | Locks the session, rechecks identity and enrollment, verifies the private capture and saves the mark and retry key together. |
| [lockSession](../backend/src/modules/attendance/session-lock.ts) | Uses the same PostgreSQL row lock as scheduling and cancellation. Check-in and closure cannot finalize the same session concurrently. |
| [AttendanceClosureService.close](../backend/src/modules/attendance/attendance-closure.service.ts) | Finds eligible students without marks, creates absences and events, and closes the session in one transaction. |
| [AbsenceEvents.record](../backend/src/modules/notifications/absence-events.ts) | Transactional outbox writer. One stable event key per session and enrollment prevents duplicate source events. |
| [AttendanceCountsService.forStudent](../backend/src/modules/attendance/attendance-counts.service.ts) | Uses [shared access checks](ISSUE_9_ACCESS_HANDOFF.md) and counts marks for closed, non-cancelled sessions. |

## Closure and team integration

Only a trusted internal caller should run the [closure command](../backend/src/modules/attendance/close-session.ts). It writes final attendance and outbox records. Use an approved database and enter the intended session ID when prompted.

```powershell
$sessionId = Read-Host 'Class session UUID'
pnpm.cmd --filter api attendance:close $sessionId
```

There is no public closure endpoint or background schedule. The command refuses early, cancelled and unconfigured sessions. It returns `eligible`, `present` and `absent` totals. Repeating it on a closed class reads the totals without writing more marks or events.

- **Ayush, #12 and #16.** Eligibility is determined at the class start. A new check-in also requires current membership. For progress, use `forStudent(actor, studentId, { batchId, from, until, asOf })`. The function counts classes starting in the half-open period and closed by the snapshot time. It returns `eligible` and `present`. Treat zero eligible classes as an unavailable percentage.
- **Kishan, #10.** The event kind is `ATTENDANCE_ABSENT`. The key is `attendance_absent:<sessionId>:<enrollmentId>` and the source is `attendance:<sessionId>:<enrollmentId>`. Integrate the shared notification writer when available. Recipient selection, recipient snapshots, delivery and inbox access checks remain open. The event alone does not notify anyone.

## Verification

With [local PostgreSQL](DATABASE.md) running, execute the following from the repository root.

```powershell
pnpm.cmd check
pnpm.cmd --filter api test:attendance
pnpm.cmd --filter api test:access
```

The [attendance suite](../backend/test/attendance.test.cjs) uses a disposable database, a temporary storage folder, the real local OTP flow on port 14013, synthetic image bytes and fictional locations. The [shared test helper](../backend/test/local-api.cjs) also supports the Issue #9 suite.

Tests cover unauthorized requests, pending enrollment, GPS boundaries, stale and mismatched captures, wrong ownership and purpose, cancellation, concurrency, lost-response retries, rollback after outbox failure, closure replay, history and revoked guardian links. The two closed classes produce one present mark, one absence and one outbox event. The tests do not use a physical camera, a real GPS fix or a live notification provider.
