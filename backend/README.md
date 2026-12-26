# Backend

Run `pnpm db:setup` from the workspace root. See [database setup and sample records](../docs/DATABASE.md). The demo tables are for development only.

## Local sign-in

Use the [Issue #5 authentication guide](../docs/ISSUE_5_AUTH_HANDOFF.md) for a copy-and-paste PowerShell example, a function-by-function guide, design patterns and troubleshooting.

1. Run `pnpm --filter api auth:local` once after database setup. This adds local delivery settings and a random secret to the private backend environment. Keep this key stable because phone lookups depend on it.
2. Run `pnpm api`. Open the [development inbox](http://127.0.0.1:4001/) directly in a browser on the same machine. Refresh after requesting a code. Any local user can view this inbox. Use a private workstation and fictional identities only.
3. Send JSON to `POST /v1/auth/challenges` with `{"phone":"+12025550123","role":"STUDENT"}`. Local mode accepts the fictional range ending in 0100 through 0199 under +1 202 555. Codes expire after five minutes. Resends invalidate prior codes. Defaults allow five guesses, one send per minute and six sends per number per hour.
4. Send the returned `challengeId` and six-digit string `code` to `POST /v1/auth/verify`. Keep codes and tokens out of history and logs. Mobile sessions use the returned token as a Bearer credential. Staff use a Secure, HttpOnly, SameSite=Strict cookie with a same-site HTTPS client.
5. Use that credential with `GET /v1/me/session` and `POST /v1/auth/logout`. Sessions expire after 30 minutes by default. Only a new student can self-register. A pending account has no enrollment. Guardians and staff require pre-existing verified accounts and grants. Demo fixtures cannot sign in.

Import `IdentityModule` and use `@UseGuards(AuthGuard)` with `@Roles(...)` and `@CurrentUser()`. The guard checks the session and grant. Each feature still needs resource checks for ownership, links and batch access.

Run `pnpm --filter api test:identity` with local PostgreSQL running. It creates and removes a dedicated random test database and uses loopback port 14001. The SMS test mocks delivery.

## Private file storage

Use the [Issue #6 files handoff](../docs/ISSUE_6_FILES_HANDOFF.md) for route contracts, access rules and pending D6 decisions. File storage defaults to `disabled` (returns `503`). For local development/testing, set `FILE_STORAGE_PROVIDER=local` and an absolute `LOCAL_STORAGE_DIR` outside web/build directories. Run `pnpm --filter api test:files:unit` without a database, or `pnpm --filter api test:files` against local PostgreSQL.

## SMS integration

Sign-in is disabled without an explicit provider. For a compatible gateway configure `OTP_PROVIDER=sms`, `SMS_GATEWAY_URL`, `SMS_API_KEY` and a private 32-byte hex `AUTH_SECRET`. The HTTPS adapter sends bearer-authenticated JSON with `phone`, `code`, `id` and `expiresAt`. It expects a successful HTTP status on acceptance. Confirm the chosen gateway contract and test real delivery before rollout. Local and SMS identities have separate lookup namespaces.

[OpenAPI examples](contracts/openapi.json) define the shared development responses. Run the [root checks](../README.md) before changing them. This catalogue is synthetic. Only public sample data belongs here.

Keep modules under `src/modules/`. Yash owns identity, membership and attendance. Ayush owns batches, directory and progress. Kishan owns materials, assignments and notifications. Keep database models and secrets inside the backend. Add business routes only with server-side checks and denial tests.

## Attendance, guardian and batch access

See the [Issue #13 attendance guide](../docs/ISSUE_13_ATTENDANCE_HANDOFF.md) for check-in, policy configuration, closure and integration tests.

See the [Issue #9 handoff](../docs/ISSUE_9_ACCESS_HANDOFF.md) for the guardian endpoint, shared access services and enrollment rules. Run `pnpm --filter api test:access` with local PostgreSQL running.
