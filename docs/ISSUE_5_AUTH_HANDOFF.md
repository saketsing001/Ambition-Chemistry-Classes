# Issue #5 · OTP login and sessions

**Owner** Yash Gupta · **Branch** `feature/5-identity-sessions` · [GitHub issue #5](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/5)

## Team update

> The backend now supports four actions. Users can request a one-time password (OTP), verify it, check their session and log out. The local inbox lets us test without sending SMS messages. A new student gets an account with a pending profile. Alok’s registration flow will create the profile. Staff and guardians need an existing verified account and an active role grant. Local integration tests passed. We still need to test live SMS and connect the mobile and dashboard clients.

## 1. What changed

The existing health endpoint and the four new identity routes share the `/v1` prefix. The catalogue route in OpenAPI is still an example. The branch uses the existing database schema, migrations and dependencies. It does not change any frontend screens.

| File | Change |
| --- | --- |
| [app.ts](../backend/src/app.ts) | Registered `IdentityModule` in the existing NestJS app. |
| [prisma.service.ts](../backend/src/database/prisma.service.ts) | Added a shared Prisma client for PostgreSQL. |
| [identity.module.ts](../backend/src/modules/identity/identity.module.ts) | Added routes, input checks, guards, decorators and error handling. |
| [identity.service.ts](../backend/src/modules/identity/identity.service.ts) | Added OTP checks, rate limits, account lookup and session management. |
| [delivery.ts](../backend/src/modules/identity/delivery.ts) | Added the local inbox, SMS gateway and provider settings. |
| [local-auth.cjs](../backend/prisma/local-auth.cjs) | Added a script to enable local login and generate a private key. |
| [backend/.env.example](../backend/.env.example) | Documented settings and defaults without including secrets. |
| [backend/package.json](../backend/package.json) | Added `auth:local` and `test:identity` scripts. |
| [openapi.json](../backend/contracts/openapi.json) | Documented requests, responses, errors and credentials for the four new routes. |
| [identity.test.cjs](../backend/test/identity.test.cjs) | Added integration tests using a temporary PostgreSQL database. |
| [Root README](../README.md), [backend README](../backend/README.md), [API contracts](API_CONTRACTS.md) | Updated setup steps and marked which routes are available. |

## 2. Design patterns and where to find them

When a student requests a code, `IdentityController` checks the input. `IdentityService` creates a challenge and saves it. The selected `OtpProvider` delivers the code. This lets the same login flow work with a local inbox or an SMS gateway.

| Pattern | Code | What it does here |
| --- | --- | --- |
| Strategy | `OtpProvider`, `LocalInbox`, `SmsGateway` in [delivery.ts](../backend/src/modules/identity/delivery.ts) | Both providers implement `send()`. The service can use either one without changing the verification rules. |
| Factory | `IdentityModule.useFactory` calls `AuthConfig.provider()` | At startup, the factory checks the settings and creates the selected provider. |
| Adapter | `SmsGateway.send()` | Converts an internal delivery request into the HTTPS request the gateway expects. |
| Service Layer | `IdentityService` in [identity.service.ts](../backend/src/modules/identity/identity.service.ts) | Keeps login rules and database operations in one service. The controller handles HTTP details. |
| Dependency Injection | `IdentityService` constructor and `IdentityModule` providers | NestJS supplies the database client, settings and delivery provider. Tests can replace delivery without sending a real SMS. |

### Other design choices

- **Modular architecture.** `IdentityModule` groups login code and exports `AuthGuard`, `IdentityService` and `PrismaService` for other modules.
- **NestJS guards and decorators.** `@Roles()` lists allowed roles. `AuthGuard.canActivate()` enforces that list. `@CurrentUser()` gives the handler the verified user. These are NestJS decorators. They do not wrap objects as in the classic Decorator pattern.
- **Exception filter.** `AuthErrors.catch()` gives identity routes a common error format and hides unexpected internal errors.
- **Database transactions and locks.** PostgreSQL locks prevent two requests from using the same code. The service calls Prisma directly. There is no separate repository layer.

## 3. Run the API locally

Use PowerShell in the repository root. You need Node.js 24.13 or later in the 24.x series, pnpm 10.34.10 and Docker Desktop with Linux containers. Check that your working copy includes the identity code.

### First run

Start Docker Desktop, then run these commands.

```powershell
git status -sb
node -v
pnpm.cmd -v
pnpm.cmd install --frozen-lockfile
pnpm.cmd db:setup
pnpm.cmd --filter api auth:local
pnpm.cmd api
```

`db:setup` starts PostgreSQL, applies migrations and loads fictional demo data. `auth:local` adds missing login settings to `backend/.env`. If the API is already running, restart it once after changing the settings.

### Daily startup

```powershell
pnpm.cmd db:up
pnpm.cmd api
```

| Service | Address |
| --- | --- |
| API health | [http://127.0.0.1:4000/v1/health](http://127.0.0.1:4000/v1/health) |
| Local OTP inbox | [http://127.0.0.1:4001/](http://127.0.0.1:4001/) |
| Local PostgreSQL | `127.0.0.1:5433` database `ambition_dev` |

Open the inbox directly in a browser on the same laptop. Anyone on that machine can view it. Keep it off shared networks and tunnels. Use only fictional numbers from `+12025550100` to `+12025550199`.

## 4. Try student login in PowerShell

Leave the API running. Open a second PowerShell window and run both blocks in that same window. The first block creates a challenge, which identifies one login attempt.

```powershell
$base = 'http://127.0.0.1:4000/v1'
$login = @{ phone = '+12025550123'; role = 'STUDENT' } | ConvertTo-Json
$challenge = Invoke-RestMethod -Method Post -Uri "$base/auth/challenges" -ContentType 'application/json' -Body $login -ErrorAction Stop
$challenge | Select-Object challengeId, expiresAt
```

Refresh the inbox and match the last four digits of the number. Run the next block and type the code at the hidden prompt. Keep any leading zero. Do not paste the code into your command history.

```powershell
$secretCode = Read-Host 'Enter the code from the local inbox' -AsSecureString
try {
    $body = @{
        challengeId = $challenge.challengeId
        code = [System.Net.NetworkCredential]::new('', $secretCode).Password
    } | ConvertTo-Json
    $verified = Invoke-RestMethod -Method Post -Uri "$base/auth/verify" -ContentType 'application/json' -Body $body -ErrorAction Stop
    $headers = @{ Authorization = "Bearer $($verified.token)" }
    $session = Invoke-RestMethod -Uri "$base/me/session" -Headers $headers -ErrorAction Stop
    $session | Select-Object role, registrationStatus, expiresAt
    Invoke-RestMethod -Method Post -Uri "$base/auth/logout" -Headers $headers -ErrorAction Stop | Out-Null
    Write-Output 'Logout successful'
    try {
        Invoke-RestMethod -Uri "$base/me/session" -Headers $headers -ErrorAction Stop | Out-Null
        throw 'Unexpected active session after logout'
    } catch {
        if ([int]$_.Exception.Response.StatusCode -ne 401) { throw }
        Write-Output 'Old session rejected (401)'
    }
} finally {
    $secretCode.Dispose()
    Remove-Variable secretCode, body, verified, headers -ErrorAction SilentlyContinue
}
```

For a new student, expect `STUDENT`, `PENDING` and an expiry time. After logout, the same token should return `401`. The account stays in the database. Request a new challenge after the cooldown to repeat the test.

## 5. HTTP API

Use `http://127.0.0.1:4000/v1` as the base URL. Send request bodies as JSON. See [OpenAPI](../backend/contracts/openapi.json) for the full schema.

| Method and path | Input | Successful response |
| --- | --- | --- |
| `GET /health` | No credentials | `200` with `{"status":"ok"}`. This checks the API process only. |
| `POST /auth/challenges` | International `phone` with a leading plus sign and uppercase `role` | `200` with `challengeId` and `expiresAt`. The API never returns the code. |
| `POST /auth/verify` | UUID v4 `challengeId` and six-digit `code` as a string | `200` with `role` and `expiresAt`. Mobile users receive a token. Staff receive a cookie. |
| `GET /me/session` | Current credential | `200` with `accountId`, `role` and `expiresAt`. Students also get `registrationStatus`. |
| `POST /auth/logout` | Current credential | `204` with an empty body. Staff also receive a cookie deletion header. |

### Example student session

The ID and date below are examples.

```json
{
  "accountId": "00000000-0000-4000-8000-000000000001",
  "role": "STUDENT",
  "registrationStatus": "PENDING",
  "expiresAt": "2026-12-25T15:30:00.000Z"
}
```

| Role | Sign-in rule | Credential |
| --- | --- | --- |
| `STUDENT` | A verified new number creates an account and a student grant. An existing account needs an active student grant. | `Authorization: Bearer <token>` |
| `GUARDIAN` | Requires a verified account and an active guardian grant. Reading a child’s records also requires a verified link. | Mobile bearer token |
| `TEACHER`, `ADMIN` | Requires a verified account and an active grant for the requested role. Selecting a role cannot grant access. | `__Host-ambition` cookie with `HttpOnly`, `Secure`, `SameSite=Strict` and `Path=/` |

For staff, use same-site HTTPS. A same-origin proxy can connect the dashboard to the API. If the origins differ, configure and test allowed origins and credential handling. Browser integration is still unverified.

## 6. Function guide

### Startup and database

| Function or script | What it does |
| --- | --- |
| `start()` in [main.ts](../backend/src/main.ts) | Checks the port, calls `createApp()` and starts the server. |
| `createApp()` in [app.ts](../backend/src/app.ts) | Creates the NestJS app and sets the global `/v1` prefix. |
| `useFactory` in `IdentityModule` | Calls `AuthConfig.provider()` to select delivery. |
| `PrismaService.constructor()` | Sets up the PostgreSQL adapter using `DATABASE_URL`. |
| `PrismaService.onModuleDestroy()` | Disconnects Prisma when NestJS closes the module. |
| `local-auth.cjs` | Checks the local database, adds missing `NODE_ENV`, `OTP_PROVIDER` and `AUTH_SECRET` settings, and stops on conflicting settings. |

### HTTP requests and permissions

See [identity.module.ts](../backend/src/modules/identity/identity.module.ts).

| Function | What it does |
| --- | --- |
| `input()` | Accepts the expected string fields and rejects extra or missing fields. |
| `IdentityController.challenge()` | Checks the phone format and role, then passes them and the request IP to the service. |
| `IdentityController.verify()` | Rejects cross-site browser requests. Checks the challenge ID and code format, then returns the right credential for the role. |
| `IdentityController.session()` | Returns public session fields. Keeps `grantId` and `sessionId` internal. |
| `IdentityController.logout()` | Revokes the current session and clears the staff cookie when applicable. |
| `Roles()` | Sets allowed roles on a handler or controller. Always pair it with `AuthGuard`. |
| `AuthGuard.canActivate()` | Checks the credential, session, role and credential type. Attaches the verified user to `request.principal`. |
| `CurrentUser()` | Reads the verified user from the request after the guard runs. |
| `AuthErrors.catch()` | Returns known HTTP errors and maps unexpected failures to a generic `503`. |

### OTP and session rules

See [identity.service.ts](../backend/src/modules/identity/identity.service.ts).

| Function | What it does |
| --- | --- |
| `mac(value)` | Uses HMAC-SHA256 to create phone lookup values, code verifiers and token digests. Local and SMS modes use separate values. |
| `throttle(ip, operation)` | Limits requests by IP within one API process. Blocks sign-in when delivery is disabled. |
| `challenge(phone, role, ip)` | Generates a random six-digit code and ID. Locks the destination, checks limits, invalidates earlier codes and saves the verifier. Sends after the transaction commits. Invalidates the challenge if delivery fails. |
| `verify(id, code, ip)` | Locks the challenge row with `FOR UPDATE`. Checks expiry, previous use and failed attempts. Saves each wrong guess. On success, checks the account and grant before creating a session. |
| `authenticate(token)` | Looks up the token digest. Rejects expired or revoked sessions, revoked grants and disabled or unverified accounts. Returns `PENDING` or `REGISTERED` for students based on profile existence. |
| `logout(sessionId)` | Sets `revokedAt` on the current session. Other sessions stay active. |
| `fail()`, `unavailable()`, `limited()`, `denied()` | Build standard errors for failed requests, unavailable services, rate limits and invalid sessions. |

**Why the row lock matters.** If two requests verify the same code together, the second waits for the first transaction to finish. It then sees `consumedAt` and rejects the used code. The integration test received one `200` and one `401`.

### Delivery providers

See [delivery.ts](../backend/src/modules/identity/delivery.ts).

| Function | What it does |
| --- | --- |
| `AuthConfig.provider()` | Checks configuration limits and selects local, SMS or disabled mode. Invalid settings stop startup. |
| `OtpProvider.send()` and `discard()` | Define how to deliver and remove messages. Removing a local message cannot recall a delivered SMS. |
| `LocalInbox.onModuleInit()` | Starts a separate HTML server on the loopback address. Checks the host, method, path and browser request context. |
| `LocalInbox.send()` | Encrypts the code in memory. The page shows the last four digits, code and UTC expiry. A timer removes expired messages. |
| `LocalInbox.discard()` and `onModuleDestroy()` | Remove one message or clear the inbox and close the server. |
| `SmsGateway.send()` | Sends an HTTPS POST with bearer authentication and JSON fields `phone`, `code`, `id` and `expiresAt`. The timeout is five seconds. Redirects and unsuccessful responses fail delivery. |

## 7. Database reads and writes

| Model | How login uses it |
| --- | --- |
| `Challenge` | Stores the phone lookup, requested role in `purpose`, code verifier, attempts, expiry, use and invalidation times. The database never stores the raw OTP. |
| `Account` | Finds the account by `phoneLookup` and sets `verifiedAt` for a new student. This flow leaves `phoneProtected` empty. |
| `RoleGrant` | Checks the active grant. Only a new student gets an automatic grant. |
| `AuthSession` | Stores the grant, account, role, token digest, expiry and revocation time. The raw token stays out of the database. |
| `Student` | Checks whether the student has a profile. Issue #3 owns profile creation. |

Login does not create a `GuardianLink`, `TeachingAssignment` or `Enrollment`. Registration, batch selection and enrollment are separate steps. `DemoUser` records cannot sign in.

## 8. Settings and limits

Docker reads the root `.env`. The API reads `backend/.env`. Share only the [example file](../backend/.env.example).

| Setting | Default or requirement |
| --- | --- |
| `NODE_ENV` | Local delivery requires `development` or `test` and an allowed local database. |
| `OTP_PROVIDER` | Defaults to `disabled`. The local setup script sets `local`. Use `sms` for the HTTPS gateway. |
| `AUTH_SECRET` | Private 32-byte key written as 64 hex characters. Changing it affects existing phone lookups and sessions. |
| `OTP_INBOX_PORT` | `4001` locally. Tests use `14001`. |
| `OTP_EXPIRY_SECONDS` | 300 seconds. Allowed range 1–600. |
| `OTP_RESEND_SECONDS` | 60 seconds. Allowed range 1–600. |
| `OTP_MAX_ATTEMPTS` | 5 wrong guesses per challenge. Allowed range 1–5. |
| `SESSION_MINUTES` | 30 minutes. Allowed range 1–60. Sign in again after expiry. |
| `SMS_GATEWAY_URL`, `SMS_API_KEY` | Required in SMS mode. Confirm that the gateway supports the JSON fields and bearer authentication. |

Each phone number can request six codes in a rolling hour. Each API process allows 20 sends and 60 verification requests per IP per minute. IP counters reset on restart. Review shared limits before running multiple API instances. Switching to SMS mode does not transfer local accounts.

## 9. Errors and troubleshooting

```json
{
  "error": {
    "code": "INVALID_SESSION",
    "message": "Please sign in again."
  }
}
```

| Status | Code | What to check |
| --- | --- | --- |
| 400 | `INVALID_INPUT`, `TEST_NUMBER_REQUIRED` | Check field names, the fictional number range, uppercase role, UUID and six-digit string. |
| 401 | `VERIFICATION_FAILED` | Use the latest unexpired code. Check that an existing account has the requested role. |
| 401 | `INVALID_SESSION` | Check the credential type. Sign in again if the session expired or was revoked. |
| 403 | `FORBIDDEN` | Check the role and whether the browser sent a cross-site request. |
| 429 | `RATE_LIMITED` | Wait for the cooldown or rate window to end. |
| 503 | `AUTH_UNAVAILABLE` | Check Docker, migrations, provider settings and gateway availability. |

If the inbox is empty, check the challenge response first. Open the inbox directly and refresh it. Restarting the server clears messages in memory. Wait for the cooldown before requesting a new code. Keep private settings, codes and credentials out of screenshots, logs and issue comments.

## 10. Team integration

Import `IdentityModule` in the feature module. This example shows how a future student controller can use the guard. Issue #5 does not register this route.

```typescript
// backend/src/modules/students/students.controller.ts
import { Controller, Get, UseGuards } from '@nestjs/common'
import { Role } from '../../generated/prisma/client'
import { AuthGuard, CurrentUser, Roles } from '../identity/identity.module'
import type { Principal } from '../identity/identity.service'

@Controller()
export class StudentsController {
  @Get('me/student')
  @UseGuards(AuthGuard)
  @Roles(Role.STUDENT)
  profile(@CurrentUser() user: Principal) {
    // In #3, use user.accountId to fetch the signed-in student’s profile.
    return { registrationStatus: user.registrationStatus }
  }
}
```

| Owner | Next step |
| --- | --- |
| Alok #3, #7 | Use the verified `accountId`. The student profile has a separate `Student.id`. Send pending users to registration. |
| Ayush #4, #8 | Use the staff cookie and guard. Check the teacher’s assigned batches before returning records. |
| Kishan #6, #10 | Use the verified user to check file ownership and notice recipients. Check file purpose and access separately. |
| Yash #9 | Check verified guardian links, revoked access, current enrollment and teaching assignments. Guardians cannot change academic records or attendance. |

## 11. Tests and results

Run these commands from the repository root with local PostgreSQL running. The identity suite creates a temporary database with a random name, applies migrations and removes that database when finished. The local database role needs permission to create databases.

```powershell
pnpm.cmd check
pnpm.cmd --filter api test:identity
git diff --check
```

`pnpm check` passed. It validated the Prisma schema, generated the client, checked types in all three projects, built the API and ran the health test. The identity suite reported **9 passed and 0 failed**. The runner counts the parent test and the eight cases below.

| Test | Verified result |
| --- | --- |
| Health and invalid requests | Health returned 200. Missing credentials returned 401. Extra fields and cross-origin inbox requests were rejected. |
| Concurrent verification | A rapid resend returned 429. Only one verification succeeded. The student had a pending profile and no enrollment. The admin guard denied access. Logout invalidated the token. |
| Wrong and expired codes | Wrong guesses counted toward the limit. Locked and expired challenges rejected correct codes. |
| Unauthorized roles | Unknown users could not create teacher, guardian or admin accounts. |
| Existing grants | Test accounts exercised the staff cookie, guardian token, grant revocation, session expiry and admin logout. |
| Resend | The old challenge failed and the latest one succeeded. |
| Delivery failure | A simulated outage returned 503 and invalidated the challenge. |
| HTTPS adapter | Mocked requests checked authorization, redirect handling, success and failure responses. |

The test helpers `phone()`, `post()`, `send()`, `verify()`, `session()`, `bearer()` and `challenge()` prepare fictional inputs, make HTTP requests and read the test inbox. They run only in the test suite.

**Still to verify or implement.** Live SMS delivery, staff account provisioning, mobile login, browser cookie integration, guardian access and batch permissions remain open. The next backend task is [issue #9](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/9). See the [developer handoff](DEVELOPER_HANDOFF.md) and [module ownership](MODULE_OWNERSHIP.md) for dependencies.
