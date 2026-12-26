# Five-day developer handoff

[Review the proposed database diagram in Eraser](https://app.eraser.io/workspace/p02mNIY10dofM7ITnTZf?origin=share). Trace the tables your issue reads or writes, then confirm shared keys with the other module owner. If you cannot open Eraser, use the [diagrams in the repository](DATABASE_SCHEMA.md#how-to-read-the-diagrams).

**Phase 0 review before Day 1.** Each developer should review their [schema decisions](DATABASE_SCHEMA.md#decisions-for-the-team) and [module boundaries](MODULE_OWNERSHIP.md) against the [proposed API](API_CONTRACTS.md). Record open questions and sign-off in the [review table](DATABASE_SCHEMA.md#review-and-adoption). Follow the proposed [Git workflow](GIT_WORKFLOW.md) and [verification checklist](DEVELOPMENT_STANDARDS.md#verification-checklist) when preparing PRs.

Days 1–3 cover the backend. Start Day 4 by finishing the [backend acceptance checks](PRIORITY_1_ROADMAP.md#backend-acceptance-checks) in #15–#18. Once verified, begin the frontend tasks in those same issues. Day 5 continues with #19–#22. Day numbers are targets, and blocked work stays open.

| Day | Alok | Ayush Maurya | Yash Gupta | Kishan |
| --- | --- | --- | --- | --- |
| Day 1 | [#3](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/3) Register students and read their own profiles | [#4](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/4) Create and edit batches and expose the catalogue | [#5](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/5) Verify identity and establish staff and student sessions | [#6](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/6) Protect attendance and coursework files |
| Day 2 | [#7](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/7) Save pending batch selections and resume registration | [#8](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/8) Serve the student directory and enrolled rosters | [#9](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/9) Enforce guardian links and verified batch membership | [#10](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/10) Implement notification storage and authorized inbox APIs |
| Day 3 | [#11](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/11) Verify registration through roster and guardian APIs | [#12](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/12) Expose staff attendance reads and announcement commands | [#13](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/13) Record attendance and produce absence events | [#14](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/14) Publish coursework and record submissions |
| Day 4 | [#15](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/15) Student registration and batch selection | [#16](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/16) Shared UI, navigation and Home | [#17](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/17) Attendance history and check-in | [#18](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/18) Academics, materials and assignments |
| Day 5 | [#19](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/19) Profile and student journey | [#20](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/20) Progress, staff workflows and UI review | [#21](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/21) Linked guardian views and access checks | [#22](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/22) Notifications and coursework integration |

## Ownership and handoffs

| Owner | Owns | Coordinate with |
| --- | --- | --- |
| Alok | Verified student profile, batch selection, resumed state and student or guardian API journey tests | Consume Yash’s verified identity and Ayush’s catalogue. Keep selection separate from paid enrollment. |
| Ayush | Batch catalogue, directory, roster, staff history reads, announcement endpoint and combined progress | Use Yash’s attendance records and Kishan’s coursework counts. Delegate notification delivery to Kishan. |
| Yash | Sessions, permissions, guardian links, enrollment checks, attendance writes, closure and source counts | Provide access checks to all owners. Send absence events to Kishan. Coordinate schema changes and migration order. |
| Kishan | Private file access, teaching materials, assignment state, homework counts, notification audience and delivery | Share file references with Yash and delivery contracts with Ayush. Keep attendance media separate from coursework. |

## Start together

1. Agree on the [feature requirements](FEATURES.md), [security rules](../.agents/SECURITY.md) and [API contract](../backend/contracts/openapi.json). Confirm staff scope, guardian verification, OTP sandbox, storage, attendance cutoffs, deadlines and completion authority before implementing affected rules.
2. Agree on example success, empty, pending and denied responses before parallel work. Each owner updates their operations and tests. Yash coordinates shared models, API bootstrap and migration order. Never edit applied migrations.
3. Use short branches and consumer review. Verify the merged service daily with an isolated [local database](DATABASE.md). Demo records cannot sign in. Use approved test sessions and providers for protected workflows. Keep credentials and personal data out of evidence.

## Backend checklists for Days 1–4

### Day 1 · [#3](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/3) Register students and read their own profiles

**Owner** Alok / **Review with** Yash Gupta (@yash9359)

§1 · Agree with Yash on the verified identity from #5. Publish the request and response examples before integration.

- [ ] Validate class, personal details, father’s name and guardian number against the approved schema.
- [ ] Persist one profile per verified student and return only their own profile. Registration alone cannot grant guardian access.
- [ ] Test retries, invalid fields, unauthenticated writes and attempts to read another profile.

### Day 1 · [#4](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/4) Create and edit batches, expose the catalogue, and schedule sessions

**Owner** Ayush Maurya / **Review with** Alok (@Alok-Pandey-Coder)

§2 · Agree with Alok on structured catalogue fields (`medium`, `defaultStartTime`, `defaultEndTime`, `defaultWeekdays`, `endsOn`) for #7, Yash on staff/attendance boundaries in #5/#13, and Kishan on `SESSION_CANCELLED`/`SESSION_RESCHEDULED` outbox events in #10.

- [ ] Validate name, class, medium (`HINDI`/`ENGLISH`), structured default start/end times, teaching weekdays, start/end dates, time zone, total fee and one-time or installment plan options.
- [ ] Implement authorized admin batch writes, idempotency replay checking `grantId`, and minimal public catalogue reads requiring at least one active fee plan. Exclude private roster data.
- [ ] Implement batch scheduling directly on `ClassSession` (monthly bulk generation with weekday & holiday exclusions, extra non-overlapping sessions, staff list, reschedule, soft cancel, and student `GET /me/sessions`) with PostgreSQL overlap exclusion, closed/attendance locks, and transactional outbox events.
- [ ] Test invalid plans/schedules, concurrent bulk/overlap conflicts, teacher assignment scoping, student enrollment restrictions, revoked grants, rollback, and fresh reads. Leave charging and activation deferred.

### Day 1 · [#5](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/5) Verify identity and establish staff and student sessions

**Owner** Yash Gupta / **Review with** Ayush Maurya (@ayush3739)

§1, §11 · Provide the session contract to #3 and #4 first. Confirm staff sign-in, OTP sandbox and permission rules before connecting services.

- [ ] Implement approved OTP request and verification with expiry, single use and rate limits. Keep codes out of logs and responses.
- [ ] Derive identity and role on the server. Enforce staff scope, session expiry and revocation.
- [ ] Require a [manually provisioned staff account](DATABASE.md#manual-staff-provisioning) and active grant before issuing a dashboard session. Never create staff grants during registration or login.
- [ ] Test approved teacher and admin access, denied unassigned batches, disabled accounts, revoked grants and attempts to request a staff role through student registration.
- [ ] Test expired, replayed and invalid codes and denied staff access. Alok owns profile and selection writes.

### Day 1 · [#6](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/6) Protect attendance and coursework files

**Owner** Kishan (@kishan-7070) / **Review with** Yash Gupta (@yash9359)

§7, §8 · Agree on purpose-specific access with Yash (#5, #9) and obtain approval for file limits, retention and storage.

- [ ] Validate type and size, generate private storage keys and return opaque references.
- [ ] Authorize each read and write. Separate attendance photos from teacher materials and student submissions.
- [ ] Test interrupted uploads, wrong file purpose, unauthorized downloads and cross-batch access.

### Day 2 · [#7](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/7) Save pending batch selections and resume registration

**Owner** Alok / **Review with** Yash Gupta (@yash9359)

§1, §2 · Consume #3, #4 and #5. Agree with Yash on the authoritative membership state in #9.

- [ ] Validate the chosen batch against catalogue availability and student eligibility.
- [ ] Persist and retrieve the authenticated student’s selection after a new session. Keep selection distinct from enrollment.
- [ ] Test duplicate and invalid requests. Verify unchanged roster counts and denied access to enrolled resources.

### Day 2 · [#8](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/8) Serve the student directory and enrolled rosters

**Owner** Ayush Maurya / **Review with** Yash Gupta (@yash9359)

§2, §6 · Uses #4, #5, and the v3 schema (`Enrollment` with nullable `startsAt`). Uses an isolated `DirectoryAccess` DB check until #9 lands; uses synthetic fixtures until #3/#7 merge.

- [ ] Add scoped search, cursor pagination (`limit` 1–100, default 25) and student details with active verified guardian links and scoped enrollment history. Teachers see only `ACTIVE` enrollments in their actively assigned batches (pending, withdrawn, upcoming, expired excluded). Exclude secrets, internal verification fields, raw phone hashes/ciphertexts, and financial/test history.
- [ ] Apply status precedence (`ACTIVE > UPCOMING > PENDING > EXPIRED > WITHDRAWN > REGISTERED`) so multi-enrollment students appear once; return strictly `ACTIVE` enrollments on `/staff/batches/:id/roster` (`closedAt` does not revoke activated membership).
- [ ] Check denied cross-batch reads, empty batches, revoked teacher assignments, and counts across multiple pages. Defer financial and test history.

### Day 2 · [#9](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/9) Enforce guardian links and verified batch membership

**Owner** Yash Gupta / **Review with** Alok (@Alok-Pandey-Coder)

§1, §11 · Build on #5. Agree with Alok on #3 and #7. Publish shared access checks for #8, #10, #13 and #14.

- [ ] Resolve verified links and return a safe unlinked result. Never infer access solely from a submitted phone number.
- [ ] Check student ownership, current guardian links, staff scope and enrollment against server records.
- [ ] Test revocation, swapped IDs, guardian writes and pending access. Supply isolated synthetic enrolled fixtures without a login bypass.

### Day 2 · [#10](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/10) Implement notification storage and authorized inbox APIs

**Owner** Kishan (@kishan-7070) / **Review with** Ayush Maurya (@ayush3739)

§12 · Use #5 and #9. Provide one event and audience contract to Ayush (#12), Yash (#13) and coursework (#14).

- [ ] Resolve recipients server-side and deduplicate by source event and recipient.
- [ ] Implement an account-scoped inbox and read state. Recheck access and prevent cross-account reads or edits.
- [ ] Test overlapping audiences, retries and revoked links. Keep payment and exam events deferred.

### Day 3 · [#11](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/11) Verify registration through roster and guardian APIs

**Owner** Alok / **Review with** Yash Gupta (@yash9359)

§1, §2, §6, §11 · Run against #3–#5 and #7–#9. Report any access failures to Yash and roster mismatches to Ayush.

- [ ] Write repeatable API integration tests for verified registration, catalogue selection and session resume.
- [ ] Check that the directory lists a pending student while enrolled totals remain unchanged and protected files stay denied.
- [ ] Verify linked, unrelated and revoked scenarios using separate synthetic memberships. Record persisted state after retries.

### Day 3 · [#12](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/12) Expose staff attendance reads and announcement commands

**Owner** Ayush Maurya / **Review with** Kishan (@kishan-7070)

§6, §7, §12 · Uses #4, #5, #8, and v3 schema (`Enrollment` with nullable `startsAt`). Uses `DirectoryAccess` + `AnnouncementsAccess` until #9 lands; tests attendance reads against synthetic `Attendance` fixtures until #13 merges; writes transactional `ANNOUNCEMENT_PUBLISHED` `OutboxEvent` records for #10.

- [ ] Provide scoped batch-by-date roster (`GET /staff/batches/:id/attendance`) and individual history (`GET /students/:id/attendance`) keeping `UNMARKED` distinct from `ABSENT` and cancelled sessions separate. Never expose `evidenceId`, photos, or GPS coordinates.
- [ ] Accept admin announcements (`POST /staff/announcements`) with atomic target validation, overlapping-target deduplication, `Idempotency-Key` verifying `grantId`, `AuditEntry`, and one `ANNOUNCEMENT_PUBLISHED` `OutboxEvent` (no PII). Delegate recipient resolution and delivery to #10.
- [ ] Verify teacher scope (`ACTIVE` enrollment only), guardian/revoked-link isolation, unauthorized announcements, overlapping targets, atomic rollback, and agreement with persisted attendance.

### Day 3 · [#13](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/13) Record attendance and produce absence events

**Owner** Yash Gupta / **Review with** Ayush Maurya (@ayush3739)

§7, §12 · Use #6, #9 and #10. Supply attendance records and counts to Ayush (#12, #16). Confirm accuracy, radius and closure rules first.

- [ ] Validate student membership, capture purpose, location quality, radius and session window. Record server time.
- [ ] Enforce one accepted check-in per student and session under concurrent retries. Provide eligible and attended counts.
- [ ] Close sessions once. Emit one absence event per eligible missed session for student, linked guardian and admin. Protect photos and coordinates.

### Day 3 · [#14](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/14) Publish coursework and record submissions

**Owner** Kishan (@kishan-7070) / **Review with** Yash Gupta (@yash9359)

§8, §12 · Use private files from #6, access checks from #9 and notifications from #10. Confirm late work and completion permissions.

- [ ] Allow assigned teachers to publish private materials and assignments with deadlines. Emit one assignment notice.
- [ ] Authorize batch downloads, student submissions and staff review. Enforce pending, submitted and completed transitions.
- [ ] Expose submission history and eligible and completed counts for #16. Test deadlines, duplicate submissions, wrong batch and guardian writes.

### Day 4 · [#15](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/15) Verify student and guardian API journeys

**Owner** Alok / **Review with** Ayush Maurya (@ayush3739)

§1, §10, §11 · Extend #11 using #13, #14 and the integrated progress response from #16. Agree on expected examples before running.

- [ ] Exercise profile, attendance history, progress and permitted inbox reads using separate authenticated sessions.
- [ ] Compare corresponding student and linked guardian totals. Deny unlinked access, wrong IDs and all guardian academic writes.
- [ ] Check empty and unavailable states against the mobile reference. Resolve missing fields before implementing screens.

### Day 4 · [#16](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/16) Aggregate progress and verify the staff API journey

**Owner** Ayush Maurya / **Review with** Alok (@Alok-Pandey-Coder)

§6, §10 · Use #8, #12, #13 and #14. Share expected responses with Alok (#15) early. Collect independent evidence from #17 and #18.

- [ ] Calculate attendance and homework ratios from eligible source counts on the server. Return counts, period and unavailable states for empty denominators.
- [ ] Expose authorized individual progress and history. Keep unpublished or unavailable exam data out of aggregates.
- [ ] Verify one of two attended and one of two completed yields 50% for each. Reconcile staff reads with #15 and record remaining blockers before frontend work.

### Day 4 · [#17](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/17) Verify attendance integrity and authorization

**Owner** Yash Gupta / **Review with** Ayush Maurya (@ayush3739)

§7, §10, §11 · Exercise #5, #9, #12 and #13. Send reconciled session totals to Ayush (#16).

- [ ] Test radius boundary, poor accuracy, invalid evidence, expired sessions and wrong-batch access.
- [ ] Replay concurrent check-ins and closure after an interrupted response. Verify persisted rows and one absence event per missed session.
- [ ] Compare eligible counts with staff history. Confirm revoked access and no private media or precise coordinates in responses or logs.

### Day 4 · [#18](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/18) Verify private coursework and notification delivery

**Owner** Kishan (@kishan-7070) / **Review with** Yash Gupta (@yash9359)

§8, §10, §12 · Exercise #6, #10 and #12–#14. Send completion counts and recipient evidence to Ayush (#16).

- [ ] Test interrupted uploads, unauthorized downloads, deadline handling and replayed submissions against isolated storage.
- [ ] Reconcile eligible, submitted and completed work. Confirm submitted alone does not count as completed.
- [ ] Replay announcements, assignments and absence events. Check intended recipients only, one notice each and safe retry after failure.

## Frontend build and verification

Ayush owns shared components, tokens, route registration and visual review. Publish the route names and component interfaces before teammates start their feature branches. Match [design.md](designs/design.md), final Figma frames and the [screen inventory](designs/Ambition_Developer_Handoff.md). Ignore archived and experimental designs. Use existing components and approved assets.

Page numbers below refer to the 32-page local export `docs/designs/Ambition - Final Mobile App.pdf`, not Figma frame IDs. The local `ambition ui.fig` file and PDF are outside Git. Use the [final Figma file](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=0-1) or request approved exports from Ayush. If a web frame, mobile state or asset is missing, flag it for design approval. Do not improvise a staff layout from a phone screen.

### Day 4 · Alok · [#15](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/15) Student registration and batch selection

Mobile PDF pages 1–6.

- [ ] Connect welcome, mobile login, OTP, registration and batch list/details to #3–#5 and #7. Use Ayush’s shared components from #16.
- [ ] Verify expired OTP, validation, restart and pending selection. Never display enrollment confirmation for a pending student.

### Day 4 · Ayush · [#16](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/16) Shared UI, navigation and Home

Mobile PDF pages 11.

- [ ] Own shared tokens, assets, components, route registration and Home. Publish route names first. Keep Home, Academics, Progress, Fees and Profile in order. Wire the bell to Kishan and attendance shortcut to Yash.
- [ ] Review the five-tab layout and Home with the team. Keep Fees inactive and avoid fabricated metrics. Coordinate staff routes using approved staff references only.

### Day 4 · Yash · [#17](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/17) Attendance history and check-in

Mobile PDF pages 23–24.

- [ ] Build attendance history and live photo/GPS capture from the Home shortcut. Connect #6 and #13. Keep attendance outside the root tab bar.
- [ ] Test denied permissions, poor location, outside radius and interrupted retry. Show success only after server confirmation. No new QR requirement.

### Day 4 · Kishan · [#18](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/18) Academics, materials and assignments

Mobile PDF pages 12, 16–18.

- [ ] Own Academics and resource, assignment list and detail screens. Use #6 and #14 for authorized downloads, deadlines and homework submission.
- [ ] Verify pending, submitted and completed states, interrupted upload recovery and denied access. Keep online exams deferred.

### Day 5 · Alok · [#19](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/19) Profile and student journey

Mobile PDF pages 1–6, 11, 15.

- [ ] Connect Profile to #3 and session handling to #5. Integrate sign-out and pending-state recovery with #15 and Home in #16.
- [ ] Replay registration through selection. Switch accounts and confirm cached data clears. Check pending accounts cannot open enrolled content through a direct link.

### Day 5 · Ayush · [#20](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/20) Progress, staff workflows and UI review

Mobile PDF pages 11, 13.

- [ ] Connect Progress to #16. Lead the staff batch, directory, roster, announcements and progress integration using #4, #8, #12 and #16 only where approved web designs exist. Coordinate teacher routes with Kishan.
- [ ] Compare the 50% attendance and completion example across approved views. Review all owners’ screenshots and navigation. Record missing staff frames as blocked.

### Day 5 · Yash · [#21](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/21) Linked guardian views and access checks

Mobile PDF pages 29–32.

- [ ] Connect linked and unlinked guardian states, attendance history and progress to #9, #13 and #16. Reuse #17 history and Ayush’s progress components. Keep guardian navigation separate within the same app.
- [ ] Test revoked access, account switching and direct links. No academic writes, student actions or payment flow.

### Day 5 · Kishan · [#22](https://github.com/saketsing001/Ambition-Chemistry-Classes/issues/22) Notifications and coursework integration

Mobile PDF pages 14, 16–18.

- [ ] Connect the Home bell to the inbox, read state and authorized destinations using #10 and #18. Integrate teacher uploads and review with #14 only where approved staff frames exist.
- [ ] Verify audience isolation, retries and one notice per intended recipient. Check homework status refresh after teacher review. Flag missing staff frames.

## Review before closing

- Keep the student tabs in the approved order. Attendance opens from Home. Keep payment pages 7–10 and 25–28 and exam pages 19–22 outside P1. Never show mock payments or exam scores as real data.
- Verify real API reads and writes, authorization failures, account changes and retry behavior. Compare sanitized screenshots with approved frames at 390 width and narrower sizes. Check safe areas, accessibility, loading, empty and error states.
- Record the build, platform, verified flows and remaining gaps. Keep failed or missing-design work open. Backend sign-off is recorded separately from UI completion on Day 4 issues.
