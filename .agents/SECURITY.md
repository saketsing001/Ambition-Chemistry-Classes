# Security, Privacy & Agent Guardrails

These rules are **mandatory** for all code, config, tests, migrations, and docs in Ambition Chemistry Classes.
If a task conflicts with a rule below, stop and ask the user before proceeding.

For product roles and lifecycles, see [CONTEXT.md](CONTEXT.md) and [docs/FEATURES.md](../docs/FEATURES.md).

## 1. Hard stops (never do these)

- **Never hardcode** API keys, OTP provider tokens, JWT/session secrets, database credentials, payment gateway secrets, webhook signing secrets, or admin passwords in source code, scripts, or docs.
- **Never add backdoors or dev shortcuts** that survive into shared/production paths (e.g. static/magic OTPs, `skipAuth`, hardcoded admin accounts, disabled webhook signature checks, `allowAll` CORS).
- **Never trust client-supplied security fields:** role, `studentId` / `userId`, `guardianId`, `batchId` membership, fee/installment amounts, payment status, receipt numbers, enrollment state, test scores, or attendance pass/fail. Derive identity and enforce rules on the server.
- **Never commit, log, or paste real PII or sensitive artifacts:** OTP codes, mobile numbers, student/guardian profiles, father's names, selfie/attendance photos, homework files, payment receipts, precise GPS coordinates, database dumps, or `.env` files.
- **Never expose private files publicly:** attendance selfies, homework submissions, fee receipts, and paid/batch-only study materials must not sit in public-read buckets or guessable URLs.
- **Never weaken security to fix a bug or make a test pass:** do not disable TLS verification, auth middleware, RBAC checks, rate limits, CSRF/webhook verification, input validation, or database security rules.
- **Never run destructive actions without explicit user confirmation:** dropping tables/collections, wiping storage, force-pushing, rewriting Git history, or deleting unrelated user changes.

## 2. Authorization & Role-Based Access Control (RBAC)

Enforce authorization **on every server endpoint and storage/file access** — hiding buttons in the mobile app or dashboard is not security.

| Resource / Action | Public | Student | Guardian (linked) | Teacher | Admin |
| --- | --- | --- | --- | --- | --- |
| Browse public batch catalog | Read | Read | Read | Read | Read / Write |
| Register via OTP | Create | — | — | — | — |
| Own / linked student profile | — | Read (limited edit) | Read | Read (assigned scope) | Read / Write |
| Guardian mobile link | — | Read (change requires verification) | Read | Read | Write (audited) |
| Batch enrollment | — | Initiate (server-verified pay) | Pay for linked student | Read | Read / Write (audited) |
| Fees, installments, receipts | — | Read / Pay own | Read / Pay linked | No (unless granted) | Read / Manual entry (audited) |
| Overdue follow-up notes | — | No | No | No (unless granted) | Read / Write |
| Attendance mark (selfie + GPS) | — | Create own | **Deny** | Read / Daily list | Read / Override (audited) |
| Study materials & assignments | — | Read / Submit (enrolled batch) | Read (linked progress) | Create / Manage | Read / Manage |
| Online tests (questions) | — | Attempt within window (enrolled batch) | **Deny attempt** | Create / Manage | Read / Manage |
| Test answer keys & unpublished marks | — | **Deny** | **Deny** | Read / Write | Read / Write |
| Published results & progress | — | Read own | Read linked | Read / Evaluate | Read |
| Announcements / notifications | — | Read own | Read linked | Send (scoped, if granted) | Send / Manage |
| Financial dashboard & reports | — | **Deny** | **Deny** | **Deny** (unless granted) | Read / Export (audited) |

### Key IDOR & tenant rules

- Always verify the authenticated actor **owns** or is **explicitly linked to** the target `studentId` on the server (e.g., `GET /students/:id/fees` must reject another student's ID with `403`/`404`).
- Treat **Guardian** and **Student** as distinct session roles even though both use the Student Mobile App. A guardian logging in with a linked phone number must **not** receive student write permissions (cannot mark attendance, submit assignments, or attempt tests).
- Check **batch membership** on every material download, assignment submission, test fetch, and test submission.
- Use least privilege for **Teacher** vs **Admin** scopes; do not give Teachers financial dashboard, manual payment, or bulk export access by default.

## 3. Authentication & OTP rules

- Generate OTPs using a cryptographically secure random source on the server.
- Store OTPs hashed (never plaintext), with short expiration, single-use invalidation, and attempt limits.
- Rate-limit OTP request, resend, and verification endpoints (by phone number, IP, and/or device) to prevent SMS pumping and brute-force attacks.
- Never return the OTP value in API responses or print it to logs.
- Use short-lived access tokens and revocable/rotated refresh tokens (or secure `HttpOnly`, `SameSite`, `Secure` cookies for the web dashboard). Invalidate sessions on logout and role/phone link changes.
- Prevent unauthorized guardian-link hijacking: changing a student's linked guardian mobile number must require OTP verification and/or admin approval with an audit record.
- Return generic error messages on auth failures where feasible to reduce mobile-number enumeration.

## 4. Payments, receipts & enrollment integrity

- Compute payable amounts, discounts, installment splits, and remaining balances **strictly on the server** from batch/plan records — never accept amounts or "paid" flags from the client.
- Verify payment gateway webhooks/callbacks using **signature verification** and raw request body before updating state. Re-verify transaction status with the gateway API when applicable.
- Make payment processing **idempotent**: replaying a webhook or retry request must create at most **one** payment record, **one** enrollment, and **one** receipt.
- Perform payment record creation, balance update, enrollment activation, and receipt generation **atomically** (transaction or equivalent).
- Protect against concurrent/duplicate installment payments and reject zero/negative/mismatched amounts.
- Admin manual payment entries must record: who entered it, timestamp, payment method/reference, amount, and optional reason — **never** silently overwrite historical payment records. Keep an immutable ledger/audit trail.
- Only generate/deliver payment-successful notifications after verified commit.

## 5. Privacy, media & PII protection

Coaching platforms often store **minors' personal data**, photos, and location data. Minimize exposure everywhere:

- Store uploaded files (attendance selfies, homework submissions, PDF notes, receipts) in **private object storage** outside web roots. Serve them through authenticated endpoints or **short-lived signed URLs** after checking RBAC.
- Strip or omit **GPS coordinates, phone numbers, father's names, OTPs, payment references, and photo URLs** from application logs, analytics events, crash reports, and error responses.
- Define data retention and deletion handling when implementing storage (especially for attendance selfies and precise GPS coordinates — store only what is needed to verify presence and keep raw coordinates restricted).
- Never use real student/guardian names, phone numbers, photos, or payment references in tests, seeds, docs, screenshots, or task summaries. Use clearly fictional placeholders (e.g., `0000000000` / reserved test ranges).
- Validate and restrict CSV/report exports on the admin dashboard to authorized Admin roles; guard against spreadsheet formula injection (`=`, `+`, `-`, `@` prefixes) if exporting user-supplied text.

## 6. Attendance location & photo security

- Compute the distance between the submitted GPS coordinates and the coaching center's configured coordinates **on the server** using the configured radius. Never accept `isWithinRadius: true` from the client.
- Require server-side timestamp recording (do not trust device clock alone for attendance date/time) and enforce reasonable daily/window rules so students cannot backdate or spam duplicate check-ins.
- Treat denied camera permission, unavailable GPS, low-accuracy fixes, or out-of-radius readings as **failed verification** — never silently mark the student present.
- Flag suspicious/mock-location signals where the chosen mobile platform supports them, and allow admin review/override with an audit log (never silent deletion).

## 7. Online tests & file upload safety

- **Never include MCQ answer keys, grading rubrics, or hidden scores** in test payloads sent to students or guardians before results are published.
- Enforce test `start`, `end`, `duration`, single/allowed attempt limits, and batch eligibility **on the server** using server time.
- Grade MCQs on the server only; store teacher-entered subjective marks separately and expose total results only once the teacher marks the test/result **published**.
- For all file uploads (teacher PDFs, student homework, attendance selfies):
  - Validate file size limits, allowed extensions, **and** content/MIME type (magic bytes where practical).
  - Generate random server-side storage keys — never use raw user filenames in file paths (prevent path traversal).
  - Never execute uploaded files and serve downloads with safe `Content-Disposition` / `X-Content-Type-Options: nosniff` headers.
- Sanitize/escape all user-generated text rendered in the dashboard or mobile views (names, notes, follow-up comments, subjective answers, announcements) to prevent XSS and injection.

## 8. Agent operational guardrails

When working in this repo as an AI agent:

1. **Check first, assume nothing:** inspect files and `git status --short` before editing. Don't assume a stack, framework, database, or deployment target until it exists or the user selects it.
2. **Ask before high-risk changes:** changing auth/OTP flows, RBAC matrix, payment/webhook verification, database schemas holding PII, file storage permissions, adding third-party SDKs/services, or sending real external requests/SMS/charges.
3. **Secrets discipline:** use `.env.example` with obvious placeholders only (`YOUR_API_KEY_HERE`). Never read, print, commit, or copy real secret values into summaries or diffs.
4. **Dependency hygiene:** only recommend or add well-maintained, minimal dependencies when the user authorizes implementation; never invent security/crypto algorithms.
5. **Validate diffs before finishing:** run `git diff --check`, inspect untracked/new files for accidental PII or secrets, and report clearly what was **actually verified** vs what remains **unverified or planned**.
6. **Keep docs honest:** never claim a security control is "implemented" when only documented or planned.
