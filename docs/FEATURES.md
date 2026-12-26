# Ambition Chemistry Classes - Complete App Feature List

## Project Overview

A coaching management platform with two interfaces. These are a Student Mobile App (also used by guardians through the linked student's account) and an Admin/Teacher Dashboard.

Sections follow build order. Original feature numbers stay fixed for cross-references. See the [build order](PRIORITY_1_ROADMAP.md) and [developer handoff](DEVELOPER_HANDOFF.md).

## Priority 1 · First eight features

### 1. Student Registration & Login

- Student khud app install karke register kar sake.
- Mobile number OTP verification.
- Only pre-authorized teachers and admins can sign in to the dashboard. An authorized operator must manually add the account and staff role to the database before first sign-in. Public registration cannot grant staff roles.
- Personal details, class (11th / 12th / Dropper), father's name aur guardian mobile number.
- Available batches aur unki details dekh sake.
- Student khud batch select kare.
- Payment successful hone par automatic batch enrollment.

### 2. Batch Management

- Admin naye batches create aur manage kar sake.
- Batch name, class, medium (`HINDI` / `ENGLISH`), default class start/end time, teaching weekdays, starting date, optional ending date aur total fees set kar sake.
- Dashboard par batch banate waqt admin naam se teachers search aur select kar sake. Selected weekdays par batch ki start se end date tak classes automatically ban sakein, ek baar mein 366 din tak. Open-ended batch ke liye default end date us month ka last day ho. Admin dono dates badal sake aur preview mein holidays skip kar sake. Batch, teacher assignments aur classes ek saath save hon.
- Morning aur evening batches alag batches honge; multiple teachers ek batch handle kar sake aur students batch mein enroll honge.
- Assigned teachers ya admin date range, weekdays aur holiday exclusions ke saath class schedule (`ClassSession`) generate kar saken, non-overlapping extra classes add kar saken, aur individual classes reschedule ya cancel kar saken.
- One-time payment aur installment plans configure kar sake.
- Batch-wise enrolled students ki list aur student count dekh sake.

### 6. Student Management

- All registered students ki list aur complete student profile.
- Batch, enrollment date, payment plan aur guardian details.
- Payment history, remaining fees aur installment status.
- Attendance history, test performance aur assignment submission history.
- Har student ki complete progress report.

### 11. Guardian Access (No Separate Guardian Portal)

- Guardian ka mobile number student ke account se link hoga.
- Guardian same Student App mein apne linked mobile number se login kar sake.
- Guardian ko linked student ka fees, installment, attendance, test result aur progress data dikhe.
- Guardian student ki fees pay kar sake.
- Guardian student ke academic records ya attendance ko modify na kar sake.

### 12. Notification Management

- New assignment/test aur published result notifications.
- Upcoming installment reminders student aur guardian ko.
- Overdue installment alerts student, guardian aur admin ko.
- Payment successful notification student aur admin ko.
- Student absent notification student, guardian aur admin ko.
- Admin selected students/batches ko announcements bhej sake.

### 7. Attendance Management

- Student coaching pahunchkar app se attendance mark kare.
- Live selfie/photo capture ke saath GPS location capture.
- Coaching ki predefined location/radius ke against location verification.
- Attendance ke saath date aur time save ho.
- Daily present/absent list aur student-wise attendance history.
- Absent student ki information student, guardian aur admin ko notify ho.

### 8. Assignment & Study Material Management

- Teacher PDF notes, assignments, homework aur study material upload kar sake.
- Assignment ki last date/deadline set kar sake.
- Students materials download kar saken aur homework submit kar saken.
- Submission status mein pending, submitted aur completed hain.

### 10. Student Progress Tracking

- Total tests, attempted tests aur missed tests.
- Total marks, average score, highest score aur previous test results.
- Attendance percentage aur assignment completion.
- Chapter-wise performance aur overall academic progress.
- Admin kisi bhi student ki individual performance dekh sake.

## Later · Remaining five features

### 3. Fee & Payment Management

- Batch select karte waqt student one-time payment ya installment plan choose kar sake.
- Online UPI/payment gateway support.
- Payment history aur automatic receipt.
- Total fees, paid fees, remaining fees aur next installment amount/due date.
- Admin ke liye manual payment entry/update ka option.

### 4. Automatic Installment Reminder System

- Installment due date se pehle aur due date par automatic reminders.
- Due date cross hone par overdue alert.
- Overdue notification student, linked guardian aur admin ko.
- Admin ke liye pending/overdue students ki separate list.
- Admin overdue student ko contact/call karne ke liye follow-up status maintain kar sake.

### 5. Admin Financial Dashboard

- Total students, total expected fees, total collection aur remaining fees.
- Aaj ka collection aur monthly collection.
- Total overdue amount aur upcoming installments.
- One-time payment students, installment students aur fully paid students ki count.
- Pending payment students aur batch-wise collection report.

### 9. Online Test Management

- Teacher online tests create aur publish kar sake.
- MCQ-based tests, duration, start/end date aur chapter-wise/batch-wise tests.
- Students app se tests attempt kar saken.
- MCQ automatic checking. Subjective answers teacher evaluate kar sake.
- Teacher marks/results publish kar sake.

### 13. Admin Reports & Analytics

- Total student aur batch-wise student reports.
- Monthly fee collection, remaining fees aur overdue installment reports.
- One-time vs installment payment reports.
- Attendance reports aur test performance reports.
- Student-wise academic progress reports.

## Final Application Structure

| Student Mobile App | Admin / Teacher Dashboard |
| --- | --- |
| Student registration & login | Financial dashboard |
| Guardian login through linked student account | Student management |
| Batch enrollment | Batch management |
| Fees & installments | Fee & installment management |
| Attendance | Attendance management |
| Assignments & tests | Assignment & test management |
| Results & progress | Academic progress |
| Notifications | Notifications & reports |

## Project Scope Note

Guardian ke liye separate portal nahi hoga. Guardian same Student App se linked student account access karega. Final implementation mein role-based access, secure payment verification aur student data privacy maintain ki jayegi.
