# Agent Guide & Review Checklist

Start with [AGENTS.md](../AGENTS.md). Use the three files in `.agents/` together:

| File | Purpose | Read when |
| --- | --- | --- |
| [CONTEXT.md](CONTEXT.md) | Product scope, actors, domain lifecycles, repo status (stack undecided), and source-of-truth order | Starting any task |
| [SECURITY.md](SECURITY.md) | Hard stops, RBAC matrix, OTP/payment/privacy/media/upload rules, and agent operational guardrails | Designing or modifying auth, APIs, data models, storage, payments, or tests |
| [README.md](README.md) (this file) | Pre-handoff security + feature review checklist | Before finishing any change |

## Core rules at a glance

- **Server enforces everything:** auth, roles, guardian-to-student linking, batch membership, payment verification, fee math, GPS radius, test timing, and publish visibility.
- **Same app, separate permissions:** Guardians log into the Student App via their linked mobile number. They can view linked records and pay fees, **never** edit attendance or academic records.
- **Zero real secrets or PII in Git/logs/fixtures:** Use fictional students, guardians, phone numbers, and payment references in tests and docs.
- **Planning phase:** No code or stack exists yet. Verify files on disk before choosing commands or writing stack-specific config.

## Pre-handoff review checklist

Apply every row relevant to your change.

### Security & privacy

| Area | Cases to verify |
| --- | --- |
| Secrets & repo hygiene | No real keys, tokens, OTPs, `.env` files, DB dumps, photos, or real PII added to diffs, untracked files, logs, or summaries. `.gitignore` still covers secrets and local artifacts. |
| Auth & OTP | OTPs are random, hashed, short-lived, single-use, rate-limited, and never returned in responses or logs. Auth failures do not bypass middleware or leave dev shortcuts enabled. |
| RBAC & IDOR | Every endpoint checks server-derived role and ownership/link scope. Tampering with `studentId`, `batchId`, or `receiptId` returns `403`/`404`. Unauthenticated access is denied. |
| Guardian boundaries | Linked guardian can view records and pay fees for the linked student only. Guardian **cannot** mark attendance, submit homework, attempt tests, alter profile/guardian links, or edit marks. |
| Payment integrity | Amounts/balances computed server-side. Gateway webhook signature verified. Replaying a payment/webhook creates at most one payment, one enrollment, and one receipt. Failed/pending payments leave enrollment unchanged. Manual admin entries are audited. |
| Media & file uploads | Selfies, homework, receipts, and notes are stored privately and served via signed/authorized access. Upload type/size validated; storage keys are server-generated; downloads resist path traversal and XSS. |
| Test integrity & XSS | MCQ answer keys and unpublished scores are never sent to students/guardians. User-supplied text is safely escaped/parameterized (including CSV export formula neutralization). |

### Feature & domain behavior

| Area | Cases to verify |
| --- | --- |
| Enrollment and fees | One-time and installment plans calculate correctly. Manual entries and installments reconcile with the remaining balance. |
| Reminders | Check before, on, and after the due date. A settled installment stops generating reminders. Verify recipients match section 12 of [docs/FEATURES.md](../docs/FEATURES.md). |
| Attendance | Check inside/outside configured radius, denied camera permission, unavailable/low-accuracy GPS, and duplicate check-ins. Keep photos and raw coordinates out of logs. |
| Assignments and tests | Check batch membership, submission deadlines, submission states (`pending`, `submitted`, `completed`), and test start/end/duration windows. Keep subjective grading separate from auto MCQ scoring; show published results only. |
| Reports | Reconcile batch totals against individual records. Check empty batches, students with no attempts, and admin-only export access. |

### Documentation changes

- Follow all relative links and check headings and Markdown tables.
- Confirm [README.md](../README.md) and [docs/FEATURES.md](../docs/FEATURES.md) agree on roles, permissions, feature scope, and notification recipients.
- Preserve [docs/Ambition_Chemistry_Classes_Feature_List.pdf](../docs/Ambition_Chemistry_Classes_Feature_List.pdf) untouched.
- Run `git diff --check` and inspect new/untracked files separately.
- Distinguish **planned** behavior from **implemented** behavior in your handoff summary.
