# Ambition Chemistry Classes 🎓

A comprehensive Coaching Management Platform designed to simplify and digitize coaching institute operations. The platform consists of a **Student Mobile Application** and an **Admin/Teacher Dashboard**, providing a centralized system for student enrollment, fee collection, attendance tracking, assignments, online examinations, and academic progress monitoring.

## 🚀 Project Overview

Ambition Chemistry Classes aims to replace manual coaching management processes with an automated digital platform.

Students can register, select batches, pay fees, access study materials, submit assignments, attempt online tests, and track their academic performance.

Teachers and administrators can manage students, batches, payments, attendance, examinations, and financial reports through a dedicated dashboard.

Guardians can access their linked student's information through the same Student App without requiring a separate application or portal.

## ✨ Features

The [complete feature list](docs/FEATURES.md) preserves the original Hinglish requirements, including notification recipients and the responsibilities of each interface. The English overview follows below.

### 1. Student Registration & Authentication
- Student self-registration.
- Mobile number OTP verification.
- Student profile management.
- Class selection (11th, 12th, Dropper).
- Father's name and guardian mobile number.
- Browse available batches and their details.
- Select a batch and enroll after successful payment.

### 2. Batch Management
- Create, update, and manage batches.
- Configure batch name, class, timing, starting date, and fees.
- Configure one-time and installment payment plans.
- View batch-wise enrolled students.
- Track student enrollment counts.

### 3. Fee & Payment Management
- Online UPI/payment gateway integration.
- One-time and installment payment options.
- Automatic payment receipts.
- Complete payment history.
- Track total fees, paid fees, and remaining fees.
- Display upcoming installment amounts and due dates.
- Admin manual payment entry and updates.

### 4. Automated Installment Reminder System
- Automatic reminders before installment due dates and on due dates (student and guardian).
- Overdue payment alerts after due dates (student, guardian, and admin).
- Separate pending and overdue student lists.
- Admin follow-up and contact status tracking.

### 5. Admin Financial Dashboard
- Total registered students.
- Total expected fees and collected fees.
- Remaining fee collection.
- Today's and monthly collections.
- Total overdue amount.
- Upcoming installments.
- One-time, installment, and fully paid student counts.
- Batch-wise fee collection reports.

### 6. Student Management
- Complete registered student directory.
- Individual student profiles.
- Batch and enrollment information.
- Guardian details.
- Payment history and installment status.
- Attendance history.
- Test performance and assignment submissions.
- Complete student progress reports.

### 7. GPS-Based Attendance Management
- Students mark attendance through the mobile app.
- Live selfie/photo capture.
- GPS location capture.
- Location verification against the coaching institute's predefined location and permitted radius.
- Automatic date and time recording.
- Daily present/absent records.
- Student-wise attendance history.
- Absence notifications to students, guardians, and administrators.

### 8. Assignment & Study Material Management
- Teachers upload PDF notes and study materials.
- Upload assignments and homework.
- Set assignment deadlines.
- Students download learning materials.
- Online homework submission.
- Submission status tracking:
  - Pending
  - Submitted
  - Completed

### 9. Online Test Management
- Teachers create and publish online tests.
- MCQ-based examinations.
- Test duration configuration.
- Start and end date configuration.
- Chapter-wise and batch-wise tests.
- Students attempt tests through the application.
- Automatic MCQ evaluation.
- Teacher evaluation of subjective answers.
- Publish test marks and results.

### 10. Student Progress Tracking
- Total, attempted, and missed tests.
- Total marks and average score.
- Highest test score.
- Previous test results.
- Attendance percentage.
- Assignment completion status.
- Chapter-wise performance.
- Overall academic progress.
- Individual student performance reports.

### 11. Guardian Access
- Guardian mobile number linked to the student's account.
- Guardian login through the same Student App.
- View linked student's fee details.
- View installment status and payment history.
- View attendance records.
- View test results and academic progress.
- Guardians can pay student fees.
- Guardians cannot modify student academic records or attendance.

**Note:** No separate Guardian Portal will be developed.

### 12. Notification Management
- New assignment and test notifications.
- Published result notifications.
- Upcoming installment reminders (student and guardian).
- Overdue payment alerts (student, guardian, and admin).
- Successful payment notifications (student and admin).
- Student absence notifications (student, guardian, and admin).
- Admin announcements for selected students or batches.

### 13. Admin Reports & Analytics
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

This repository currently contains planning documents. There are no application dependencies, build commands or test suites yet.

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

- **Mobile Application:** React Native with Expo and TypeScript (Android and iOS, planned)
- **Admin Dashboard:** Next.js with TypeScript (proposed)
- **Backend:** NestJS on Node.js (proposed)
- **Database:** PostgreSQL with Prisma (proposed)
- **Authentication:** Mobile OTP / JWT
- **Payment Gateway:** [To be decided]
- **Notifications:** [To be decided]
- **File Storage:** [To be decided]
- **Location Services:** GPS / Location APIs

## 📂 Project Structure

The four project skills are available under `.agents/skills/`. The application directories below are proposed. Only create shared packages when multiple applications use them.

```text
ambition-chemistry-classes/
├── .agents/skills/
│   ├── ambition-mobile/
│   ├── ambition-dashboard/
│   ├── ambition-backend/
│   └── ambition-load-testing/
├── apps/
│   ├── mobile/             # Expo student and guardian app
│   ├── dashboard/          # Admin and teacher web app
│   └── api/                # Domain modules and background jobs
├── packages/
│   └── contracts/          # Shared API types and validation
├── tests/
│   └── load/               # Synthetic capacity scenarios
└── docs/
```

| Project skill | Use for |
|---|---|
| [ambition-mobile](.agents/skills/ambition-mobile/SKILL.md) | Device permissions, role switching and interrupted exam or payment flows |
| [ambition-dashboard](.agents/skills/ambition-dashboard/SKILL.md) | Staff permissions, directories, grading and financial reports |
| [ambition-backend](.agents/skills/ambition-backend/SKILL.md) | API contracts, concurrent writes, payment retries and notification jobs |
| [ambition-load-testing](.agents/skills/ambition-load-testing/SKILL.md) | Peak workloads, recovery scenarios and data reconciliation |

The proposed TypeScript stack pairs Next.js for the dashboard with NestJS and PostgreSQL for the API. These choices remain open until confirmed.

## 🗺️ Development Roadmap

Start with the [client demo and MVP roadmap](docs/MVP_ROADMAP.md). It targets a December 28 preview and a December 31, 2026 client demo of the student test and teacher publication workflow. The checklist below covers the full product.

- [ ] Project setup and architecture.
- [ ] Database design and backend API development.
- [ ] Student registration and authentication.
- [ ] Admin and teacher authentication.
- [ ] Batch management.
- [ ] Student enrollment.
- [ ] Fee and payment integration.
- [ ] Installment reminder automation.
- [ ] Admin financial dashboard.
- [ ] Student management.
- [ ] GPS-based attendance.
- [ ] Assignment and study material management.
- [ ] Online test system.
- [ ] Student progress tracking.
- [ ] Guardian access.
- [ ] Notification system.
- [ ] Reports and analytics.
- [ ] Security testing and deployment.

## 🎯 Project Goal

To build a complete digital coaching management ecosystem that reduces administrative workload, automates fee collection and attendance tracking, improves communication between students, guardians, and teachers, and provides transparent academic progress monitoring.

---

**Project:** Ambition Chemistry Classes  
**Category:** Education Technology / Coaching Management System  
**Status:** Under Development

