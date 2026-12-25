# Ambition Chemistry Classes — December 31, 2026 client demo

**Target** — On Thursday, December 31, a student completes a short chemistry test on a phone. A teacher reviews and publishes the result on the web dashboard. The student reopens the app and sees the same score. The client can repeat the journey with a fresh attempt.

**Status** — Planned. The repository has no runnable app yet. The schedule assumes weekend availability and prompt decisions on the backend and staff sign-in. Reserve December 31 for presentation and feedback.

## Team assignments

The percentages estimate effort for December 25–30. Each owner implements and tests their own work. Review the split after the first integration on December 26 and move work between the three primary owners if one falls behind.

| Owner | Effort | Responsible for |
|---|---:|---|
| Alok | 30% | Expo student journey, answer recovery, device testing and mobile build |
| Yash | 30% | Shared API contracts, identity, database, attempt persistence and final submission |
| Ayush Maurya | 30% | Staff dashboard, server grading, teacher permissions and result publication |
| Kishan | 10% | Sample content review, UI checks, repeat walkthroughs and feedback notes |

Kishan has one short, independent task per day. Each primary owner can run the demo without waiting for those checks. If time runs short, the feature owner handles any blocking fix.

### Daily ownership

| Date | Alok | Yash | Ayush Maurya | Kishan |
|---|---|---|---|---|
| Dec 25 | Set up Expo and check both devices | Start API and share example requests and responses | Start dashboard and define teacher result views | Draft a five-question chemistry sample |
| Dec 26 | Connect student sign-in and test list | Verify sessions, seed the batch and test enrollment access | Connect staff sign-in and scoped batch list | Compare batch details on both screens |
| Dec 27 | Build MCQ navigation, timer and resume | Enforce attempt rules and save answer revisions | Build server grader and teacher review screen | Check question layout and answer labels |
| Dec 28 | Wire submission, pending and result screens | Finalize once and call the grader with saved answers | Publish the result and enforce visibility on reads | Check the expected 4/5 result against the preview |
| Dec 29 | Test Android and iOS recovery | Test retries, expiry and unauthorized access | Test teacher permissions and publication in the browser | Log reproducible visual issues |
| Dec 30 | Package mobile build and record backup | Prepare fresh cohorts and confirm test windows | Prepare restricted dashboard and lead two rehearsals | Time one rehearsal and note confusing steps |
| Dec 31 | Present the student journey | Monitor API and prepare the client's fresh attempt | Present teacher review and publication | Capture feedback and decisions |

**Integration handoffs** — On December 25, agree on the attempt ID, answer revision, deadline and publication state before building screens. On December 26, Ayush Maurya verifies the sample answer key and Yash seeds the fixture. Use an existing synthetic sample if the draft is unavailable. Keep keys server-side. By December 27, Yash and Ayush Maurya test the handoff from finalized answers to grading. On December 28, Alok verifies the same attempt on mobile before and after publication. Run one shared walkthrough at the end of each build day.

## What to show

Prioritize a complete academic workflow because it demonstrates both interfaces with persistent records and avoids relying on payment or SMS onboarding. Use a synthetic enrolled student, a teacher assigned to one batch and a prepared five-question MCQ test. Label the seeded enrollment and test content clearly. The attempt, server grading and publication must happen live.

Target Android and iOS with one Expo app. Check both platforms early. Use the [design guide](designs/design.md) and [mobile handoff](designs/Ambition_Developer_Handoff.md) for Home, Academics, Tests, Instructions, Examination and Results (frames 1, 2 and 9–12). The design reference is Android-focused. Verify safe areas, keyboard and navigation on iOS.

## Daily build checklist

### Friday, December 25 — Confirm scope and start the project

- [ ] Confirm the client’s demonstration device, weekend availability, dashboard and API stack, staff sign-in and OTP sandbox access. Arrange a test iPhone and Android phone.
- [ ] Start the Expo app, staff dashboard and API. Define the test, attempt and result responses. Use the [project safeguards](../.agents/SECURITY.md) for identity, access and test data.

**Done when** the phone and browser can reach the same development API. Flag device or provider blockers today.

### Saturday, December 26 — Connect the two interfaces

- [ ] Create isolated demo storage and repeatable synthetic fixtures. Prepare separate authenticated student and teacher sessions with verified sign-in. Keep OTPs and credentials out of source control and logs.
- [ ] Show the same eligible batch and scheduled test on the phone and staff dashboard. Check unauthorized access with an unrelated synthetic account.

**Done when** the correct student sees the test and the unrelated account cannot fetch it. If verified access is unavailable, flag the blocker and prepare a clearly labeled design walkthrough. Do not add a login bypass.

### Sunday, December 27 — Build the student attempt

- [ ] Implement Home → Academics → Online tests → Instructions → MCQ attempt. Add a timer based on the server deadline and a saved-answer indicator.
- [ ] Enforce eligibility, test window and attempt limits on the server. Save answer revisions and restore acknowledged answers after restart. Keep answer keys out of mobile responses.

**Done when** a student can reopen the same attempt and resume without losing acknowledged answers.

### Monday, December 28 — First working preview

- [ ] Submit once, grade on the server and show pending publication. Return the original confirmation on an identical retry. Reject late changes.
- [ ] Let the assigned teacher review and publish the score. Refresh the student result for the same attempt. Rehearse with four correct answers out of five.

**Done when** the student sees no marks before publication and sees 4/5 afterward, including after restarting. Show this preview to the client and record blockers.

### Tuesday, December 29 — Verify devices and freeze scope

- [ ] Run the complete journey on Android, iOS and a desktop browser. Test a dropped connection, repeated submission, expired test and denied access. Record device models and failures.
- [ ] Only if the core journey passes and time remains, Alok adds a guardian result view, Yash checks linked access and Ayush Maurya tests publication visibility. Verify that an unlinked account is denied and guardians cannot attempt the test. Otherwise defer this feature.

**Done when** the presenter knows which devices and features work. Freeze features by evening. If a platform remains unverified, disclose it and demonstrate on the verified device only.

### Wednesday, December 30 — Rehearse and package

- [ ] Prepare a tested internal build or documented development launch, a restricted dashboard, two fresh synthetic cohorts and test windows covering the client meeting. Keep the second cohort for the client.
- [ ] Rehearse twice using separate fixtures. Confirm the network, prepare a backup recording with synthetic data and list known limitations. Fix only issues that block the walkthrough.

**Done when** the full journey works without database edits. If live access fails, identify any recording or design walkthrough explicitly and record the missed live checks.

### Thursday, December 31 — Present and collect feedback

- [ ] Check sign-in, network, device charge, test availability and screen sharing before the meeting.
- [ ] Run the script below. Let the client try a fresh attempt. Record acceptance, requested changes, owners and the next review date.

**Done when** the client has reviewed the working features and the team has recorded outstanding decisions. Track incomplete steps separately from accepted ones.

## Five-minute presentation

| Time | Action | Evidence |
|---|---|---|
| 0–1 min | Show the demo batch on mobile and web | Matching batch, test title and window |
| 1–2 min | Answer five questions and reopen the attempt | Saved answers remain available |
| 2–3 min | Submit and refresh the student view | One submission, score still hidden |
| 3–4 min | Teacher reviews and publishes | Correct score for this attempt |
| 4–5 min | Reopen the student result | Same published score, with guardian view only if verified |

## After December 31

The [full feature specification](FEATURES.md) remains in scope for subsequent releases. Re-estimate these milestones after client feedback.

1. **Enrollment and fees.** Complete self-registration, batch selection, installment checkout and server-verified sandbox payments. Reconcile one receipt and enrollment after duplicate callbacks. Finish linked guardian access and payments.
2. **Class operations.** Add live selfie and GPS attendance, private materials, assignments, reminders and attendance alerts. Test permissions and failed uploads on both platforms.
3. **Academic and staff tools.** Add test authoring, subjective marking, progress history, manual fee adjustments, overdue follow-ups, reporting and exports.
4. **Pilot readiness.** Agree on the initial batch, review access and retention, verify live providers, restore a backup and rehearse rollback. Run the [capacity plan](CAPACITY.md) before claiming support for 2,000 concurrent students. Public store distribution requires separate scheduling.

## Review record

| Date | Decision | Evidence or blocker | Owner and follow-up |
|---|---|---|---|
| Dec 28 preview | Pending | — | Alok records integration blockers |
| Dec 30 rehearsal | Pending | — | Ayush Maurya confirms demo readiness |
| Dec 31 client review | Pending | — | Kishan records decisions and follow-up owners |
