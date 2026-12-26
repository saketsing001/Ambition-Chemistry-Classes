# Ambition Chemistry Classes 🎓

A comprehensive Coaching Management Platform designed to simplify and digitize coaching institute operations. The platform consists of a **Student Mobile Application** and an **Admin/Teacher Dashboard**, providing a centralized system for student enrollment, fee collection, attendance tracking, assignments, online examinations, and academic progress monitoring.

## 🚀 Project Overview

Ambition Chemistry Classes aims to replace manual coaching management processes with an automated digital platform.

Students can register, select batches, pay fees, access study materials, submit assignments, attempt online tests, and track their academic performance.

Teachers and administrators can manage students, batches, payments, attendance, examinations, and financial reports through a dedicated dashboard.

Guardians can access their linked student's information through the same Student App without requiring a separate application or portal.

## ✨ Features

The [complete feature list](docs/FEATURES.md) preserves the original Hinglish requirements, including notification recipients and the responsibilities of each interface. The English overview follows below.

### Priority 1 · First eight features

#### 1. Student Registration & Authentication
- Student self-registration.
- Mobile number OTP verification.
- Staff sign-in requires a [manually provisioned teacher or admin account](docs/DATABASE.md#manual-staff-provisioning). The dashboard has no staff sign-up.
- Student profile management.
- Class selection (11th, 12th, Dropper).
- Father's name and guardian mobile number.
- Browse available batches and their details.
- Select a batch and enroll after successful payment.

#### 2. Batch Management
- Create, update, and manage batches (morning and evening batches are separate batches, even for the same class level).
- Configure batch name, class, medium (`HINDI` / `ENGLISH`), default class times, teaching weekdays, starting date, optional ending date, and fees.
- Admins can search for teachers by name and select multiple teachers when creating a batch. Review the class dates and skip holidays before saving. Classes default to the selected weekdays across the batch dates, up to 366 days at once. An open-ended batch defaults to the end of the starting month. Adjust either date to schedule a shorter period.
- Configure one-time and installment payment plans.
- Generate class schedules (`ClassSession`) by date range, weekdays, and excluded holidays; add non-overlapping extra sessions; and reschedule or cancel individual sessions without deleting history.
- View batch-wise enrolled students and student enrollment counts.

#### 6. Student Management
- Complete registered student directory.
- Individual student profiles.
- Batch and enrollment information.
- Guardian details.
- Payment history and installment status.
- Attendance history.
- Test performance and assignment submissions.
- Complete student progress reports.

#### 11. Guardian Access
- Guardian mobile number linked to the student's account.
- Guardian login through the same Student App.
- View linked student's fee details.
- View installment status and payment history.
- View attendance records.
- View test results and academic progress.
- Guardians can pay student fees.
- Guardians cannot modify student academic records or attendance.

**Note:** No separate Guardian Portal will be developed.

#### 12. Notification Management
- New assignment and test notifications.
- Published result notifications.
- Upcoming installment reminders (student and guardian).
- Overdue payment alerts (student, guardian, and admin).
- Successful payment notifications (student and admin).
- Student absence notifications (student, guardian, and admin).
- Admin announcements for selected students or batches.

#### 7. GPS-Based Attendance Management
- Students mark attendance through the mobile app.
- Live selfie/photo capture.
- GPS location capture.
- Location verification against the coaching institute's predefined location and permitted radius.
- Automatic date and time recording.
- Daily present/absent records.
- Student-wise attendance history.
- Absence notifications to students, guardians, and administrators.

#### 8. Assignment & Study Material Management
- Teachers upload PDF notes and study materials.
- Upload assignments and homework.
- Set assignment deadlines.
- Students download learning materials.
- Online homework submission.
- Submission status tracking:
  - Pending
  - Submitted
  - Completed

#### 10. Student Progress Tracking
- Total, attempted, and missed tests.
- Total marks and average score.
- Highest test score.
- Previous test results.
- Attendance percentage.
- Assignment completion status.
- Chapter-wise performance.
- Overall academic progress.
- Individual student performance reports.

### Later · Remaining five features

#### 3. Fee & Payment Management
- Online UPI/payment gateway integration.
- One-time and installment payment options.
- Automatic payment receipts.
- Complete payment history.
- Track total fees, paid fees, and remaining fees.
- Display upcoming installment amounts and due dates.
- Admin manual payment entry and updates.

#### 4. Automated Installment Reminder System
- Automatic reminders before installment due dates and on due dates (student and guardian).
- Overdue payment alerts after due dates (student, guardian, and admin).
- Separate pending and overdue student lists.
- Admin follow-up and contact status tracking.

#### 5. Admin Financial Dashboard
- Total registered students.
- Total expected fees and collected fees.
- Remaining fee collection.
- Today's and monthly collections.
- Total overdue amount.
- Upcoming installments.
- One-time, installment, and fully paid student counts.
- Batch-wise fee collection reports.

#### 9. Online Test Management
- Teachers create and publish online tests.
- MCQ-based examinations.
- Test duration configuration.
- Start and end date configuration.
- Chapter-wise and batch-wise tests.
- Students attempt tests through the application.
- Automatic MCQ evaluation.
- Teacher evaluation of subjective answers.
- Publish test marks and results.

#### 13. Admin Reports & Analytics
- Total student reports.
- Batch-wise student reports.
- Monthly fee collection reports.
- Remaining fee reports.
- Overdue installment reports.
- One-time vs installment payment reports.
- Attendance reports.
- Test performance reports.
- Student-wise academic progress reports.

## Repository setup

See the [Issue #13 attendance guide](docs/ISSUE_13_ATTENDANCE_HANDOFF.md) for check-in, policy configuration, closure and integration tests.

See the [guardian and batch access guide](docs/ISSUE_9_ACCESS_HANDOFF.md) for Issue #9 API examples and integration tests.

For a complete login walkthrough, see the [Issue #5 authentication guide](docs/ISSUE_5_AUTH_HANDOFF.md). It covers local OTP setup, API examples, design patterns, function descriptions and test results.

The workspace contains a NestJS API with [OTP and session routes](backend/README.md), a Next.js dashboard starter and an Expo mobile starter. Both clients check API reachability. The clients do not yet implement login.

Use Node.js 24.13+ within the 24.x line and pnpm 10.34.10. If pnpm is unavailable, substitute `npx --yes pnpm@10.34.10` for `pnpm` in the commands below.

1. Run `pnpm install --frozen-lockfile` from the root.
2. Run `pnpm check` to validate Prisma, generate its client, type-check all three projects and run the API smoke test. Use `pnpm build` for the API and dashboard builds.
3. Run `pnpm api`, `pnpm dashboard` and `pnpm mobile` in separate terminals. Check [API health](http://127.0.0.1:4000/v1/health) and [dashboard](http://localhost:3000). For a physical phone, set EXPO_PUBLIC_API_URL in frontend/mobile/.env to a reachable development URL ending in /v1. Android emulators typically use 10.0.2.2 for the host.
4. With Docker running, use `pnpm db:setup` to create local configuration, start PostgreSQL, apply migrations and seed fictional records. See [database setup](docs/DATABASE.md) for verification, existing installations and daily commands. API health works independently of PostgreSQL.

See [backend](backend/README.md) and [frontend](frontend/README.md) for configuration and ownership.

- Read the [feature specification](docs/FEATURES.md) before changing product scope.
- Follow [AGENTS.md](AGENTS.md) for agent-assisted work.
- Review [.agents/CONTEXT.md](.agents/CONTEXT.md) for project context, [.agents/SECURITY.md](.agents/SECURITY.md) for security and privacy guardrails, and [.agents/README.md](.agents/README.md) for the pre-handoff checklist.
- Keep secrets in local environment files. Use placeholder values in any shared `.env.example`.

## 🏗️ Application Architecture

See the [capacity and reliability plan](docs/CAPACITY.md) for proposed peak workloads, mobile recovery behavior, and release checks.

The platform will have two primary interfaces:

| Student Mobile App | Admin / Teacher Dashboard |
|---|---|
| Student Registration & Login | Financial Dashboard |
| Guardian Access | Student Management |
| Batch Enrollment | Batch Management |
| Fees & Installments | Fee Management |
| Attendance | Attendance Management |
| Assignments & Study Materials | Assignment Management |
| Online Tests | Test Management |
| Results & Progress | Academic Progress |
| Notifications | Reports & Analytics |

## 🔐 Security & Data Privacy

- Role-based access control.
- Secure authentication and authorization.
- OTP-based mobile verification.
- Secure payment verification.
- Server-side payment status validation.
- Protected student and guardian information.
- Guardian access restricted to linked student records.
- Attendance location verification.
- Secure APIs and database access.

## 🛠️ Technology Stack

Read the [architecture and tech stack guide](docs/ARCHITECTURE.md) for tool choices, module ownership, API examples and the first integration checklist.

The student and guardian app will share a TypeScript codebase across Android and iOS. Expo provides camera and location modules for attendance and a hosted iOS build option for development from Windows. Use development builds to test native integrations on both platforms. Verify the selected payment SDK's checkout and return flow on physical devices before committing to a gateway.

- **Mobile Application:** React Native with Expo and TypeScript (Android and iOS)
- **Admin Dashboard:** Next.js with TypeScript
- **Backend:** NestJS on Node.js
- **Database:** PostgreSQL with Prisma
- **Authentication:** Mobile OTP with revocable opaque sessions
- **Payment Gateway:** [To be decided]
- **Notifications:** [To be decided]
- **File Storage:** [To be decided]
- **Location Services:** GPS / Location APIs

## 📂 Project Structure

The two clients share a single API. See [architecture](docs/ARCHITECTURE.md) for module boundaries.

- **frontend/mobile/** — student and linked guardian app
- **frontend/dashboard/** — admin and teacher dashboard
- **backend/** — shared API and business rules
- **docs/** — specifications, designs and delivery plan
- **.agents/skills/** — project-specific guidance

| Project skill | Use for |
|---|---|
| [ambition-mobile](.agents/skills/ambition-mobile/SKILL.md) | Expo navigation, account switching, permissions and recovery |
| [ambition-dashboard](.agents/skills/ambition-dashboard/SKILL.md) | Next.js staff views, scoped directories, attendance and progress |
| [ambition-backend](.agents/skills/ambition-backend/SKILL.md) | NestJS contracts, Prisma models, authorization and transactional writes |
| [ambition-load-testing](.agents/skills/ambition-load-testing/SKILL.md) | Capacity experiments, throughput and reconciliation under load |

## 🗺️ Development Roadmap

**Phase 0 · Proposed for team review.** Start with the [database diagrams and decisions](docs/DATABASE_SCHEMA.md). Review the [API contracts](docs/API_CONTRACTS.md), [module ownership](docs/MODULE_OWNERSHIP.md), [Git workflow](docs/GIT_WORKFLOW.md) and [development standards](docs/DEVELOPMENT_STANDARDS.md). The [active schema](backend/prisma/schema.prisma) includes Priority 1 tables alongside isolated demo records. Feature APIs and policy decisions remain pending.

Start with the [Priority 1 build order](docs/PRIORITY_1_ROADMAP.md) and [four-developer handoff](docs/DEVELOPER_HANDOFF.md). Days 1–3 focus on the backend. Finish verification on Day 4 before starting the approved frontend screens. Continue integration and visual checks on Day 5. Implement registration and batch APIs together, then student and guardian access. Connect attendance and assignments to notifications and progress. Payment and exam integrations follow separately. See the [full ordered feature list](docs/FEATURES.md) for all thirteen areas.

## 🎯 Project Goal

To build a complete digital coaching management ecosystem that reduces administrative workload, automates fee collection and attendance tracking, improves communication between students, guardians, and teachers, and provides transparent academic progress monitoring.

---

**Project:** Ambition Chemistry Classes  
**Category:** Education Technology / Coaching Management System  
**Status:** Under Development
