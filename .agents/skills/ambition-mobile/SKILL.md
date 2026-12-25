---
name: ambition-mobile
description: Build or review Expo screens, navigation and offline recovery for students and guardians on Android and iOS.
---

# Student and guardian app

Read the [design guide](../../../docs/designs/design.md) and [access rules](../../SECURITY.md). Keep feature screens thin. Separate device adapters, server data and local drafts so the same flow can be tested without hardware.

- Scope routes, cached records and pending writes to role and account, including the selected linked student. Cancel in-flight reads and clear private state on logout or link revocation. Test switching from student to guardian on the same device.
- For attendance, explain permission failures and let students retry capture. Show pending until the server confirms the photo and location. Test approximate location, denied camera and interrupted upload on both platforms.
- For exams, follow the [recovery plan](../../../docs/CAPACITY.md). Test process termination, out-of-order saves and a lost submission response. Distinguish saved, unsynced and finally submitted states.
- After checkout return, fetch payment status even on cold start. Exercise cancellation and pending status. Use native development builds for device integrations and state which devices were tested.
