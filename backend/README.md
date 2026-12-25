# Backend

Run `pnpm db:setup` from the workspace root. See [database setup and sample records](../docs/DATABASE.md). The demo tables are for development only.

## Local sign-in

Use the [Issue #5 authentication guide](../docs/ISSUE_5_AUTH_HANDOFF.md) for a copy-and-paste PowerShell example, a function-by-function guide, design patterns and troubleshooting.

1. Run `pnpm --filter api auth:local` after database setup. Rerun it for an existing local installation to add the separate student contact key. It preserves existing settings. Keep both keys private and stable.
2. Run `pnpm api`. Open the [development inbox](http://127.0.0.1:4001/) directly in a browser on the same machine. Refresh after requesting a code. Any local user can view this inbox. Use a private workstation and fictional identities only.
3. Send JSON to `POST /v1/auth/challenges` with `{"phone":"+12025550123","role":"STUDENT"}`. Local mode accepts the fictional range ending in 0100 through 0199 under +1 202 555. Codes expire after five minutes. Resends invalidate prior codes. Defaults allow five guesses, one send per minute and six sends per number per hour.
4. Send the returned `challengeId` and six-digit string `code` to `POST /v1/auth/verify`. Keep codes and tokens out of history and logs. Mobile sessions use the returned token as a Bearer credential. Staff use a Secure, HttpOnly, SameSite=Strict cookie with a same-site HTTPS client.
5. Use that credential with `GET /v1/me/session` and `POST /v1/auth/logout`. Sessions expire after 30 minutes by default. Only a new student can self-register. A pending account has no enrollment. Guardians and staff require pre-existing verified accounts and grants. Demo fixtures cannot sign in.

Import `IdentityModule` and use `@UseGuards(AuthGuard)` with `@Roles(...)` and `@CurrentUser()`. The guard checks the session and grant. Each feature still needs resource checks for ownership, links and batch access.

Run `pnpm --filter api test:identity` with local PostgreSQL running. It creates and removes a dedicated random test database and uses loopback port 14001. The SMS test mocks delivery.

## Student registration

Use a verified student session from the steps above. Send `POST /v1/students` with a bearer token, JSON content type and an opaque `Idempotency-Key` such as a fresh UUID. Keep the same key when retrying the same form. Use fictional contacts for local testing.

```json
{
  "name": "Example Student",
  "fatherName": "Example Parent",
  "classLevel": "11th",
  "guardianMobile": "+12025550123"
}
```

Creation returns 201. An equivalent retry within 24 hours under the same verified account and grant returns 200 and the same profile ID. A changed payload, expired replay or new key for an existing profile returns 409. Check `GET /v1/me/session` for `registrationStatus` after an interrupted request. A registered student has no automatic batch membership or guardian link.

The proposed guardian contact is encrypted with AES-256-GCM using a distinct, server-only `STUDENT_CONTACT_KEY` (32 random bytes encoded as 64 hexadecimal characters). Missing, malformed or reused authentication key material prevents registration. Preserve the key for existing records. Agree on deletion and key rotation before collecting real contacts.

Run `pnpm check` for input tests and `pnpm --filter api test:identity` for registration over HTTP, including concurrent retries, role checks and rollback. These use synthetic data and local OTP delivery.

## Read the current student profile

Send `GET /v1/me/student` with the student's bearer token and no query parameters. A successful response contains only `id`, `name`, `fatherName`, `classLevel` and `registrationStatus`. Never cache the profile across accounts. Guardian contact data stays private.

The server returns 400 for query parameters, 401 for missing or revoked sessions, 403 for other roles and 404 with `PROFILE_NOT_FOUND` when the verified student has not registered. Run `pnpm --filter api test:identity` to verify profile access and isolation between students.

## Pending batch selections

After registration, send `POST /v1/me/selections` with the student bearer token, JSON and a fresh `Idempotency-Key`. Use real UUIDs from the local Priority 1 catalogue. The example below is illustrative. DemoBatch IDs cannot be used for enrollment records.

```json
{"batchId":"22222222-2222-4222-8222-222222222222","planId":null}
```

- A new choice returns 201. Identical pending choices return 200. Retries with the same key require equivalent input, the same active grant and an unchanged current choice within 24 hours. Changed input or an invalidated key returns 409.
- The batch must be unarchived, match the student's level and have at least one active plan on save and resume. A supplied plan must be current and belong to the batch. Omit the plan or send null to choose it later. Use a new key to add the first plan or replace a retired one. A conflicting current plan returns 409.
- Use `GET /v1/me/selections` without parameters after signing in again. It returns the student's eligible pending choices newest first, or an empty array. Both routes require completed registration. Current and scheduled memberships supersede a pending choice.
- Pending rows have no start time and do not change roster counts. Neither route grants access, activates membership or processes payment.

Run `pnpm --filter api test:identity` against local PostgreSQL. The test creates synthetic catalogue records in disposable storage and checks session recovery, duplicate requests, rollback, roster counts and denied attendance. Recheck catalogue availability and membership rules with #4 and #9 when those services land.

## SMS integration

Sign-in is disabled without an explicit provider. For a compatible gateway configure `OTP_PROVIDER=sms`, `SMS_GATEWAY_URL`, `SMS_API_KEY` and a private 32-byte hex `AUTH_SECRET`. The HTTPS adapter sends bearer-authenticated JSON with `phone`, `code`, `id` and `expiresAt`. It expects a successful HTTP status on acceptance. Confirm the chosen gateway contract and test real delivery before rollout. Local and SMS identities have separate lookup namespaces.

[OpenAPI examples](contracts/openapi.json) define the shared development responses. Run the [root checks](../README.md) before changing them. This catalogue is synthetic. Only public sample data belongs here.

Keep modules under `src/modules/`. Yash owns identity, membership and attendance. Ayush owns batches, directory and progress. Kishan owns materials, assignments and notifications. Keep database models and secrets inside the backend. Add business routes only with server-side checks and denial tests.
