---
name: ambition-dashboard
description: Build or review Next.js staff UI in frontend/dashboard, including batch forms, rosters, student profiles, attendance, coursework, announcements and progress views.
---

# Staff dashboard

Follow the [frontend server state rules](../../../AGENTS.md#frontend-server-state). Use TanStack Query v5 for client-side API reads and writes. Keep each server-rendered request's private cache isolated when hydrating queries.

Start with the [design guide](../../../docs/designs/design.md) and [staff handoff](../../../docs/DEVELOPER_HANDOFF.md#frontend-build-and-verification). Use approved web frames. Flag missing layouts to Ayush instead of adapting a phone screen by guesswork.

- Map each view and action to the [staff permissions](../../SECURITY.md). Test direct navigation with an unauthorized role and a different batch. The API must enforce scope independently.
- For directories, reset cursors on filter or order changes. Display server totals across the authorized result. Check a pending selection alongside an enrolled student. Only the latter contributes to roster size.
- For attendance and progress, distinguish unmarked from absent and missing data from zero. Compare the same period with a hand-counted example. For announcements, check overlapping audiences and retry behavior with the delivery owner.
- Verify loading, empty, denied and retry states for the affected view. Record browser checks separately from build success. Keep payment, grading and export controls outside P1.
