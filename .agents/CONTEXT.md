# Project & Agent Context

Read this before designing schemas, APIs, screens, or tests for Ambition Chemistry Classes.
For security and authorization rules, see [SECURITY.md](SECURITY.md).
For the exact requirement wording, see [docs/FEATURES.md](../docs/FEATURES.md).

## What this product is

Ambition Chemistry Classes is a coaching institute management platform covering student enrollment, fee/installment collection, GPS + selfie attendance, study materials/assignments, online tests, academic progress, notifications, and admin reports.

There are exactly **two interfaces**:

1. **Student Mobile App** — used by both Students and Guardians (no separate Guardian Portal).
2. **Admin / Teacher Dashboard** — used by coaching administrators and teachers.

## Current repository state

- The pnpm TypeScript workspace contains `backend/` (NestJS on Node.js, Prisma for PostgreSQL), `frontend/mobile/` (Expo and React Native) and `frontend/dashboard/` (Next.js).
- The starter clients check API health. The [demo database](../docs/DATABASE.md) has fictional records without login credentials. Verify live routes and tests before relying on a documented example.
- The [roadmap](../docs/PRIORITY_1_ROADMAP.md) defines the current delivery scope. The lifecycles below describe the full product. Batch management (medium, structured default schedule, fee plans) and `ClassSession` scheduling are in P1 under Ayush (`batches` module). Checkout, reminders, exams, financial dashboards and reports are deferred.
- For shared changes, check the [handoff](../docs/DEVELOPER_HANDOFF.md) and [proposed ownership](../docs/MODULE_OWNERSHIP.md). Coordinate contracts with the consuming developer. Keep draft decisions separate from approved behavior.

## Actors and boundaries

| Actor | Interface | Core responsibilities | Key restrictions |
| --- | --- | --- | --- |
| Unregistered / public user | Student Mobile App | Register with mobile OTP, browse available batches | Cannot read enrolled student data, payments, materials, or tests |
| Student | Student Mobile App | Self-register, choose batch, pay fees, view receipts/progress, mark attendance (live selfie + GPS), download materials, submit assignments, attempt tests | Scoped strictly to own record and enrolled batch(es) |
| Guardian | Same Student Mobile App | Log in with linked guardian mobile number; view linked student's fees, installments, attendance, results, and progress; pay fees | **No separate portal.** Cannot modify attendance, academic records, assignments, tests, or enrollment; scoped strictly to linked student(s) |
| Teacher | Admin / Teacher Dashboard | Upload notes/assignments, set deadlines, create/publish tests, evaluate subjective answers, publish results | Should not automatically get financial/admin-only privileges unless explicitly authorized |
| Admin | Admin / Teacher Dashboard | Manage batches, fee/installment plans, manual payment entries, overdue follow-ups, student directory, announcements, financial dashboard, and reports | Sensitive actions (manual payments, record edits, role/link changes) must be audited |

> The [role matrix](SECURITY.md) governs current permissions. Teachers and admins require [manual database provisioning](../docs/DATABASE.md#manual-staff-provisioning). Staff authentication and guardian link policies remain [open decisions](../docs/DATABASE_SCHEMA.md#decisions-for-the-team). Never infer broader access from a shared UI or phone number.

## Core domain lifecycles

Agents should keep these invariants consistent across backend, mobile, and dashboard code:

1. **Registration → Enrollment**
   - Student registers with personal details, class (`11th` / `12th` / `Dropper`), father's name, guardian mobile number, and OTP verification.
   - Student browses batches and chooses a payment plan (`one-time` or `installment`).
   - **Enrollment happens only after server-verified payment success** (or an explicit audited admin manual payment entry). Pending or failed payments must not enroll the student or issue a receipt.
2. **Fees & Installments**
   - Track total fees, paid fees, remaining fees, payment history, receipts, and next installment amount/due date.
   - Reminders: before due date and on due date → **student and guardian**. After due date (overdue) → **student, guardian, and admin**. Payment successful → **student and admin**.
   - Settled installments must stop generating reminders.
   - Admin maintains a separate pending/overdue list and contact follow-up status.
3. **Attendance**
   - Student marks attendance on-site with live selfie/photo + GPS coordinates + date/time.
   - Server verifies coordinates against the institute's predefined location and permitted radius.
   - Absence alerts go to **student, guardian, and admin**.
4. **Assignments & Study Materials**
   - Teachers upload PDF notes, assignments, homework, and study materials with deadlines.
   - Students in the relevant batch download materials and submit homework.
   - Valid submission statuses: `pending`, `submitted`, `completed`.
5. **Online Tests & Progress**
   - Teachers create chapter-wise or batch-wise MCQ/subjective tests with duration and start/end window.
   - MCQs are auto-graded on the server; subjective answers are graded manually by the teacher.
   - Students and guardians see **published results only**.
   - Progress aggregates: total/attempted/missed tests, total/average/highest score, previous results, attendance percentage, assignment completion, and chapter-wise performance.

## Source of truth order

When documents disagree, treat them in this order and flag/reconcile the mismatch:

1. User's explicit instruction in the current conversation.
2. [docs/FEATURES.md](../docs/FEATURES.md) (canonical detailed Hinglish specification).
3. [README.md](../README.md) (English overview and roadmap).

When changing product scope, update [docs/FEATURES.md](../docs/FEATURES.md) and [README.md](../README.md) together, and review [SECURITY.md](SECURITY.md) and [.agents/README.md](README.md) (the review checklist) if permissions or data flows change.

## Explicit non-goals

- **No separate Guardian Portal or Guardian Web App.**
- **No unverified/client-side enrollment or receipts.**
- **No guardian editing of attendance, tests, assignments, or academic records.**
- **No storing real student, guardian, or institute secrets in Git.**
