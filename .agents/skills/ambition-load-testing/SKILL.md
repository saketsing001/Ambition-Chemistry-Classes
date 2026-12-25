---
name: ambition-load-testing
description: Plan or evaluate capacity tests for concurrent exam submissions, attendance uploads and study-material downloads.
---

# Capacity rehearsal

Use the [capacity plan](../../../docs/CAPACITY.md) for workload assumptions and thresholds. Keep the target explicit and isolated, with synthetic records and simulated external providers.

1. Derive request rates from user actions and actual calls per action. Separate file bandwidth from API traffic. Ensure each simulated student has a distinct attempt.
2. Establish a baseline, then stagger saves and concentrate final submissions near the deadline. Include a lost response and reconnect case. Measure offered and completed throughput to detect a saturated load generator.
3. Compare route-level latency and errors with database waits and worker backlog. Track intentional authorization failures separately. Reconcile accepted revisions, receipts and attendance against expected state after queues drain.
4. Report environment, dataset, run duration, observed bottleneck and remaining uncertainty. Label unexecuted scenarios as estimates. Repeat the same workload after changing one bottleneck.
