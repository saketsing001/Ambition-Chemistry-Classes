# Staff Dashboard Verification Report (Issue #16 & #20)

**Branch:** `feature/20-modern-sidebar-dashboard` (starting commit `eb9015c`)  
**Design reference:** Design 1 — Modern Sidebar Dashboard  
**Status:** Ready for human review (**uncommitted, unpushed, no PR opened**)

## Setup & Deployment Prerequisites

- **Runtime:** Node `>=24.13 <25`, `pnpm@10.34.10`, PostgreSQL 17 (`127.0.0.1:5433` locally).
- **Dashboard dependency added:** `@tanstack/react-query@^5.108.10` in `frontend/dashboard/package.json` (matching `frontend/mobile`).
- **Environment variables:**
  - `NEXT_PUBLIC_API_URL` / `API_INTERNAL_URL` (defaults to `http://127.0.0.1:4000/v1` for the same-origin Next.js BFF proxy at `frontend/dashboard/app/api/v1/[...path]/route.ts`).
  - Staff authentication uses `HttpOnly; Secure; SameSite=Strict; Path=/` cookie `__Host-ambition`. Access the dashboard via `http://localhost:3000`, `http://127.0.0.1:3000`, or HTTPS in production. Behind a reverse proxy, ensure `Host` preserves the public `Origin` host so CSRF checks succeed.
- **Dev health check preserved:** `/health` (`frontend/dashboard/app/health/page.tsx`).

## Route, Permission & API Integration Matrix

| Route | Allowed Roles | Backend Endpoints | Verified State |
| --- | --- | --- | --- |
| `/login` | Public (pre-authorized `ADMIN` / `TEACHER`) | `POST /v1/auth/challenges`, `POST /v1/auth/verify`, `GET /v1/me/session` | Real E2E verified (`__Host-ambition` cookie, wrong-role denial, logout + Back cache clear) |
| `/` (Overview) | `ADMIN`, `TEACHER` | `GET /v1/staff/overview`, `GET /v1/staff/students?limit=5` | Real E2E verified (Admin & Teacher, `0%` vs `—`, archived-batch exclusion, `Manage` 2-click shortcut, chart table toggle) |
| `/batches` | `ADMIN` (R/W), `TEACHER` (R assigned) | `GET /v1/staff/batches`, `POST /v1/staff/batches` (Admin) | Real E2E verified (double-click safe create, active-first sort, Teacher `plans: null`) |
| `/batches/[id]` | `ADMIN` (R/W), `TEACHER` (assigned R + sessions + coursework) | `GET /v1/staff/batches/:id`, `PATCH /v1/staff/batches/:id` (Admin), `/sessions*`, `/roster`, `/batches/:id/materials`, `/batches/:id/assignments`, `POST /v1/assets`, `GET /v1/assets/:id/content`, `/staff/assignments/:id/submissions*` | Real E2E verified (bulk generate, holiday exclusion, extra session, overlap `409`, reschedule, cancel, roster excludes pending/expired, PDF upload/download/publish) |
| `/students` | `ADMIN` (all), `TEACHER` (`ACTIVE` in assigned batches) | `GET /v1/staff/students`, `GET /v1/staff/batches?includeArchived=true` | Real E2E verified (active + pending, zero forbidden fields, role-scoped filters) |
| `/students/[id]` | `ADMIN` (all), `TEACHER` (`ACTIVE` in assigned batches) | `GET /v1/staff/students/:id`, `GET /v1/students/:id/attendance`, `GET /v1/students/:id/progress` | Real E2E verified (read-only profile, embedded attendance/progress, `404` on unrelated/revoked Teacher) |
| `/attendance` | `ADMIN`, assigned `TEACHER` | `GET /v1/staff/batches`, `GET /v1/staff/batches/:id/attendance?date=` | Real E2E verified (`CLOSED`, `CANCELLED` zero totals, `OPEN` unmarked, IST boundary, `en-IN` date hints) |
| `/progress` | `ADMIN`, assigned `TEACHER` | `GET /v1/staff/students`, `GET /v1/staff/batches/:id/roster`, `GET /v1/students/:id/progress` | Real E2E verified (two 50% metrics, real `0%`, `null` unavailable) |
| `/announcements` | `ADMIN` only (`403` / Access Denied for `TEACHER`) | `GET /v1/staff/announcements`, `POST /v1/staff/announcements`, `GET /v1/staff/batches?includeArchived=false`, `GET /v1/staff/students` | Real E2E verified (overlapping target dedupe, idempotent retry, queue-only wording, Teacher nav hidden & API `403`) |
| `/health` | Public (dev) | `GET /v1/health` | Build verified |

## Checks & Automated Tests Run

- `pnpm --filter api db:check`: Passed (Prisma `7.10.1` validate + generate).
- `pnpm build` (`api` + `dashboard`): Passed (Next.js `16.5.3` Turbopack production build; all 12 routes compiled).
- `pnpm -r typecheck`: Passed (`backend`, `frontend/dashboard`, `frontend/mobile`).
- `git diff --check`: Passed (clean).
- OpenAPI validator (`backend/contracts/openapi.json`): Passed after fixing 38 corrupted `"$ref"` keys (`emptyKeys: 0`, `brokenRefs: 0`, `refCount: 356`).
- Backend disposable-PostgreSQL HTTP suites:
  - Initial run: `39/39 passed` (`staff-overview`, `batches`, `announcements`, `directory`, `identity`, `progress`).
  - Post-fix re-run (`staff-overview.test.cjs` with archived-batch exclusion test): `1/1 passed`.
- Live Playwright E2E against disposable PostgreSQL + NestJS (`127.0.0.1:4000`) + Next.js production build (`next start` on `127.0.0.1:3000`):
  - Initial full matrix: **13/13 checks passed** (`AUTH-01..04`, `OVR-01`, `BAT-01..03`, `DIR-01`, `PRG-01`, `ATT-01`, `ANN-01`, `CWK-01`, `NET-01` mocked 503 recovery, `TEACHER-01`, `TEACHER-02`, `REV-01` mid-session revocation).
  - Post-polish targeted re-test: **11/11 checks passed**, `0` `pageerror`, `0` horizontal overflow at `1440×960` and `390×844`.

### Batch creation and session recovery

The production dashboard runner passed 17/17 checks against a disposable PostgreSQL database. The admin form saved one assigned teacher and generated 7–8 AM classes on 4 and 8 January 2027, excluding 6 January. Both classes appeared after a reload. Repeating the second class over a date range added two more classes and preserved the original. A signed-out visit to `/` reached login without JavaScript. A simulated stalled session request showed a retry action and recovered on retry. Two consecutive Next.js development server starts also returned a 307 redirect from the signed-out root and a 200 response from `/login`.

## Independent Reviews

- **Agent 11 (Security / RBAC / Code Review):** 0 Critical, 1 High (`openapi.json` corrupted `$ref`s — **fixed & verified**), 1 Medium (`activeStudentCount` included archived batches — **fixed & regression-tested**), 4 Low (unused BFF public catalog allowlist removed; `submission.findMany` batch scope added; reverse-proxy `Host` note & minor consistency items documented).
- **Agent 10 (UI/UX & Accessibility Visual Review):** Side-by-side comparison against Design 1 reference improved from **8.5 / 10 → 9.2 / 10** after applying polish fixes (2-click `Manage` session modal, per-bar chart labels + `No eligible data` legend, contrast bumps, single breadcrumb, `en-IN` date hints, active-first batch sort, dashed cancelled slots, 12h uppercase Overview times, density bringing `Student overview` `<thead>` + row 1 above `1440×960` fold).

## Screenshots (Fictional Data Only)

Located in `docs/verification/issue-20/screenshots/`:
- `overview-admin-1440x960.png`, `overview-teacher-1440x960.png`, `login-1440x960.png`
- `batches-1440x960.png`, `batch-detail-timetable-1440x960.png`, `batch-detail-roster-1440x960.png`, `batch-detail-coursework-1440x960.png`
- `students-1440x960.png`, `student-profile-1440x960.png`
- `attendance-1440x960.png`, `progress-1440x960.png`, `announcements-1440x960.png`
- Responsive Overview captures: `overview-admin-1280x800.png`, `overview-admin-768x1024.png`, `overview-admin-390x844.png`

## Limitations & Remaining Decisions for Review

- **Staff display name hydration:** `GET /v1/me/session` does not return `Account.name`; direct navigation to non-Overview routes shows `AD`/`TC` + role label until Overview hydrates `staffName` from `GET /v1/staff/overview`.
- **Academic session badge:** Sidebar omits `2026 – 27` until a reliable backend setting exists.
- **Rooms / topics:** Neither exists in the schema; Overview hero and `Today's classes` show actual batch level/medium/time/teacher without inventing rooms or topics.
- **Standalone fee-plan retire-without-replace:** Current `PATCH /v1/staff/batches/:id` auto-retires the previous active version when publishing a new version of the same plan kind; UI states this explicitly.
- **Minor backlog UX polish (non-blocking):** Replace monospace `startsAt`/`endsAt`/`closedAt` labels in Enrollment history banner with friendlier copy; align remaining lowercase `am/pm` slots in calendar/attendance to `AM/PM`; consider official raster/SVG brand mark asset if exact solid `A` logo is preferred; confirm whether Teachers should keep seeing the restrained `"managed by admins"` Announcements card on Overview.
- **Deferred (intentionally out of scope):** Payments/receipts collection, online test/exam grading, bulk exports, student editing, separate guardian portal, mobile app changes.
- **Visual states not separately screenshotted:** Loading skeletons, error/retry cards, open modals, open mobile drawer, `200%` zoom, and populated coursework lists (functional behaviors covered by E2E checks where noted).
