# Mobile

Ayush owns the student shell. Alok owns account state. Kishan owns coursework and inbox screens. Use the public API base in `.env.example`. Loopback on a physical phone refers to that phone. Use an approved reachable development API for device checks. Clear private state when switching roles or accounts.

## Day 4 student navigation agreement (#16)

Student tab order is Home (`/home`), Academics (`/academics`), Progress (`/progress`),
Fees (`/fees`, inactive) and Profile (`/profile`). Push Yash’s `/attendance` from
the Home shortcut and Kishan’s `/notifications` from the bell. Back returns to Home.
Neither shortcut is a tab. Keep guardian navigation separate and read-only for attendance.

Run `pnpm mobile` and choose **Preview student Home** in the development build.
The preview never requests student data. Run `pnpm --filter mobile test:home` for
the mocked Home API and navigation tests.

After the shared backend checks pass, mount `StudentShell` from the authenticated
student flow with a stable `session` (student ID, STUDENT role, bearer token and
optional name), an `exit` callback and a `screens` map keyed by route. Unmount it
on logout, expiry or account change. Never supply a guardian session. The embedded
screens receive `session`, `go(route)` and `back()`. See `src/navigation.ts` for
the route list, including Academics shortcuts and the schedule. Missing screens
display an unavailable state. Shared controls and tokens live in `src/ui.tsx`.

## PC verification for #16

Use Node 24.13+ within 24.x and pnpm 10.34.10. From the repository root with
Docker running and a **local development database**, run:

```sh
pnpm install --frozen-lockfile
pnpm db:setup
pnpm check
pnpm --filter api test:progress
pnpm --filter api test:attendance
pnpm --filter api test:access
pnpm --filter api test:coursework
pnpm --filter mobile test:home
pnpm mobile
```

The attendance suite includes the combined progress HTTP fixture. Check 50% attendance
and 50% completion for the student, linked guardian, assigned teacher and admin,
then check denial after revocation. The standalone progress and Home tests use
simulated inputs. Check the page 11 layout at 390 and narrower widths on device.
The two learning cards use the last 30 days. Homework replaces the out-of-scope
exam score. Fees and tests stay inactive. The approved AC mark comes from PDF page 11.

The app entry currently opens the development connection screen. The account flow
can render `<AppRoot student={{ session, screens, exit }} />` for an enrolled student.
Login, attendance capture, inbox, profile, coursework screens and the full Progress
view are separate assignments. No sample credentials or fabricated metrics are bundled.
