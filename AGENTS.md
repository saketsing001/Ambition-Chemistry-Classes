# Working in Ambition Chemistry Classes

## Start here

- Read [.agents/CONTEXT.md](.agents/CONTEXT.md) for product context, actors, and repository status.
- Read [.agents/SECURITY.md](.agents/SECURITY.md) before touching auth, permissions, payments, personal data, media/uploads, attendance, tests, or config.
- Read [docs/FEATURES.md](docs/FEATURES.md) for the affected requirement and [README.md](README.md) for the English overview and roadmap.
- For any UI design or frontend development task, first read and strictly follow [docs/designs/design.md](docs/designs/design.md). If more detailed specifications, component guidelines, or design patterns are required, consult only the relevant sections of [docs/designs/design-reference.md](docs/designs/design-reference.md). Maintain visual consistency and reuse existing design tokens and components. Avoid loading the entire reference file unless necessary.
- Inspect the working tree with `git status --short`. Preserve unrelated changes.
- Check the root README and package scripts. The workspace contains a health endpoint and development clients. Product features remain planned.

## Frontend server state

- Use TanStack Query v5 (`@tanstack/react-query`) for all new or updated client-side server state in both the mobile app and staff dashboard. Use queries for reads and mutations for writes. Keep API calls in query or mutation functions or their service helpers. Avoid parallel fetch effects and duplicate state for server data.
- Scope private caches to the authenticated session. Include the relevant role, student, batch, period and filters in query keys. Keep credentials and sensitive evidence out of keys. Cancel stale requests and clear affected private data on logout, account changes or access revocation.
- After successful writes, update or invalidate affected queries. Require explicit retries for sensitive writes. Keep transient UI state such as input drafts, selected dates and camera controls local.

## Keep the task focused

- Match the requested issue to the [developer handoff](docs/DEVELOPER_HANDOFF.md). Use the relevant project skill for the code or workflow being changed. A backend endpoint for a mobile screen needs the backend skill. A documentation edit or Git operation usually needs no project skill.
- Separate current implementation, planned requirements and proposals. Check code and tests for actual behavior. The [Phase 0 decisions](docs/DATABASE_SCHEMA.md#decisions-for-the-team) and [API proposals](docs/API_CONTRACTS.md) are pending review. A proposal or a design frame alone does not authorize a migration, permission change or feature expansion.
- Follow the [backend acceptance checks](docs/PRIORITY_1_ROADMAP.md#backend-acceptance-checks) for the planned frontend handoff. Report missing evidence honestly. Scope verification to the task and keep deferred workflows out of unrelated changes.

## Non-negotiable boundaries

- **Two interfaces only:** Student Mobile App (also used by Guardians via linked mobile number — no separate Guardian Portal) and Admin/Teacher Dashboard.
- **Server-side enforcement:** Enforce auth, RBAC, guardian-to-student linking, batch membership, fee math, payment verification, GPS radius, test windows, and publish gates on the server.
- **Guardian restrictions:** Guardians may view linked student records and pay fees, but must **never** modify attendance, academic records, assignments, tests, or guardian links.
- **Secrets & privacy:** Never hardcode secrets, add auth/OTP/payment bypasses, or commit/log OTPs, credentials, real student/guardian PII, photos, receipts, or precise GPS coordinates.
- **Source of truth:** Treat [docs/FEATURES.md](docs/FEATURES.md) as the canonical feature specification and keep it consistent with [README.md](README.md) when requirements change.
- **Ask before high-risk changes:** Confirm with the user before picking a stack/vendor, changing auth/RBAC/payment/PII-schema boundaries, or running destructive operations.

## Before handing off

- Review [.agents/README.md](.agents/README.md) for applicable security, privacy, and feature edge cases.
- Run checks provided by the affected component when available. For docs, verify relative links, headings, and tables. Run `git diff --check` and inspect new files separately.
- Summarize changes, checks actually run, and any unverified behavior. Clearly distinguish planned features from implemented behavior.
