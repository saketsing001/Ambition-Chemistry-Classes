---
name: ambition-mobile
description: Build or review the Expo and React Native client in frontend/mobile, including navigation, student and guardian state, device permissions and interrupted uploads.
---

# Mobile client

Follow the [frontend server state rules](../../../AGENTS.md#frontend-server-state). Use TanStack Query v5 for all client-side API reads and writes, including new screens and changes to existing flows.

Follow the [design guide](../../../docs/designs/design.md) and use the [screen mapping](../../../docs/DEVELOPER_HANDOFF.md#frontend-build-and-verification) for the assigned screens. PDF pages and Figma frame numbers differ. Flag missing designs to Ayush.

- Preserve the approved tab order. Attendance opens from Home. Keep guardian routes within the same app and separate from student actions. An inactive Fees tab does not imply checkout scope.
- Scope cached reads, pending writes and navigation to account, role and linked student. Clear private state and cancel stale requests on logout, account switch or link revocation. Exercise deep links after switching accounts.
- Separate device adapters from server state. Pending selection and pending upload stay pending until the server confirms the outcome. Test interrupted uploads, denied permissions and low location accuracy when relevant.
- Compare the affected screens with approved references. Record Android and iOS coverage separately. Distinguish bundle export, emulator and physical-device checks. For future exams or checkout, test recovery after a cold start against authoritative server state.
