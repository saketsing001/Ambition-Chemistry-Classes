# Ambition Chemistry Classes — Staff Dashboard Guide (Admin & Teacher)

**Branch:** `feature/20-modern-sidebar-dashboard`  
**Frontend:** `frontend/dashboard/` (Next.js 16 App Router, React 19, TypeScript, TanStack Query v5)  
**Backend:** `backend/` (NestJS 11, Prisma 7, PostgreSQL 17)  
**Design system:** Design 1 — Modern Sidebar Dashboard (Ambition tokens, `Manrope` typography)

---

## 1. Architecture Overview

```mermaid
flowchart LR
  Browser["Staff Browser (Admin / Teacher)"] -->|"HttpOnly __Host-ambition cookie"| BFF["Next.js BFF Proxy (/api/v1/[...path])"]
  BFF -->|"Same-origin CSRF check + Allowlist"| API["NestJS Backend API (127.0.0.1:4000/v1)"]
  API -->|"AuthGuard + RBAC + StaffAccessService"| DB[("PostgreSQL 17")]
  API -->|"Private Asset Stream"| Storage["Private Local Storage"]
```

- **Same-origin BFF proxy (`frontend/dashboard/app/api/v1/[...path]/route.ts`):**
  - Forwards only explicitly allowlisted `/v1` routes/methods to `API_INTERNAL_URL || NEXT_PUBLIC_API_URL || http://127.0.0.1:4000/v1`.
  - Rejects path traversal (`..`, `/`, `\`, control chars) and cross-site/mismatched `Origin` mutating requests (`403`).
  - Strips `Authorization` headers (cookie-only staff auth) and forwards `Set-Cookie` verbatim (`__Host-ambition`, `HttpOnly; Secure; SameSite=Strict; Path=/`).
  - Sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
  - Streams raw binary bytes for private coursework uploads (`POST /v1/assets`) and authenticated downloads (`GET /v1/assets/:id/content`).
- **TanStack Query v5 & session lifecycle (`frontend/dashboard/lib/`):**
  - `query-client.ts`: Safe defaults — never retries `400/401/403/404/409/413/422/429`, max 1 retry on 5xx/network, mutations never auto-retry.
  - `query-keys.ts`: Session-scoped keys (`['staff', accountId, role, ...]`). Search terms are hashed synchronously via `opaqueSearchToken()` (dual-lane FNV-1a `s:<16-hex>`) so raw emails, names, or phone numbers are never stored in cache keys.
  - `session.tsx`: Cancels in-flight queries and clears all private client caches on logout, `401`, account change, or role change. On server logout failure (network/5xx), private local data is still cleared, and an accessible `role="alert"` recovery panel with **Retry sign-out** is shown instead of falsely claiming success. `401` (already expired/revoked) redirects cleanly to `/login`.
  - `api.ts`: Typed fetch wrapper distinguishing `401` (clears session) from scoped `403`/`404`/`409` errors, plus `createIdempotencyKey()`, `apiUploadAsset()`, and `apiDownloadAsset()`.
  - `format.ts`: BigInt integer-paise ↔ INR helpers (zero floating-point fee math), explicit IANA `timeZone` date/time formatters, `formatPercent` (`null` → `—` vs real `0%`), and `safeNextPath` open-redirect guard.
- **No duplicate business logic:** NestJS enforces all RBAC, active `TeachingAssignment` (`revokedAt IS NULL AND grantedAt <= now`), enrollment lifecycle, paise math, overlap protections, attendance windows, and privacy rules on the server.
- **Design & shell (`components/ui/`, `components/shell/`, `app/globals.css`):**
  - `228px` fixed white sidebar (collapses to an accessible drawer below `1024px`), `72px` top bar with display-only verified role badge, `Manrope` typography, Ambition tokens (`#3457D5` primary, `#F4F6FB` workspace canvas, `#19243D` ink, `#DDEFE4`/`#185B42` sage, `#FFF2D6`/`#805512` amber, `#FBE8E8`/`#963737` soft red, `#EFE9FA`/`#6943A0` violet).
  - No `"Design preview"`, `"Sample data"`, layout dropdown, role switcher, or hardcoded reference metrics.

---

## 2. Pages, Features & API Mapping

### `/login` — Staff OTP Sign-In (`components/auth/LoginView.tsx`)
- **Who:** Unauthenticated pre-authorized `ADMIN` or `TEACHER` accounts (no self-registration, no passwords, no localStorage/sessionStorage tokens).
- **APIs used:**
  - `POST /v1/auth/challenges` (`{ phone, role }`) — sends OTP (in local mode only fictional `+12025550100`–`+12025550199` numbers work, delivered to `http://127.0.0.1:4001/`).
  - `POST /v1/auth/verify` (`{ challengeId, code }`) — sets `HttpOnly` `__Host-ambition` cookie on success.
  - `GET /v1/me/session` — checks active session; redirects to validated `safeNextPath`.
  - `POST /v1/auth/logout` — revokes server session.
- **How it works:** Phone step preserves input on error; OTP step supports 6-digit paste/autofill and server-driven resend cooldown. `RequireStaff` wraps all `/(staff)` routes, redirecting `401`/unauthenticated visitors to `/login?next=<safePath>`.

### `/` — Overview (`components/overview/`, `app/(staff)/page.tsx`)
- **Who:** `ADMIN` (institute-wide) and `TEACHER` (actively assigned batches only).
- **APIs used:**
  - `GET /v1/staff/overview?date=YYYY-MM-DD` (new `StaffOverviewModule`, single `RepeatableRead` snapshot)
  - `GET /v1/staff/students?limit=5` (independent query so failure never blocks Overview)
- **How it works:**
  - Hydrates `staffName` into the TopBar via `setDisplayName(overview.staffName)`.
  - **KPI cards:** `activeBatchCount` and `activeStudentCount` count only **currently running** batches (`archivedAt === null && startsOn <= localDate <= endsOn` in each batch's own `timeZone`). Attendance and homework rates are weighted sums of raw integer counts (`null` → `—` unavailable when denominator is `0`; real `0%` stays `0%`).
  - **Up next hero:** Shows the earliest upcoming non-cancelled/non-closed session across unarchived permitted batches (`Open class roster →` `/batches/:id?tab=roster`). No invented rooms or topics.
  - **Learning trends:** 6-week paired bar chart (`PairedBarChart`) with individual per-bar labels, `No eligible data` legend swatch, accessible tooltips, and `View table` toggle.
  - **Today's classes:** Shows batch name, level/medium, 12h uppercase local times, colored strip, state badge, attendance link, and a 2-click **`Manage`** link (`/batches/:id?tab=timetable&sessionId=:sessionId`) that auto-opens the session modal.
  - **Announcements card:** Admin sees up to 5 recent sent announcements (`View all →` `/announcements`); Teachers see a restrained admin-managed notice without querying `/me/notices`.
  - **Student overview table:** Independent query with columns `Student`, `Batch`, `Status`, `Level`, `Registered` (`View all →` `/students`).

### `/batches` — Batch Management (`components/batches/BatchesListClient.tsx`)
- **Who:** `ADMIN` (read/write) and `TEACHER` (read assigned batches only, `plans: null`).
- **APIs used:**
  - `GET /v1/staff/batches?includeArchived=&classLevel=&medium=` (new `StaffOverviewModule`, never uses public `/v1/batches`)
  - `POST /v1/staff/batches` (Admin-only create with `Idempotency-Key` and optional initial `ONE_TIME`/`INSTALLMENT` fee plans in integer paise decimal strings)
- **How it works:** Active batches sort first, archived last. Filters by class level, medium, and archived toggle. Fee plan counts/editor are strictly hidden for Teachers.

### `/batches/[id]` — Batch Detail, Timetable, Roster & Coursework (`components/batches/BatchDetailClient.tsx`)
- **Who:** `ADMIN` (full control) and actively assigned `TEACHER` (`403` before existence lookup for unassigned Teachers).
- **APIs used:**
  - `GET /v1/staff/batches/:id` (batch summary, teachers `{ id, name }`, Admin-only `plans`)
  - `PATCH /v1/staff/batches/:id` (Admin-only edit, archive/restore, versioned fee plan updates)
  - `GET /v1/staff/batches/:id/sessions?from=&until=&includeCancelled=true` (monthly calendar & list)
  - `POST /v1/staff/batches/:id/sessions/bulk` (monthly generation with weekday selection, holiday exclusions, preview, and `Idempotency-Key`)
  - `POST /v1/staff/batches/:id/sessions` (extra non-overlapping session)
  - `PATCH /v1/staff/sessions/:id` (reschedule with `409` conflict handling preserving inputs)
  - `POST /v1/staff/sessions/:id/cancel` (cancel without deleting history)
  - **Roster tab (`BatchRosterPanel`):** `GET /v1/staff/batches/:id/roster?search=&limit=&cursor=` (strictly `ACTIVE` enrollments; excludes pending/withdrawn/upcoming/expired)
  - **Coursework tab (`BatchCourseworkPanel`):**
    - `POST /v1/assets?purpose=MATERIAL|ASSIGNMENT` (raw binary upload, 10 MB + MIME/extension check, retry `Idempotency-Key`)
    - `GET /v1/assets/:id/content` (authenticated private Blob download, `nosniff`)
    - `GET/POST /v1/batches/:id/materials` & `/v1/staff/batches/:id/materials`
    - `GET/POST /v1/batches/:id/assignments` & `/v1/staff/batches/:id/assignments`
    - `GET /v1/staff/assignments/:id/submissions?cursor=&limit=`
    - `PUT /v1/staff/assignments/:id/submissions/:studentId/completion`
- **How it works:** Tabs sync to `?tab=timetable|roster|coursework|details`. Navigating with `?sessionId=` auto-opens that session's detail/action modal. Cancelled sessions render with a dashed border and `Cancelled` badge (no strikethrough on numerals). Editing batch defaults displays an explicit note that existing scheduled sessions are not rewritten.

### `/students` & `/students/[id]` — Directory & Profiles (`components/directory/`)
- **Who:** `ADMIN` (all registered students, email/mobile search, full statuses) and `TEACHER` (`ACTIVE` enrollments in actively assigned batches only, name search only, restricted fields omitted).
- **APIs used:**
  - `GET /v1/staff/students?search=&batchId=&classLevel=&status=&limit=&cursor=`
  - `GET /v1/staff/students/:id`
  - `GET /v1/staff/batches?includeArchived=true` (filter dropdown)
  - Embedded tabs on profile: `StudentAttendancePanel` (`GET /v1/students/:id/attendance`) and `StudentProgressPanel` (`GET /v1/students/:id/progress`)
- **How it works:** `search` stays strictly in React state (never written to URLs/history; any `?search=` param is stripped on mount) and is hashed in TanStack Query keys via `opaqueSearchToken()`. Changing any filter or limit resets the cursor stack. Profiles are read-only with no fee/payment/exam sections.

### `/attendance` — Daily Batch Attendance & History (`components/attendance/`)
- **Who:** `ADMIN` and actively assigned `TEACHER`.
- **APIs used:**
  - `GET /v1/staff/batches?includeArchived=true`
  - `GET /v1/staff/batches/:id/attendance?date=YYYY-MM-DD`
  - `GET /v1/students/:id/attendance?batchId=&from=&until=&limit=&cursor=` (embedded panel)
- **How it works:** Read-only (no check-in, no raw GPS, no `evidenceId`, no photo URLs). Defaults date to today in `batch.timeZone` with localized `en-IN` helper hints beside date inputs. Displays `OPEN` and `CLOSED` sessions with separate `Eligible`, `Present`, `Absent`, and `Unmarked` counts; renders `CANCELLED` sessions separately with zero totals.

### `/progress` — Independent Attendance & Homework Progress (`components/progress/`)
- **Who:** `ADMIN` and actively assigned `TEACHER`.
- **APIs used:**
  - `GET /v1/staff/students?search=&limit=25` (student picker)
  - `GET /v1/staff/batches/:id/roster?limit=25` (quick batch picker)
  - `GET /v1/students/:id/progress?batchId=&from=&until=`
- **How it works:** Computes and displays **Attendance** (`present / eligible`) and **Homework & coursework** (`completed / eligible`) independently using `ProgressRing`, `MetricBar`, accessible text tables, period presets (`aria-pressed`), and `en-IN` date hints. Preserves real `0%` distinct from `—` unavailable (`eligible === 0`). No exam marks or invented combined averages.

### `/announcements` — Admin Announcements (`components/announcements/`)
- **Who:** **`ADMIN` only** (`403` / `AccessDeniedState` for `TEACHER`; hidden from Teacher sidebar).
- **APIs used:**
  - `GET /v1/staff/announcements?limit=25&cursor=` (new Admin-only sent history — never reads `/me/notices`)
  - `POST /v1/staff/announcements` (`title`, `body`, `studentIds`, `batchIds`, `Idempotency-Key`)
  - `GET /v1/staff/batches?includeArchived=false` & `GET /v1/staff/students?search=&limit=25` (target pickers)
- **How it works:** `?compose=1` opens the composer modal. 2-step compose → review flow with duplicate-safe `Idempotency-Key` reused across retries. Shows exact server-returned `studentTargetCount`, `batchTargetCount`, and `distinctActiveAudienceCount` with honest status *"Published to delivery queue"* (delivery handled asynchronously by `#10`).

---

## 3. New Backend Endpoints Added (`StaffOverviewModule` & `AnnouncementsController`)

| Method & Path | Roles | Purpose |
| --- | --- | --- |
| `GET /v1/staff/batches` | `ADMIN`, `TEACHER` | Authorized staff batch list (incl. archived); `teachers: [{ id, name }]`, `plans: null` for Teachers. |
| `GET /v1/staff/batches/:id` | `ADMIN`, assigned `TEACHER` | Single batch detail (`403` before lookup for unassigned Teachers). |
| `GET /v1/staff/overview` | `ADMIN`, `TEACHER` | `RepeatableRead` KPIs (running batches & unique active students), `upNext`, `todaysClasses`, 6-week weighted trends, `staffName`, Admin-only `recentAnnouncements`. |
| `GET /v1/staff/announcements` | `ADMIN` only | Paginated sent announcement history (no student contact PII). |

All 4 endpoints are documented in [openapi.json](../backend/contracts/openapi.json) (`refCount: 356`, `emptyKeys: 0`, `brokenRefs: 0`) and tested in [staff-overview.test.cjs](../backend/test/staff-overview.test.cjs).

---

## 4. Running & Testing Locally

```powershell
# 1. Database, migrations & build
pnpm db:setup
pnpm build
pnpm -r typecheck

# 2. Local OTP opt-in (fictional +12025550100..0199 numbers only)
pnpm --filter api auth:local

# 3. Run backend & dashboard
pnpm --filter api dev
pnpm --filter dashboard exec next start -H 127.0.0.1 -p 3000
# Open http://127.0.0.1:3000/login and OTP inbox http://127.0.0.1:4001/

# 4. Backend disposable-PostgreSQL integration tests
Set-Location backend
node --env-file-if-exists=.env --test test\staff-overview.test.cjs test\batches.test.cjs test\announcements.test.cjs test\directory.test.cjs test\identity.test.cjs test\progress.test.cjs

# 5. Reproducible Playwright E2E suite (disposable DB, zero repo manifest edits)
$env:PLAYWRIGHT_CORE_PATH = "$env:TEMP\ambition-qa-pw\node_modules\playwright-core"
node frontend/dashboard/e2e/run-e2e.cjs
```

See [verification report](verification/issue-20/STAFF_DASHBOARD_VERIFICATION.md) and [E2E README](../frontend/dashboard/e2e/README.md) for full test matrices, screenshots, and deployment prerequisites.
