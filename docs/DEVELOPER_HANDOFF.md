# Four-developer handoff

Use the [build order and acceptance script](PRIORITY_1_ROADMAP.md) alongside [FEATURES.md](FEATURES.md). Use these as daily targets. Carry incomplete checks forward explicitly. Each owner delivers working behavior, tests and setup notes. The reviewer runs the feature from a second account or device.

## Day 1 kickoff

| Developer | First deliverable | Decisions to bring to kickoff |
| --- | --- | --- |
| Alok | Verify the workspace on a second machine and add the mobile navigation shell | Development devices, Android and iOS builds and setup constraints |
| Ayush Maurya | Dashboard shell, staff navigation, batch form and roster using shared sample records | Confirm team availability, client dates, staff sign-in, teacher scope and who may complete homework |
| Yash Gupta | Verify the health endpoint, prepare isolated data and examples for authenticated, denied and pending states | OTP sandbox, guardian verification and sibling rules, institute time zone, class schedule, radius, accuracy, cutoff and photo retention |
| Kishan | Synthetic two-batch scenario, private upload examples and notification recipient tests | Storage approval, file types and limits, late work and resubmission rules, assignment recipients and delivery channels |

Confirm open decisions before implementing the affected policies. The [architecture guide](ARCHITECTURE.md) documents the selected stack and planned modules. Until a dependency is available, use fictional examples for component tests and keep live verification open.

## Work by owner

### Alok — foundation and mobile

- [ ] **Day 1** — Prepare navigation and registration against sample responses.
- [ ] **Day 2** — Connect verified sign-in and selection. Restore pending state after restart. Add guardian home and unlinked state, role-aware navigation and the inbox shell. Clear private cached records on account changes.
- [ ] **Day 3** — Own camera, GPS, permissions, check-in retry and attendance history. Give Kishan the navigation and shared components for coursework and inbox screens.
- [ ] **Day 4** — Connect progress, check guardian restrictions and package tested Android and iOS builds. Yash reviews session expiry and denied access.

### Ayush Maurya — admin workflows and progress

- [ ] **Day 1** — Own batch forms, administration and catalogue service, plan configuration and validation. Return batch details for mobile. Get enrolled counts from Yash's membership rules.
- [ ] **Day 2** — Build registered student search, profile and roster with pending and enrolled states. Integrate staff permissions and provide dashboard navigation to Kishan.
- [ ] **Day 3** — Build daily attendance and individual history views. Add the admin announcement composer using Kishan's delivery service.
- [ ] **Day 4** — Aggregate eligible attendance and assignment counts, add profile histories and lead the walkthrough. Alok checks mobile totals against the staff view.

### Yash Gupta — identity, enrollment controls and attendance

- [ ] **Day 1** — Define the contracts and begin approved staff sessions, single-use rate-limited OTP, student profile persistence and batch selection. Expose shared checks for assigned staff and enrolled students.
- [ ] **Day 2** — Finish sign-in and pending selection. Resolve verified guardian links and enforce read access on every resource. Provide isolated synthetic memberships. Test unlinked, revoked and cross-batch requests.
- [ ] **Day 3** — Validate private capture, location and class window on the server. Record once per student and session. Close eligible sessions once, resolve absences and send events to Kishan.
- [ ] **Day 4** — Supply eligible session counts and history. Exercise duplicate and concurrent requests. Ayush reviews authorization and roster consistency.

### Kishan — coursework, private files and notifications

- [ ] **Day 1** — Provide private upload and authorized download helpers. Validate type and size, generate storage keys on the server and separate attendance photos from coursework access.
- [ ] **Day 2** — Build notification delivery, recipient selection, inbox list and read state. Connect mobile inbox and staff absence alerts. Test with overlapping announcement audiences.
- [ ] **Day 3** — Own teacher material and assignment screens, student download and submission screens, services and review transitions. Trigger a notice when homework becomes available.
- [ ] **Day 4** — Supply assignment history and completion counts. Test interrupted uploads, unauthorized downloads and delivery retries. Yash reviews private file access.

If Kishan has only the short daily slot from the former plan, re-estimate before starting. Move teacher screens to Ayush and student coursework screens to Alok first. Keep ownership of file rules and event delivery explicit.

## Integration agreements

| Producer → consumer | Agree before coding | Failure to exercise |
| --- | --- | --- |
| Ayush ↔ Yash → Alok | Stable batch identifier, class, schedule, plan options, selection state and server-derived membership | Repeated selection never grants access or increments enrollment |
| Yash → all owners | Verified role, permitted records, session expiry and denied responses. Apply the [security rules](../.agents/SECURITY.md) on the server. | Changing an identifier or switching roles never reveals another student's data |
| Kishan → Yash and Alok | Private file reference, permitted purpose, upload status and retry behavior | A homework file cannot be used as attendance evidence |
| Yash and Ayush → Kishan | Stable event identifier, event type, source record and audience. Resolve recipients on the server. | Replaying a closure or announcement creates no duplicate inbox entries |
| Yash and Kishan → Ayush → Alok | Same student, batch and period. Proposed ratios are present / eligible closed sessions and completed / eligible assignments. Return counts with percentages. | A zero denominator displays unavailable. Submitted work stays distinct from completed work |

Use the [design guide](designs/design.md) and [mobile screen inventory](designs/Ambition_Developer_Handoff.md). Reuse frames 19–24 and 18 for onboarding and profile, 29–30 for guardians, 3 and 13 for attendance, 6–8 for coursework, 17 for notifications and 4 for progress. Frames 1–2 provide shared navigation. Reserve enrollment confirmation for verified success.

## Parallel work without conflicting edits

| Shared area | Coordinator | Rule |
| --- | --- | --- |
| Root tooling, workspace and mobile navigation | Alok | Announce dependency changes. Reconcile package manifests first and regenerate the lockfile with pnpm after merging. |
| Staff shell and routes | Ayush | Give each feature a separate folder. Agree on route names before registering them in the shell. |
| API bootstrap, OpenAPI and migrations | Yash Gupta | Review example responses with both consumers first. Merge migrations in sequence. Never edit an applied migration. |
| File access and event delivery | Kishan | Share upload and event contracts early. Keep audience resolution in one place. |

Start a short branch per change from current main. Merge the agreed contract and examples first. Build client states and server behavior in parallel. Keep changes additive for installed mobile clients. Run `pnpm check` and the affected build before requesting review from the consumer. Use the existing pull request template.

## Merge and review

At the end of each working day, run one shared scenario against the same development service. Each owner records the change, test evidence, remaining blocker and next recipient. Confirm any changed response with its consumer before merging. Keep credentials, OTPs, personal details, photos and precise coordinates out of evidence. Record live device checks separately from simulated cases.
