# Ambition Chemistry Classes — Developer handoff

**Scope:** Student Android app with guardian role in the same app. Design reference: [Ambition UI, Page 1](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=0-1). The 30 refined frames below are the canonical design references, not the 18 original imported drafts. This is a design and prototype handoff, not production software. The Phase 7 plugin must be run and its audit reviewed before prototype completion is confirmed.

## 1. Design system

Design direction: Vibrant Academic Elegance; lightweight, warm-white canvas; selective rich royal-blue feature cards, amber highlights and restrained sage/blue subject or status surfaces. Use chemistry artwork on meaningful moments, not decoration on every page. Reuse current Ambition brand mark and wordmark; welcome screen uses the brand lockup. The existing local Figma variables, styles, components and artwork are the authoritative final references. Do not substitute a different logo or flatten editable assets.

| Token | Design baseline |
| --- | --- |
| Primary royal | `#3457D5` |
| Deep blue accent | e.g. `#203BA5` (feature gradients; use actual local fills) |
| Warm white canvas | `#FAF9F6` |
| Surface | `#FFFFFF` |
| Ink | `#19243D` |
| Secondary text baseline | `#667085` (darken as needed for contrast) |
| Amber | `#F4C76B` |
| Sage surface | `#DDEFE4` |
| Lavender blue | `#E8EEFF` |
| Peach | `#FBE9DD` |
| Typography | Manrope, Medium / SemiBold / Bold; fallback system sans only where necessary |
| Reference viewport | 390 px width; typically 20 px side margins; implement responsive Android dp layouts |
| Radii | 12 px buttons, 16 px cards, 20 px heroes (use shared tokens) |
| Spacing | 4, 8, 12, 16, 20, 24, 32, 48 |
| Interactive targets | Minimum 48 × 48 dp, with no competing overlapping hit areas |

Type styles: Display 30/38 bold; Title 24/32 bold; Section 18/25 bold; Metric 32/40 bold; Body 14/21 medium; Body large 16/24 medium; Label 14/20 semibold; Caption 12/17 medium; Micro 11/15 semibold. Verify actual text sizes and contrast in Figma. Use scale-aware Android text and content wrapping. Screen heights in the design are full-content artboards, not device heights. Use safe areas, adaptive widths, scrollable content, appropriate sticky bottom navigation and IME behavior in the app.

Shared components: buttons (primary/secondary/tertiary/inverse and states), activity tiles, metric cards, rows, bottom navigation, class hero. Existing icon illustrations: hero flask, welcome laboratory (asset only; welcome now uses brand mark), physical kinetics, organic benzene, inorganic lattice. Reuse vector assets and existing component variants rather than exporting entire screens as images.

## 2. Canonical screen inventory

| # | Screen | Figma node | Group |
|---:|---|---|---|
| 1 | Home | [4:249](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=4-249) | core |
| 2 | Academics | [12:191](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=12-191) | core |
| 3 | Attendance | [12:304](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=12-304) | core |
| 4 | Academic Progress | [12:498](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=12-498) | core |
| 5 | Fees & Installments | [12:633](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=12-633) | core |
| 6 | Study materials | [34:225](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-225) | functional |
| 7 | Assignments | [34:325](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-325) | functional |
| 8 | Assignment details | [34:409](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-409) | functional |
| 9 | Online tests | [34:452](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-452) | functional |
| 10 | Test instructions | [34:527](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-527) | functional |
| 11 | MCQ examination | [34:578](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-578) | functional |
| 12 | Test results | [34:690](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-690) | functional |
| 13 | Attendance verification | [34:747](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-747) | functional |
| 14 | Installment schedule | [34:807](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-807) | functional |
| 15 | Payment checkout | [34:889](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-889) | functional |
| 16 | Payment receipt | [34:938](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-938) | functional |
| 17 | Notifications | [34:985](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-985) | functional |
| 18 | Student profile | [34:1082](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=34-1082) | functional |
| 19 | Welcome | [37:1190](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1190) | auth |
| 20 | Mobile login | [37:1238](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1238) | auth |
| 21 | OTP verification | [37:1275](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1275) | auth |
| 22 | Student registration | [37:1312](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1312) | auth |
| 23 | Choose a batch | [37:1355](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1355) | auth |
| 24 | Batch details | [37:1397](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1397) | auth |
| 25 | Choose payment plan | [37:1452](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1452) | auth |
| 26 | Enrollment checkout | [37:1499](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1499) | auth |
| 27 | Payment processing | [37:1548](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1548) | auth |
| 28 | Enrollment confirmed | [37:1581](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1581) | auth |
| 29 | Guardian home | [37:1613](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1613) | auth |
| 30 | Guardian access not linked | [37:1686](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=37-1686) | auth |

## 3. Primary flows and state model

| Journey | Intended production behavior | Prototype review |
| --- | --- | --- |
| New student | Welcome → mobile number → OTP → student profile → class and available batch → batch details → plan → checkout → payment verification → enrollment confirmed → home | Evening / installment / UPI sample, optional mock gates only. |
| Returning student | Verified phone and enrolled student account route to Home; resume pending registration or enrollment as appropriate | Start directly at Home. |
| Guardian | Verified linked phone opens guardian view; unlinked state offers help or alternate number. No separate guardian app. | Separate linked and unlinked starting frames; optional welcome shortcut to verified sample. |
| Study | Academics → chapter resources → download and offline access | Listings linked; file operations, filters and download states not simulated. |
| Assignments | Pending assignment → details → validate upload → confirm submission → history and teacher evaluation | Existing assignment details linked; upload/submit states are static. |
| Tests | Available test → instructions/acknowledgement → MCQ attempt → review → submit → results after publication | Sample question and published Test 08 shown separately. Do not link Test 09 submission to Test 08 score. |
| Attendance | Home or attendance → required verification → verified present/failed/pending → history | Static QR/GPS/selfie example; no camera/GPS access. Calendar history retained. |
| Fees | Fees → installments → gateway → verified receipt / pending / failure → updated ledger | ₹3,500 example success; mock only. Keep enrollment and installment receipts separate. |
| Notifications | Relevant alert opens matching authorized data; category filters and read/unread state | Matching alert destinations linked where verified. |
| Profile | View profile / linked guardian / settings / sign out | Sign out returns to Welcome as visual navigation only. |

The accompanying `Prototype_Routes.csv` is the planned route matrix, not proof that reactions were written. The plugin's live report is the source of truth for successful connections, skips, conflicts and flow start points. Back links use prototype history. Figma may fit long frames to a device differently from real Android scrolling.

## 4. Data, permissions and security contracts

The feature specification in the project covers both the student mobile app and an admin/teacher dashboard. The 30 screens here address the mobile app; the admin/teacher UI, reports and operational workflows are not designed in this phase. Backend access for those features still needs to be implemented.

- **Auth:** server-issued, expiring and rate-limited OTP; secure token/session storage; validate verified phone. Resolve student enrollment and guardian links server-side. Student registration includes class (11, 12, Dropper), father's name and guardian number. Avoid exposing records merely because a user enters a student's mobile number. Confirm policy for multiple linked students and roles on the same mobile.
- **Guardian:** read-only access scoped to linked student records (attendance, test results, progress, fees), plus authorized fee payment. Enforce object-level authorization server-side, including direct/deep links and API requests. No edits to attendance, submissions, academic records or test attempts. Guardian-specific detail/payment routes are not currently connected to the student-only prototype screens; they require role-aware views and navigation.
- **Batch/fees:** configured batch capacity, class, timing, start date, fee and permitted plan from admin data. Verify amounts on the server, not from the client. Use an idempotent order/ledger transaction, signed payment gateway confirmation and verified callback/webhook before enrollment or receipt creation. Support pending, success, failed/cancelled, duplicate callback and retry cases. Maintain authorized manual payments, reconciliation, overdue status and reminders. Receipt/download must use the exact transaction, not a sample receipt.
- **Attendance:** the supplied specification calls for live selfie/photo, GPS radius verification, timestamp, daily and student history, and absence notifications. QR is an additional agreed design assumption, not in the source feature list; confirm whether it is required. Use only attendance-session scope and consented location/camera access. Verify class/session time, location, student identity and duplicate marks server-side; define QR expiry if used, rejection/permission denied/offline/appeal states and retention policy. Do not store mock GPS/selfie data in production.
- **Materials & assignments:** teacher-uploaded resources scoped by batch/class; secure file access and validated uploads, download progress/retry and safe offline caching. Confirm allowed file types, size, deadlines, resubmission and evaluation rules; status transitions pending → submitted → completed/graded. Support loading, empty, overdue, upload failure and unavailable resources.
- **Tests:** teacher-controlled test availability and publication; authoritative server time, attempt identifiers, autosave/reconnect, timer, submission idempotency and marking rules. MCQ automatic checking and any subjective evaluation by teacher. Keep attempt answers/results private until publication; test data must match attempt ID.
- **Progress:** compute totals, attempted/missed tests, marks, average/highest, attendance, assignment completion, chapter performance and reports from authorized source data. Never assume the illustrative trend or score is real.
- **Notifications:** batch/individual alerts, assignments/tests/results, payment success, installment reminders before/on due date, overdue alerts, absences and admin announcements. Confirm delivery channels and recipient permissions; no unauthorized data in notification payloads. Admin follow-up/reporting belongs to the separate dashboard scope.

## 5. Sample content to replace before development or demo with real data

The existing screens contain sample Aarav/Class 12 data. Fees use ₹42,000 total, ₹31,500 paid, ₹10,500 remaining, and ₹3,500 next due. Enrollment examples use ₹10,500 initially paid, leaving ₹31,500. These are distinct illustrative points in the student journey, not one persistent account state; never merge them as actual transactions. Installment examples, dates, mock test timings/marks and calendar data must be checked with the coaching center. Confirm real batch schedule, course price, SMS OTP length/provider, payment plan rules, QR requirement and refund/cancellation policies. Replace sample data with a consistent fixture if demonstrating a continuous stateful journey. Test 09 active and Test 08 published are separate tests. No real personal or payment data should be embedded in the prototype.

## 6. Phase 6 outstanding quality findings and Phase 7 handling

The Phase 6 audit reported all 30 existing frames at 390 px with zero screen-boundary overflow candidates, but 138 approximate text-contrast flags among 824 evaluated layers. The calendar date target rebuild was skipped due to a combined arrow label. The welcome brand lockup and Academics CTA were confirmed; progress chart labels were restored to the light strip.

The Phase 7 optional pass retries the calendar only when the original 31 dates, seven columns, status mapping, card geometry and expected text are validated. It adjusts only safely identified unbound editable non-disabled labels for approximate contrast. Shared instances, text styles, variable-bound colors, uncertain backgrounds, disabled controls and conflicting reactions are protected. Review the live report. Even if flags decrease, this is not an accessibility certification. Confirm WCAG 2.2 AA text contrast (4.5:1 ordinary, 3:1 large; inactive controls excepted), appropriate icon/non-text contrast, target size and visible states on actual rendered devices. Calendar arrows/month/date actions need real state; prototype calendar cells may be static. Do not infer interactive accessibility from a boundary check.

## 7. Acceptance checklist for Figma and engineering

- Verify all 30 original refined screen IDs still exist; no duplicate primary screens or modifications to original imports. Confirm Phase 7 report totals and inspect unresolved route candidates. Confirm all new transparent hotspots sit exactly over the intended controls and do not intercept neighboring actions.
- Present the Welcome/student mock path, returning student Home, linked/unlinked guardian sample, test sample and installment payment sample. Confirm tab navigation, notification routes and back behavior. Do not treat disabled prototype gates as production-enabled controls. Do not send real SMS or payments during a design review.
- Inspect all screens at actual text size, with small and large Android widths, font scaling, keyboard, safe areas and real scroll behavior. Confirm calendar date status and weekday alignment; 48 dp targets with no overlaps. Verify text and non-text contrast, screen reader labels, focus order and state announcements.
- Test success/pending/failure and recovery for login, enrollment, payment, attendance, downloads/uploads, exams, notification routes, sign out and guardian role authorization. Use separate test accounts/fixtures and payment sandbox.
- Engineering handoff should include local assets/tokens export, final approved Figma link, verified prototype report, data/API contracts, state transitions, role authorization matrix and platform tests. The design is not a backend or admin dashboard implementation. Confirm requirements and outstanding edge-case views before production.

## 8. Source and assumptions

Based on the project's `Ambition_Chemistry_Classes_Feature_List.pdf` (3 pages), the exported Phase 3–6 reports and screenshots, and the established design system. The Phase 6 report is the basis for the accessibility findings above. Implementation suggestions in Sections 3–7 are engineering recommendations, not claims that the source specifies a particular vendor, backend architecture or policy. No implementation pricing or timeline is inferred here.
