# Dashboard E2E Verification Plan (Agent 9)

Self-contained browser QA plan and reusable fictional fixtures for the Ambition Chemistry Classes staff dashboard (`feature/20-modern-sidebar-dashboard`).

**Scope:** Prep artifacts only. No edits to `package.json`, `pnpm-lock.yaml`, app code, or backend code. All live runs execute against a **disposable** local PostgreSQL database (`ambition_auth_test_<16-hex>`), NestJS API with `OTP_PROVIDER=local`, and a local Next.js build — never `ambition_dev`, never live OTP/SMS delivery, and never real student/guardian PII.

## 1. Environment & Tooling Inventory (Verified)

| Check | Status | Details |
| --- | --- | --- |
| Local PostgreSQL (`127.0.0.1:5433`) | Healthy / Open | Docker container `ambition-chemistry-classes-postgres-1` (`Up`, healthy, `127.0.0.1:5433->5432/tcp`). Do **not** mutate or reset `ambition_dev`. |
| Repo Playwright packages | Not installed | Neither root `node_modules/@playwright/test` nor `frontend/dashboard/node_modules/@playwright/test` is installed (do not add to manifests without lead approval). |
| Cached Playwright Chromium | Available | `%LOCALAPPDATA%\ms-playwright\chromium-1255\chrome-win64\chrome.exe` and `chromium_headless_shell-1255\chrome-headless-shell-win64\chrome-headless-shell.exe` (plus `ffmpeg-1013`, `winldd-1007`). |
| Installed Google Chrome | Available | `C:\Program Files\Google\Application\chrome.exe` (`159.0.8154.113`). |
| Installed Microsoft Edge | Available | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` (`159.0.4402.78`). |
| Python Playwright | Not installed | `python -c "import playwright"` failed. |
| Node / npm / pnpm | Available | Node `v24.13.0`, npm `11.11.0`, pnpm `10.34.10`. |
| Backend build output | Present | `backend/dist/app.js` exists; `backend/.env` and `backend/.env.example` exist (never print values). |

### Reproducible Runner (`run-e2e.cjs`)

No repo dependency changes are required. Install `playwright-core` into an isolated temp folder outside the repo, then run against the built backend (`backend/dist/app.js`) and built dashboard (`frontend/dashboard/.next`):

```powershell
# 1. One-time temp install outside the repository
npm --prefix "$env:TEMP\ambition-qa-pw" install --no-save --no-audit --no-fund playwright-core

# 2. Ensure backend & dashboard are built (and local Postgres on 127.0.0.1:5433 is running)
pnpm --filter api build
pnpm --filter dashboard build

# 3. Execute full E2E regression (creates & auto-drops disposable ambition_auth_test_* DB)
$env:PLAYWRIGHT_CORE_PATH = "$env:TEMP\ambition-qa-pw\node_modules\playwright-core"
node frontend/dashboard/e2e/run-e2e.cjs
```

Optional environment overrides:
- `CHROME_PATH`: explicit Chromium/Chrome executable path (auto-detects `%LOCALAPPDATA%\ms-playwright\chromium-1255\chrome-win64\chrome.exe`, Chrome, or Edge).
- `E2E_API_PORT` (default `4000`), `E2E_WEB_PORT` (default `3000`), `E2E_INBOX_PORT` (default `14025`).
- `E2E_SCREENSHOT_DIR`: optional directory to save PNG screenshots.

The runner auto-starts and stops both NestJS (`OTP_PROVIDER=local`, ephemeral `AUTH_SECRET`, temp `LOCAL_STORAGE_DIR`) and Next.js production server (`next start`), creates/migrates/seeds a disposable `ambition_auth_test_<16-hex>` database via `fixtures.cjs`, verifies review findings (`DIR-PRIV-01`, `LOGOUT-FAIL-01`, `LOGOUT-401-01`, `ACTIVE-BATCH-01`), checks all 4 responsive viewports, and drops the disposable DB in `finally`.

Start the backend API against a freshly created disposable DB created via `fixtures.cjs` with:

- `NODE_ENV=test` (required by `AuthConfig` when `OTP_PROVIDER=local`)
- `OTP_PROVIDER=local`
- `OTP_INBOX_PORT=14010` (dedicated port distinct from unit/integration tests `14001`–`14004`)
- `AUTH_SECRET` & `STUDENT_CONTACT_KEY`: ephemeral `randomBytes(32).toString('hex')`
- `DATABASE_URL`: `postgresql://...127.0.0.1:5433/ambition_auth_test_<16-hex>` (no query string)
- `FILE_STORAGE_PROVIDER=local` + temp `LOCAL_STORAGE_DIR` (cleaned up on teardown) when testing coursework uploads

> **Cookie check note:** Backend sets `__Host-ambition=<token>; HttpOnly; Secure; SameSite=Strict; Path=/`. Phase 4 must verify whether the browser actually stores and sends this cookie across the dashboard's same-origin proxy on `http://127.0.0.1:3000` / `http://localhost:3000` and in the production build (`next build` + `next start`). Never disable `HttpOnly`, `SameSite`, or `Secure` checks on the server to make a test pass.

## 2. Clean Browser Contexts

Every role runs in its own isolated Playwright `BrowserContext` (separate cookies, storage, cache, and history):

| Context | Persona (Fictional) | Reserved Phone | Allowed Access |
| --- | --- | --- | --- |
| `anon` | Signed-out visitor | — | The root redirects to `/login` before hydration. Protected deep links preserve a safe return path. |
| `admin` | `Asha Admin` (`ADMIN`) | `+12025550101` | All routes including `/announcements`, batch create/edit/archive/restore, fee plan edits, all batches/students |
| `teacherA` | `Tarun Assigned` (`TEACHER`) | `+12025550102` | Assigned batch (`Morning Alpha`) only; active enrolled students only; **no** `/announcements`, **no** batch create/archive/fee edit |
| `teacherB` | `Tara Unrelated` (`TEACHER`) | `+12025550103` | No assignment to `Morning Alpha`; sees empty scope or `403`/`404` on direct links to `Morning Alpha` / its students |
| `student` | `Aarav Fifty` (`STUDENT`) | `+12025550111` | Wrong role for staff dashboard; rejected at `/login` or `AccessDeniedState`, zero private data shown |
| `guardian` | `Gopal Guardian` (`GUARDIAN`) | `+12025550121` | Wrong role for staff dashboard; rejected at `/login` or `AccessDeniedState`, zero private data shown |

> **Never log** OTP codes, `__Host-ambition` cookie values, bearer tokens, or real contact strings in test output, console logs, or screenshots.

## 3. End-to-End Journeys & Assertions

Detailed machine-readable catalog: [scenarios.spec.json](./scenarios.spec.json).

1. **Auth & session lifecycle (`AUTH-01`..`AUTH-04`)**
   - `AUTH-COLD` checks that a signed-out visit to `/` reaches `/login` with JavaScript disabled. Other protected routes use `/login?next=...` with safe local paths.
   - `AUTH-RESTART` stalls the session request with a valid cookie and verifies that Retry restores the dashboard.
   - Fresh sign-in via `POST /v1/auth/challenges` + `LocalInbox` loopback OTP fetch + `POST /v1/auth/verify` works on the **production build** (`next build` + `next start`).
   - Wrong-role `STUDENT` and `GUARDIAN` cannot enter staff routes and never see cached admin/teacher screens.
   - Generic auth errors on invalid OTP; phone input preserved on error; double-click submit disabled / single challenge-verify request.
   - Logout (`POST /v1/auth/logout`) revokes session, clears private TanStack Query caches, redirects to `/login`, and pressing **browser Back** never restores private content or fires stale data flashes.
2. **Overview & shell (`OVR-01`..`OVR-03`)**
   - Match Design 1 structure: sidebar order (`Overview`, `Batches`, `Students`, `Attendance`, `Progress`, `Announcements` admin-only), role badge (display-only, no role switcher), no `Design preview` / `Sample data` banners, no hardcoded academic session unless configured.
   - All KPI cards, upcoming-class hero, 6-week paired bar chart (with accessible labels + text/table alternative), today's classes, student overview table, and recent announcements (Admin only) reflect persisted DB data.
   - Failed read for one widget shows an independent widget error + Retry CTA without blocking other widgets (verified via controlled network abort/500 — explicitly labeled **mocked fault injection**).
3. **Batch & scheduling full journey (`BAT-01`..`BAT-05`)**
   - `BAT-CREATE-UI` creates a Hindi batch through the form, searches for an authorized teacher, checks the batch date defaults, toggles a holiday and verifies the two remaining 7–8 AM classes after reload.
   - `BAT-REPEAT-UI` opens Reschedule, repeats over a custom range including the source date and verifies the original class is preserved without duplication.
   - Admin creates batch (`POST /v1/staff/batches`) with structured weekdays, clock times, `Asia/Kolkata`, and decimal paise fee plans (`ONE_TIME` `"1500000"`, `INSTALLMENT` `"1600000"`). Double-click / retry with same `Idempotency-Key` creates exactly one batch.
   - Admin edits batch (verifies warning that default schedule edits do not silently rewrite existing sessions), archives (`archived: true`), verifies hidden from active/public catalogue, restores (`archived: false`).
   - Teacher A cannot create/archive/edit fee plans (`403` / hidden controls).
   - Monthly bulk schedule generation (`POST /v1/staff/batches/:id/sessions/bulk`) with date range, weekday mask, and holiday exclusion date → preview & confirm → verify persisted count after **full page reload**.
   - Extra one-off session (`POST /v1/staff/batches/:id/sessions`), back-to-back adjacent slot allowed, overlapping slot returns `409 BATCH_SCHEDULE_CONFLICT`, concurrent/same-teacher cross-batch overlap returns `409 TEACHER_SCHEDULE_CONFLICT`.
   - Reschedule (`PATCH /v1/staff/sessions/:id`) and cancel (`POST /v1/staff/sessions/:id/cancel`) → reload page → reconcile persisted timestamps/state via API response. Locked/closed/attendance-bearing session shows conflict error gracefully.
4. **Directory & roster (`DIR-01`..`DIR-03`)**
   - Admin searches by name / email / fictional E.164 phone, filters by class level, batch, and enrollment status (`REGISTERED`, `PENDING`, `WITHDRAWN`, `UPCOMING`, `ACTIVE`, `EXPIRED`).
   - Cursor pagination (`limit`, Next/Previous) produces no duplicates/skips and **resets cursor** whenever any filter or search changes.
   - Roster (`GET /v1/staff/batches/:id/roster`) excludes `PENDING`, `WITHDRAWN`, `UPCOMING`, `EXPIRED`; **includes** active student whose selection `closedAt` is set while `endsAt` is null/future.
   - Teacher A sees only active enrolled students in assigned batch, `email: null`, cannot probe email/phone, cannot see pending/expired students.
5. **Attendance reads (`ATT-01`..`ATT-02`)**
   - Staff batch attendance (`GET /v1/staff/batches/:id/attendance?date=YYYY-MM-DD`) accurately distinguishes `PRESENT`, `ABSENT`, `UNMARKED`, and `CANCELLED` (cancelled totals = `0` and excluded from student history).
   - Verify `Asia/Kolkata` day-boundary session (`2026-12-10T19:00:00Z` appears on `2026-12-11`, **not** `2026-12-10`).
   - Assert zero leaked sensitive fields (`evidenceId`, `storageKey`, `captureId`, `latitude`, `longitude`, `phoneProtected`, `addressProtected`, `proposedGuardianContact`).
6. **Progress metrics (`PRG-01`..`PRG-02`)**
   - Student `Aarav Fifty` with 1-of-2 sessions `PRESENT` and 1-of-2 homework items `completed` displays **50%** for attendance and **50%** for homework alongside exact counts (`1/2`, `1/2`).
   - Student `Zara Zero` with eligible > 0 and 0 present / 0 completed displays real **0%** (never `—` / unavailable).
   - Student `Uma Unavail` with eligible = 0 displays **unavailable** (`null` / `—`), never `0%`.
   - Same enrollment window / `batchId` / `from` / `until` reconciled directly with `GET /v1/students/:id/progress`.
7. **Admin announcements (`ANN-01`..`ANN-02`)**
   - Admin publishes via `POST /v1/staff/announcements` targeting overlapping `batchIds` + `studentIds` (incl. duplicate UUID). Verify server `distinctActiveAudienceCount` matches unique recipients (no double count).
   - Retry with same `Idempotency-Key` returns single persisted announcement (`200`/`201`, DB count = 1); conflicting payload returns `409`.
   - Teacher A / Teacher B cannot access `/announcements` UI or `POST`/`GET /v1/staff/announcements` (`403`).
   - Verify UI distinguishes accepted publication from external delivery (never claims SMS/push delivered).
8. **Teacher coursework (`CWK-01`, conditional on UI availability)**
   - If coursework tab is wired in Phase 2/3: publish assignment/material with `Idempotency-Key`, handle failed/interrupted upload cleanly without double publish, list submissions, mark completion (`PUT /v1/staff/assignments/:id/submissions/:studentId/completion`), verify progress updates after reload.
9. **Mid-session access revocation (`REV-01`)**
   - While Teacher A is actively viewing `Morning Alpha` roster/attendance/student profile, revoke `TeachingAssignment` in disposable DB (`revokedAt = now()`).
   - Next navigation / reload / refetch returns `403`/`404`, clears previously rendered private data from DOM & cache, and displays denied/empty state.
10. **Resilience, double-click & accessibility (`A11Y-01`, `NET-01`, `DUP-01`)**
    - Keyboard-only walkthrough (Tab/Shift+Tab, Enter/Space, Arrow keys on tabs, Escape closes mobile drawer & modal and restores trigger focus).
    - Failed network request (route intercept returning `503` / abort — marked **mocked fault injection**) shows error state, preserves form inputs, and manual Retry succeeds cleanly.
    - Rapid double-click on Create Batch, Generate Sessions, and Publish Announcement triggers at most one logical write.
    - Zero uncaught `pageerror`, zero unexpected console errors, zero redirect loops, zero horizontal overflow across all four viewports.

## 4. Viewport & Screenshot Targets

Capture sanitized PNG screenshots (fictional data only, never showing real OTPs/tokens/phones) under `docs/verification/issue-20/screenshots/` during Phase 4:

| Viewport | Orientation | Pages to Capture |
| --- | --- | --- |
| `1440×960` | Desktop (Design 1 reference match) | `/login`, `/` (Admin & Teacher), `/batches`, `/batches/[id]` (Schedule, Roster, Coursework tabs), `/students`, `/students/[id]`, `/attendance`, `/progress`, `/announcements` |
| `1280×800` | Compact laptop | `/`, `/batches/[id]`, `/students`, `/attendance` |
| `768×1024` | Tablet portrait | `/`, `/batches/[id]`, `/students`, drawer open state |
| `390×844` | Mobile web | `/login`, `/`, drawer open/closed, `/batches/[id]`, `/students`, `/attendance`, `/progress` |

## 5. Defect Reporting Format

Report every reproducible failure with:

- **ID & Severity:** `blocker` | `high` | `medium` | `low`
- **Type:** `real-integration` or `mocked-fault-injection`
- **Route & Viewport:** e.g. `/batches/<id>` at `1280×800`
- **Role / Context:** `anon` | `admin` | `teacherA` | `teacherB` | `student` | `guardian`
- **Steps to Reproduce**
- **Expected vs Actual**
- **Evidence:** sanitized screenshot path, HTTP status/error code (no cookies/tokens/OTPs), console error text
