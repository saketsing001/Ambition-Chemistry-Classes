# Priority 1 five-day roadmap

Build the first eight [features](FEATURES.md) through the API, then verify them together before implementing either frontend. See the [developer handoff](DEVELOPER_HANDOFF.md) for individual acceptance checks and frontend screen mappings. These are planned deliverables.

## Five-day build order

| Day | Alok | Ayush Maurya | Yash Gupta | Kishan |
| --- | --- | --- | --- | --- |
| Day 1 | [#3](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/3) Register students and read their own profiles | [#4](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/4) Create and edit batches, expose the catalogue, and schedule class sessions | [#5](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/5) Verify identity and establish staff and student sessions | [#6](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/6) Protect attendance and coursework files |
| Day 2 | [#7](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/7) Save pending batch selections and resume registration | [#8](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/8) Serve the student directory and enrolled rosters | [#9](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/9) Enforce guardian links and verified batch membership | [#10](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/10) Implement notification storage and authorized inbox APIs |
| Day 3 | [#11](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/11) Verify registration through roster and guardian APIs | [#12](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/12) Expose staff attendance reads and announcement commands | [#13](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/13) Record attendance and produce absence events | [#14](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/14) Publish coursework and record submissions |
| Day 4 | [#15](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/15) Student registration and batch selection | [#16](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/16) Shared UI, navigation and Home | [#17](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/17) Attendance history and check-in | [#18](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/18) Academics, materials and assignments |
| Day 5 | [#19](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/19) Profile and student journey | [#20](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/20) Progress, staff workflows and UI review | [#21](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/21) Linked guardian views and access checks | [#22](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/22) Notifications and coursework integration |

- **Day 1** — Agree on contracts and approved policies. Start identity, profile, catalogue and private storage in parallel.
- **Day 2** — Integrate verified selection, membership, directory and notifications. Test pending and enrolled records separately.
- **Day 3** — Connect attendance, coursework, announcements and their events. Replay the registration journey through HTTP.
- **Day 4** — Finish progress aggregation and verify all journeys against the merged backend. Record backend sign-off separately in #15–#18. Once the shared checks pass, start the assigned frontend work in those issues. Keep failed checks open.
- **Day 5** — Integrate the remaining assigned screens against the verified API. Ayush reviews the [design and device checks](DEVELOPER_HANDOFF.md#review-before-closing). Keep missing designs blocked until approved.

## Backend acceptance checks

Use an isolated PostgreSQL database and approved test identities. The [demo seed](DATABASE.md) supplies fictional examples only. Create separate test fixtures for the two-session scenario. Never add an authentication bypass.

1. **Alok** verifies registration and pending selection. A retry preserves one profile and selection. The directory contains the student while enrolled totals stay unchanged. A pending student cannot download a protected file.
2. **Yash** verifies an enrolled student attends one of two eligible sessions. Replay the accepted check-in and close both sessions twice. Expect one absence event for the missed session. Reject invalid evidence and unauthorized reads.
3. **Kishan** verifies two eligible assignments with one completed, one submission per intended retry and no cross-batch file access. Check assignment and announcement recipients. Each missed session reaches the student, linked guardian and admin once per recipient.
4. **Ayush** verifies 50% attendance and 50% completion for that student and period. Compare staff, student and linked guardian API responses with persisted records. Verify empty denominators and revoked access.
5. **All owners** run `pnpm check` and their feature integration tests. Attach the command, sanitized outcome, API examples and reviewer to each issue. A health check alone cannot verify a feature. Mark unverified services or simulated cases explicitly and keep affected checks open.

**Ready for frontend** means all in-scope checks above pass against the merged backend, OpenAPI reflects the tested requests and responses, and reviewers can repeat the tests. Then start the mobile and staff interfaces and verify on devices and in a browser. Deferred features below stay outside this milestone.

## Dependencies outside Priority 1

| Deferred section | What remains open in Priority 1 |
| --- | --- |
| §3 Fees and payments | §1 automatic enrollment requires server-verified payment. §6 payment history, balance and installment status, §11 fee viewing and payment, and §12 success notices to student and admin wait for the ledger. |
| §4 Installment reminders | §12 upcoming and due-date notices go to student and linked guardian. Overdue alerts also go to admin. Stop notices once settled. |
| §9 Online tests | §§6, 10 and 11 need test records and published results for history, total/attempted/missed counts, total marks, average, highest score and chapter performance. §12 new-test and published-result events follow their respective publication gates. |
| §§5 and 13 Financial dashboard and reports | Keep individual progress and batch rosters in scope. Schedule institute-wide financial summaries, analytics and exports separately. |

Use isolated synthetic enrolled records for development only. Never convert selection into enrollment through a client flag or demo shortcut. Before enrolling real new students, complete verified payments or an approved, audited manual payment workflow. Keep dependent requirements open until tested end to end.
