# Proposed development standards

Follow the [feature list](FEATURES.md), [security rules](../.agents/SECURITY.md) and [review checklist](../.agents/README.md). These engineering conventions are proposed for the four-developer workflow. Product or access decisions remain open until explicitly approved.

## Service design

- Use the existing TypeScript workspace. Keep controllers responsible for parsing and returning responses. Put authorization, validation of business state and transaction boundaries in the owning service. Keep database models out of public responses.
- Derive actor and scope from verified identity. For every operation record allowed roles, target ownership, valid prior state, atomic writes, retry behavior and observable result. Recheck authorization on downloads and replay.
- Validate request shapes at runtime. Reject unrecognized privileged fields. Bound lists, filter before pagination, order deterministically and avoid a separate query per row. Review query plans on representative synthetic data before promising capacity.
- Use an explicit UTC clock for deadlines and a named time zone for class dates. Test before, at and after cutoffs. Use integer paise and approved rounding conventions for money. Never calculate access from client-supplied totals.
- Use stable operation keys, database constraints and transactions for duplicate writes. Publish external effects only after commit. Retry transient failures with a bound and expose exhausted jobs for review. Keep logs limited to safe request IDs, operation, duration and outcome.
- Validate file purpose, type, size and authorization. Store objects privately, serve authorized downloads and clean up abandoned uploads. Do not put real personal data, credentials, locations or media in examples, screenshots or test reports.

## Verification checklist

From the repository root, use the versions and setup in the [README](../README.md).

| Check | When and expected result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Fresh checkout or dependency changes. The lockfile stays unchanged. |
| `pnpm check` | Validate and generate the active Prisma client, type-check all projects and run the current API smoke test. This does not verify new business rules. |
| `pnpm build` | For changes affecting the API or dashboard. Confirm both projects build. |
| `git diff --check` and `git diff --cached --check` | Inspect unstaged and staged whitespace separately. Also inspect untracked files. |
| Draft-only validation | From `backend/`, run `pnpm exec prisma validate --schema ../docs/proposals/priority-1.prisma`. No migration or client generation is needed. |
| Feature integration | Supply an executable test command in the PR. Use isolated PostgreSQL storage and the real HTTP boundary. Verify success, denied access, invalid input, duplicate, concurrent and rollback paths relevant to the change. |
| Documentation | Check links, headings, diagram syntax, table columns and agreement with the issue and product requirement. |

The current [local seed](DATABASE.md) provides fictional demo records. It cannot authenticate or substitute for application integration fixtures. Use separate disposable test storage with a verified target. Never point automated resets at shared development, staging or production databases.

## Minimum evidence by workflow

| Owner | Required examples |
| --- | --- |
| Alok | Replayed registration produces one student. A resumed selection stays pending and cannot fetch protected files. |
| Ayush | One pending and one enrolled student produce two directory entries and one enrolled member. Empty denominators remain unavailable. Staff and mobile totals agree. |
| Yash | Expiry, revoked guardian access and cross-batch requests fail. Concurrent check-ins and closure produce one final result per eligible student. |
| Kishan | A rejected upload creates no usable attachment. Replaying assignment or absence events delivers once per intended recipient. |

## Before frontend and release

Record the [backend acceptance results](PRIORITY_1_ROADMAP.md#backend-acceptance-checks) separately from Day 4 UI work. Use approved [design references](designs/design.md) and the [handoff](DEVELOPER_HANDOFF.md). Test loading, empty, error, retry, account changes, accessibility and actual device permissions. Record what ran on a physical device and what was simulated.

For a pilot, review provider readiness, retention, restore and release rollback procedures. Follow the [capacity plan](CAPACITY.md) before making concurrency claims. Proposed future CI should run frozen installation, contract and schema checks, type checks, builds and isolated integration tests. No new CI jobs are installed by this document.
