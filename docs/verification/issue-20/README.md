# Issue 20 · Student progress review

This branch builds on #16. Keep both issues open until the outstanding checks
below are verified. The reference is the final mobile export, pages 11 and 13.

## Mobile integration

Open Progress from the tab or Home’s View progress action. Select Attendance
or Homework to switch the chart. Home and Progress use the same 30-day
GET /v1/students/{id}/progress read. Three additional reads cover adjacent
10-day periods, using the same upper bound as the total. Percentages come
from the API. A missing denominator displays a dash and breaks the line.
A real zero displays 0%. All reads require the current student session.

For #21, reuse the read-only ProgressSummary component with an authorized
ProgressReport. The guardian flow must fetch with its own session and current
linked student scope. Clear results on link or account changes. Do not reuse
student credentials or the student navigation shell.

## Verification

- Local verification after integrating #16 and #20 used Node 24 and Docker
  PostgreSQL. Prisma validation, client generation, migration status and all
  three workspace type checks passed. The local database had all four migrations.
- From `backend/`, run `node --env-file=.env --test test/progress.test.cjs test/attendance.test.cjs test/access.test.cjs test/coursework.test.cjs test/health.test.cjs test/registration-input.test.cjs`
  after building the API. All 35 checks passed. The attendance fixture runs
  the mobile progress loader against a disposable database over HTTP. It
  verifies 50% attendance and homework, two empty chart periods and denial
  for a different student. API checks cover the student, linked guardian,
  assigned teacher and admin, including link and assignment revocation.
- From the root, `node --test frontend/mobile/test/*.test.cjs` passed all
  21 mobile tests. These checks do not exercise a physical device.
- Mobile TypeScript passed. Expo exported both Android and iOS bundles.
- Run `node --test frontend/mobile/test/home.test.cjs backend/test/progress.test.cjs`
  from the root on Node 24. All 13 tests passed with simulated inputs.
- Browser checks used React Native Web with mock API responses, web adapters
  for native components and bundled Manrope. Tested Home → Progress, metric
  switching, Notifications → Back, loading, HTTP 403, retry and empty results.
- [390 px attendance](d5-390.png) and [320 px homework](d5-320-lower.png)
  show fictional data. One of two attended and one of two completed give
  50% each. The middle period has no records. Independent review repeated
  the narrow layout and homework-only case after fixes.

## Open items

- The approved export contains mobile frames only. Staff batch, directory,
  roster, announcement and progress screens await approved web frames and
  teacher route coordination with Kishan. Do not infer layouts from mobile.
- Exam results, rank and chapter scores are outside Priority 1. The summary
  uses attendance and homework in their place.
- Device checks, other owners’ screenshot review and Alok’s sign-off remain
  pending. See the mobile README for PC test commands.
