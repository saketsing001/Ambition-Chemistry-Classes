# Issue #22 · Notifications and coursework UI integration

**Owner** Kishan (`@kishan-7070`) · **Reviewer** Yash Gupta (`@yash9359`) · **Branch** `feature/22-notifications-coursework-ui` · **Base** `origin/main` (`818d81e`)

## Summary

Connects the existing **Home bell**, **Academics tab**, **Study materials**, **Assignments** (list + detail), and **Notifications inbox** in `frontend/mobile/` to the Priority 1 backend APIs (#6, #10, #14) using the session-scoped TanStack Query v5 cache and shared design tokens/components from `ui.tsx`. Matches PDF pages **12, 14, and 16–18** without mock payments, mock exam scores, or new dependencies.

## Files changed

| File | Purpose |
| --- | --- |
| [courseworkData.ts](../frontend/mobile/src/courseworkData.ts) | Student-scoped API helpers (`listNotices`, `markNoticeRead`, `listEnrolledBatches`, `listMaterials`, `listAssignments`, `getAssignmentDetail`, `submitHomework`, `fetchAuthorizedAsset`), category/destination mappers and safe error messages. |
| [queryClient.ts](../frontend/mobile/src/queryClient.ts) | Added `refreshNotices()` and `refreshCoursework()` cache invalidation helpers. |
| [Notifications.tsx](../frontend/mobile/src/Notifications.tsx) | Page 14 inbox (`All · Academic · Attendance`), Today/Earlier grouping (IST), unread dots, `PUT /v1/me/notices/:id/read` with authorized destination routing, cursor pagination, error/retry, empty and loading states. |
| [Academics.tsx](../frontend/mobile/src/Academics.tsx) | Page 12 hub with real batch switcher, deferred online-tests notice (no fake metrics), 2-column recent study materials, and grouped assignments with explicit status chips. |
| [Materials.tsx](../frontend/mobile/src/Materials.tsx) | Page 16 searchable study-materials library with private bearer-authenticated download check (`GET /v1/assets/:id/content`), cursor pagination and states. |
| [Assignments.tsx](../frontend/mobile/src/Assignments.tsx) | Pages 17–18 assignments list (real `Pending / Submitted / Completed` summary counts, status filters, `Due next` card, pagination) + detail view (instructions, private attachment fetch, deadline-closed state, awaiting-review refresh, idempotency-key retry). |
| [StudentShell.tsx](../frontend/mobile/src/StudentShell.tsx) | Registered `/notifications`, `/academics`, `/materials`, and `/assignments` as default routes (Home bell and Quick Access tiles already linked to them). |
| [coursework.test.cjs](../frontend/mobile/test/coursework.test.cjs) & [package.json](../frontend/mobile/package.json) | Added `test:coursework` unit suite covering audience isolation, cancellation, pagination, `Idempotency-Key` retry, authorized asset download and query invalidation. |

## Flagged blockers & deferred items

1. **Missing approved staff web frames (flagged to Ayush):** `frontend/dashboard/app/` still contains only the starter health check with no approved Figma/web frames for teacher material uploads, assignment publishing, or homework review. Teacher dashboard UI was **not invented or implemented**.
2. **Backend follow-up — `GET /me/enrollments`:** `listEnrolledBatches()` uses `GET /me/sessions?from=<365d>&includeCancelled=true` as a workaround so enrolled batches without future sessions still appear, but a newly enrolled batch with zero sessions ever scheduled still needs a dedicated active-enrollments endpoint.
3. **Native file picker package not yet approved:** `frontend/mobile/package.json` does not include `expo-document-picker` (no new dependencies added). The detail screen wires `submitHomework()` + per-attempt `Idempotency-Key` retry and displays a clear pending-package notice until approved.
4. **File viewer / save-to-disk:** Private downloads verify authorized bytes via `GET /v1/assets/:id/content` with bearer auth; saving/opening via native OS viewer requires explicit platform UX approval.
5. **Device/emulator verification:** No Android/iOS emulator or physical device is attached to this workstation, so sanitized screenshots and 390px/narrow-width visual checks remain open for device review.
6. **Online tests & payments:** Kept deferred outside Priority 1 (no fake `Fees` filter, scores or checkout UI).
