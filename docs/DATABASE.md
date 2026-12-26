# Local PostgreSQL and shared demo data

Setup installs six demo tables and 24 Priority 1 tables. The standard seed only fills the demo tables. To see those examples in the admin dashboard, use the [dashboard seed](#local-dashboard-samples). See the [active schema](../backend/prisma/schema.prisma) and [design notes](DATABASE_SCHEMA.md). Migrations enable PostgreSQL `btree_gist` to prevent overlapping enrollments and non-cancelled class sessions. Existing empty installations should run `pnpm db:migrate` followed by `pnpm check`. If your database already contains `Batch` rows, follow the [explicit backfill procedure](#upgrading-a-populated-batch-table) before migrating.

Each developer runs an independent PostgreSQL 17 container. Use the same Git revision for the same starting IDs, relationships and dates. Local changes stay on your machine.

## First run

Start Docker Desktop with Linux containers. Use Node.js 24.13+ on the 24.x line and pnpm 10.34.10. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm db:setup
```

If pnpm is missing, replace `pnpm` with `npx --yes pnpm@10.34.10`. Setup creates private environment files when both are absent, starts PostgreSQL, waits for health, applies committed Prisma migrations, generates the client and seeds the data. No shared password is needed.

| Command | Purpose |
| --- | --- |
| `pnpm db:init` | Generate a random local password and matching root and backend environment files. Existing files are preserved. |
| `pnpm db:up` | Start the database on 127.0.0.1 port 5433. |
| `pnpm db:migrate` | Apply pending migrations after pulling changes. |
| `pnpm db:seed` | Insert missing demo records in one transaction. Existing IDs and local edits are preserved. |
| `pnpm db:stop` | Stop PostgreSQL and keep the volume. |

Run `pnpm db:setup` again after pulling new migrations or fixtures. Rerunning is safe for existing rows. It does not synchronize edits or restore modified values.

## Upgrading a populated Batch table

Migration [`202612250004_batch_scheduling`](../backend/prisma/migrations/202612250004_batch_scheduling/migration.sql) runs automatically on empty databases. If a database **already contains `Batch` rows** from `202612250003_p1_v3`, the migration refuses to invent `medium`, `defaultWeekdays`, or schedule times — it aborts atomically until you complete these steps:

1. **Ensure every legacy `Batch.timing` contains exactly one unambiguous 24-hour `HH:MM-HH:MM` range** (with `end > start`). Free-text names (`Morning`), 12-hour markers (`AM`/`PM`/`a.m.`/`p.m.`), single-digit hours (`8:30-09:30`), and multi-range strings (`08:30-09:30,16:00-17:00`) are rejected. Update any flagged rows first (review IDs from the error message or inspect locally):

   ```sql
   UPDATE "Batch" SET timing = '07:30-08:30' WHERE id = '<batch-uuid>';
   ```

2. **Create the enums and add/backfill `medium` and `defaultWeekdays` explicitly** for every existing row before running `pnpm db:migrate`:

   ```sql
   CREATE TYPE "Medium" AS ENUM ('HINDI', 'ENGLISH');
   CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');

   ALTER TABLE "Batch"
     ADD COLUMN "medium" "Medium",
     ADD COLUMN "defaultWeekdays" "Weekday"[];

   -- Set each batch's actual values (1 to 7 weekdays per row; no NULLs allowed).
   UPDATE "Batch"
   SET "medium" = 'HINDI',
       "defaultWeekdays" = ARRAY['MON','WED','FRI']::"Weekday"[]
   WHERE id = '<batch-uuid>';
   ```

3. **Run `pnpm db:migrate` followed by `pnpm check`.** The migration preserves your backfilled `medium` and `defaultWeekdays` values, extracts exact hours and minutes into `defaultStartTime`/`defaultEndTime`, backfills any legacy `ClassSession.endsAt` to `startsAt + 60 minutes`, adds the GiST overlap exclusion constraints, and drops legacy `Batch.timing`.

## Local dashboard samples

After running `pnpm db:setup` or `pnpm db:seed`, run `pnpm db:seed:dashboard` from the repository root. Refresh the admin dashboard. This optional [importer](../backend/prisma/seed-dashboard.ts) only runs against the local `ambition_dev` database.

- Three demo batches include 30 enrolled students, 420 attendance marks, 10 assignments and sample submission history. The timetable covers the previous 14 days, today and the next seven days relative to the first run in India.
- Historical files are marked as purged. No downloadable files, photos, phone numbers, credentials or staff grants are created. Teacher search still lists only verified, active teacher accounts. Students in these fixtures cannot sign in.
- Each batch has a stable ID. Re-running the command skips imported batches, preserving changes. It never resets existing data. This is a one-time snapshot, so dates do not move on subsequent runs.

## Manual staff provisioning

Teachers and admins have sign-in only. An authorized database operator must provision each approved staff member before their first dashboard login. The demo seed creates no staff credentials or application role grants.

1. Confirm the approved identity and role. Create an `Account` or verify ownership of an existing one before reuse. Leave `verifiedAt` unset until identity verification succeeds.
2. Add a `RoleGrant` for that account with exactly the approved role, `TEACHER` or `ADMIN`. Record the approval and operator in the audit trail. Document the first admin's approval separately if no application actor exists yet.
3. For a new batch, the admin can select existing verified teachers in the dashboard. Saving creates a `TeachingAssignment` for each selected teacher. Existing batches still require manual provisioning of additional assignments. Check both the active role and the batch assignment on staff requests.
4. On removal, revoke the grant and its sessions, end any affected teaching assignments and audit the change. Preserve the historical records.

This is the provisioning policy. The [staff sign-in method](DATABASE_SCHEMA.md#decisions-for-the-team) and identity storage format are still open. Do not insert raw phone numbers into lookup fields or treat a manually created account as proof of identity.

## Check the data

Run this command from the root to open the database console.

```sh
docker compose exec postgres psql -U ambition -d ambition_dev
```

Paste these read-only queries. Exit with `\q`.

```sql
SELECT kind, count(*) FROM "DemoUser" GROUP BY kind ORDER BY kind;
SELECT id, "batchId", "guardianId" FROM "DemoUser" WHERE id = 'student-01';
SELECT count(*) AS sessions, count(*) FILTER (WHERE present) AS attended
FROM "DemoAttendance" WHERE "studentId" = 'student-01';
```

| Fixture | Fresh database |
| --- | --- |
| Users | 1 admin, 3 teachers, 30 students, 30 guardians |
| Batches | 11th, 12th and Dropper with 10 students and one teacher each |
| Coursework | 10 assignments and 100 status records across pending, submitted and completed |
| Attendance | 420 records covering December 1–14, 2026 |
| Notifications | 20 student notices |

For a shared example, `student-01` belongs to `batch-01`, links to `guardian-01` and attended 12 of 14 sessions. `teacher-01` shares that batch. Use `student-11` for a different batch. The [seed script](../backend/prisma/seed.ts) defines the examples.

## Start development

Run `pnpm db:up` at the start of the day. Open three terminals in the repository root.

1. Run `pnpm api` and check [API health](http://127.0.0.1:4000/v1/health).
2. Run `pnpm dashboard` and open the [staff dashboard](http://localhost:3000).
3. Run `pnpm mobile` and follow Expo's prompts. See [mobile setup](../frontend/mobile/README.md) for physical phones.

The dashboard uses authenticated API routes. Sign in with a provisioned staff account. The seed creates fictional records without credentials or OTPs. Keep database access in the backend. Never put the connection string in frontend configuration.

## Existing installations and troubleshooting

- **Already running PostgreSQL on 5432** — leave it running. This project uses a separate volume and database named `ambition_dev` on host port 5433.
- **Existing or incomplete configuration** — compare [.env.example](../.env.example) and [backend/.env.example](../backend/.env.example) with your local files. Complete missing settings manually. Use the same unique URL-safe local password in both files. The database user is `ambition`. Keep both files private.
- **Port occupied** — before startup, change `POSTGRES_PORT` in the root environment and the port in `backend/.env` together. Check for overriding shell variables. The local scripts require `127.0.0.1`, the explicit port and `ambition_dev`.
- **Authentication failed** — PostgreSQL initializes the password only on a new volume. Restore the original local credentials for that volume. Keep existing volumes intact.
- **Docker unavailable** — start Docker, run `docker compose ps` and retry setup. Use `pnpm check` for schema validation, type checks and the API smoke test.
