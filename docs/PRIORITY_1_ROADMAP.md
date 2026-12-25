# Priority 1 build order

**First milestone** — An admin creates a batch. A student registers and selects it. The admin sees the student as pending and the enrolled count stays unchanged. This proves both interfaces agree on the difference between registration and enrollment.

**First complete walkthrough** — An enrolled student checks in and submits homework. Staff see both records. A linked guardian sees progress in the same app. An absent student's family receives the correct alert.

The first eight sections of [FEATURES.md](FEATURES.md) have priority. See the [developer handoff](DEVELOPER_HANDOFF.md) for tasks and integration responsibilities. All work is planned.

## Four-day build order

Target one integrated development walkthrough. The acceptance criteria below describe the full feature backlog. Track each result as live, simulated or blocked. A simulated result stays open.

| Day | Alok | Ayush Maurya | Yash Gupta | Kishan | Integration check |
| --- | --- | --- | --- | --- | --- |
| Day 1 · Foundation, §1 and §2 | Run both clients, prepare navigation and registration form | Build staff shell, batch form and catalogue | Start API, agree on session and membership checks | Prepare two fictional batches, notification samples and upload cases | Both clients reach the API and agree on the same batch example. |
| Day 2 · §1, §2, §6 and §11 | Connect sign-in, batch selection and guardian states | Connect batch creation and registered directory | Verify sessions, persist pending selection and enforce guardian scope | Build §12 inbox and targeted delivery using the agreed audience rules | Registration appears in directory without increasing enrollment. An unrelated guardian is denied. |
| Day 3 · §12, §7 and §8 | Capture photo and location, handle denial and retry | Show roster, daily attendance and announcement composer | Validate one check-in per session and emit absence events after closure | Connect a private PDF, one homework submission and assignment notice | An enrolled fixture can submit once. Pending students cannot read the file. Retry a notice without duplication. |
| Day 4 · §10 and integration | Show progress for student and guardian, check account switching | Calculate totals, show staff profile and lead review | Check access, attendance counts and duplicate writes | Reconcile completion counts and alert recipients | Run the acceptance script. Record device coverage, failures, owner and retest steps. |

**If time runs short**, protect the registration → pending selection → staff directory flow first. Then connect one attendance session and one assignment before adding progress. If verified access is unavailable, demonstrate isolated UI states only. Never add a login bypass. Carry unfinished acceptance cases forward in the order below.

## Feature acceptance criteria

| Lead and section | Build now | Verify |
| --- | --- | --- |
| Alok · §1 Registration and login | Mobile OTP, personal details, class (11th, 12th or Dropper), father's name, guardian number, batch list, details, selection and pending status. | Expired or reused OTP fails. A returning student sees the saved selection but cannot access enrolled content. |
| Ayush · §2 Batch management | Admin creates and edits name, class, timing, start date, total fee and one-time or installment plans. Show roster and count. | An edit appears on mobile. Count enrolled students only. Reject unauthorized edits. |
| Ayush · §6 Student management | Registered directory, profile, batch, enrollment date, guardian details, chosen plan when available, attendance, homework history and individual progress. | Separate pending and enrolled records. Restrict teacher access by assignment. Show missing financial and test information as unavailable. |
| Yash Gupta · §11 Guardian access | Verify linked mobile in the student app. Show linked attendance and progress or a safe unlinked state. | Swapping student IDs fails. Revocation cuts off access. Guardians cannot change links, attendance, homework, tests or academic records. |
| Kishan · §12 Notifications | In-app inbox, admin announcements to selected students or batches, assignment notices and absence alerts. | Deduplicate overlapping audiences and retries. Recheck access when opening a notice. |
| Yash Gupta · §7 Attendance | Live selfie and GPS, server time and radius validation, daily present/absent roster, individual history and closure after class. | Test inside, boundary, outside, poor GPS, denied camera and repeated check-in. A failed capture alone never triggers absence. |
| Kishan · §8 Assignments and materials | Teacher uploads private PDF notes, materials and homework with deadlines. Enrolled students download and submit. Staff review. | Follow pending → submitted → completed. Test unauthorized downloads, invalid files, deadlines and interrupted uploads. |
| Ayush · §10 Progress | Compute attendance and assignment completion on the server. Display totals and percentages on mobile and in the admin profile. | Reconcile a hand-counted sample. Show an empty state for no eligible work or classes. Never invent scores. |

## Dependencies outside Priority 1

| Deferred section | What remains open in Priority 1 |
| --- | --- |
| §3 Fees and payments | §1 automatic enrollment requires server-verified payment. §6 payment history, balance and installment status, §11 fee viewing and payment, and §12 success notices to student and admin wait for the ledger. |
| §4 Installment reminders | §12 upcoming and due-date notices go to student and linked guardian. Overdue alerts also go to admin. Stop notices once settled. |
| §9 Online tests | §§6, 10 and 11 need test records and published results for history, total/attempted/missed counts, total marks, average, highest score and chapter performance. §12 new-test and published-result events follow their respective publication gates. |
| §§5 and 13 Financial dashboard and reports | Keep individual progress and batch rosters in scope. Schedule institute-wide financial summaries, analytics and exports separately. |

Use isolated synthetic enrolled records for development only. Never convert selection into enrollment through a client flag or demo shortcut. Before enrolling real new students, complete verified payments or an approved, audited manual payment workflow. Keep dependent requirements open until tested end to end.

## Acceptance script

1. **Ayush and Alok** run the registration milestone. Verify that a pending student cannot download a batch file. Switch to a separate synthetic cohort with two enrolled students and another unrelated batch.
2. **Kishan** posts a PDF and two assignments. One student submits one assignment. The teacher marks it complete. Retry the submission and verify one record and the intended notices.
3. **Yash Gupta** records that student's attendance for one of two eligible sessions. Retry the check-in. Close both sessions and repeat closure. Confirm one absence alert per missed session per intended recipient across student, linked guardian and admin.
4. **Alok and Ayush** compare 1/2 attended and 1/2 completed across the three authorized views. Check a student with no eligible sessions. Sign out, switch accounts and verify prior records disappear.
5. **All four** repeat on Android, iOS and a desktop browser. Record build, device, expected and observed outcome, owner and retest result. Block release on access leaks, duplicate records or inconsistent totals. Review [security checks](../.agents/README.md) and [capacity targets](CAPACITY.md) before a pilot.
