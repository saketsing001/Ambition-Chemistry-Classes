# Capacity and reliability plan

This proposal follows the [feature specification](FEATURES.md). No capacity has been measured. Confirm the largest simultaneous exam, class arrival pattern and expected file sizes before sizing production.

## Design around the exam deadline

Use 2,000 simultaneous students as a conservative rehearsal. Registered accounts drive data volume. Simultaneous actions drive peak throughput. The following are average rates within each test window, before retries or additional API calls.

| Scenario | Synthetic workload | Expected demand |
| --- | --- | --- |
| Exam opens | 2,000 starts in 30 seconds | 67 starts/s plus question downloads |
| Exam in progress | 2,000 active students saving changes every 15 seconds | 133 saves/s on average |
| Exam closes | 2,000 submissions in 10 seconds | 200 submissions/s alongside outstanding saves |
| Class arrival | 2,000 selfies of 250 KB in five minutes | 500 MB total, about 1.7 MB/s inbound |
| Notes released | 2,000 downloads of a 5 MB PDF in two minutes | 10 GB total, about 83 MB/s outbound |

## Keep operations simple

Start with one backend codebase organized by identity and access, enrollment and fees, attendance, learning materials, exams, and reporting. Give each module ownership of its writes. Both interfaces use the same versioned API. Keep provider-specific payment, messaging and storage calls behind adapters so changes do not propagate into mobile screens.

- Run stateless API instances against a transactional relational database. Bound total pooled connections across instances and workers. Paginate histories and directories. Index by actual filters such as batch and date, student and installment due date, or attempt and question. Check query plans with a full academic year's synthetic history.
- Write notification jobs alongside the business change in the same transaction. A separate worker delivers committed jobs with bounded retries and duplicate suppression. Recheck installment status before reminders. Follow section 12 of the feature specification for recipients. Limit export concurrency so reports cannot exhaust exam resources.
- Keep files in private object storage. Issue short-lived access after server authorization. Validate uploaded content, size and ownership before accepting it. Compress live selfies before upload. Confirm attendance only after server checks for location accuracy, radius, time and duplicates. Define retention before collecting photos or coordinates.
- Keep one mobile app with distinct student and guardian sessions. Check role, ownership, guardian links and batch eligibility on the server. Guardians can pay and view linked records, including published results, but cannot edit academic records or attendance. Restrict finance and exports to authorized staff.

## Recover from mobile interruptions

1. **Exams.** Spread autosaves across the interval. Send changed answers with revision numbers and retain pending changes in protected local storage scoped to the account and attempt. Show the last acknowledged save. After restart, reconcile with server revisions before retrying. Never let a stale retry overwrite a newer answer. Clear local drafts on final confirmation or logout.
2. **Submission.** Send remaining changes with the final request. Validate eligibility and deadline on server time, commit answers and close the attempt atomically. Return the same confirmation on replay, even if the response was lost at the deadline. Reject new late edits. Grade separately and withhold keys and unpublished marks. Agree on treatment of unfinished attempts before launch.
3. **Payments.** On interrupted checkout, query server status before offering another payment. Verify provider events and amounts server-side. Commit the payment, balance, applicable enrollment and receipt together, once per verified payment. Serialize competing payments for the same installment and flag excess collections for reconciliation. Audit manual entries.
4. **Attendance.** Retry a failed upload within the allowed window without duplicating the attendance record. Display a clear failure for denied permissions or an unusable location fix. Keep precise locations and photos out of logs.

## Prove capacity before release

Use isolated staging, synthetic accounts and files, and simulated providers. Exercise the scenarios above individually, then overlap exam traffic with guardian reads and an admin report. Run a full exam, synchronize retries after a network interruption and restart an API instance during submission. Repeat with 3,000 students to measure headroom.

Proposed acceptance targets for the 2,000-student run are p95 below 500 ms for ordinary API reads and saves, p95 below one second for final submission acknowledgments, and fewer than 0.1% unexpected server errors. Measure each route independently. Measure device and file transfer times separately on a low-end phone over a throttled connection.

Reconcile every acknowledged answer revision and final submission against expected state. Require zero lost acknowledged changes, duplicate receipts, duplicate attendance records or unauthorized reads. Test concurrent student and guardian payments, repeated callbacks, revoked guardian access and delayed notification jobs. Restore a backup in isolation and reconcile balances and attempts before launch.

Record instance sizes, throughput, database connection waits, slow queries, lock waits, worker backlog age and transfer volume with each run. Tune costly queries before adding database capacity. Add API instances when CPU saturates and database capacity remains available. Increase worker capacity when queue age grows. Track monthly storage, downloads, OTP volume and payment events separately from maintenance labor.
