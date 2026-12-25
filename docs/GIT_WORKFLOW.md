# Proposed Git workflow

The following is a team proposal. Branch protection and required GitHub checks are separate repository settings. This guide does not enable them.

## From issue to merge

1. Check [ownership](MODULE_OWNERSHIP.md), dependencies and the current project board. Pick one issue, name the reviewer and move it to **In Progress**. A developer using an AI agent still owns the review and tests.
2. Start a short branch off current main. Check for existing work first. Preserve unrelated changes in their own branch or worktree.

```sh
git status --short
git fetch origin
git switch -c feature/4-batch-catalogue origin/main
```

3. Agree on request and response examples with the consumer. For shared schema work, link the [decision record](DATABASE_SCHEMA.md#decisions-for-the-team) and agree on migration order. Merge shared contracts before dependent implementation.
4. Stage only the intended files. Review new files and the staged diff. Run the [verification checklist](DEVELOPMENT_STANDARDS.md#verification-checklist) for the affected component.

```sh
git diff --cached --stat
git diff --cached --check
git diff --cached
```

5. Commit a focused change, push your own branch and open a PR using the [existing template](../.github/pull_request_template.md). Link the issue, affected contracts, setup changes, tests and remaining gaps. Use `Refs #16` for partial changes. Reserve `Closes #16` for the PR that completes all checks, including any UI work.
6. Move the issue to **Review**. Request another developer's review and resolve comments. Bring in current main and rerun affected tests after conflict resolution. Proposed default is squash merge via PR. Avoid direct pushes to main.
7. Verify the merged workflow before marking **Done**. Keep blockers and owners visible. Update the board and corresponding status label together if automation is absent.

## When branches overlap

- Contact the coordinator before changing shared API types, root scripts, schema or navigation. Agree on which PR merges first. Do not let two agents edit the same working tree.
- Resolve package manifests first, then regenerate the lockfile with the pinned pnpm version. Inspect unrelated changes and verify a frozen install.
- Never edit applied migration history. If two unapplied changes conflict, reconcile their intended end state with Yash before creating the next migration. Do not reset a teammate's database.
- For a regression, stop dependent merges, identify the affected release and open a corrective or revert PR. Assess data compatibility separately. A code revert cannot undo already committed data.

## Phase 0 exception

Review the proposed schema, API and ownership together as a documentation change. Keep runtime schema adoption and any GitHub settings changes separate. Record the reviewed revision, decision IDs and named approvals so later implementers can tell what the team actually agreed to.
