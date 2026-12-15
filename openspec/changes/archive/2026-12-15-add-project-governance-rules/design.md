# Design: Project governance rules

## Approach

Keep the workspace-wide instructions in the root `AGENTS.md`. Preserve the existing five-document sequence and file naming, then add the requested requirement discussion, analysis/design, work-item coverage, OpenSpec, and migration review rules. Use the OpenSpec project specification as the durable, machine-readable statement of the governance requirements; retain this completed change in the archive for audit history.

## Decisions

- A development-plan work item maps to one individually identifiable test case. That case can contain multiple checks when needed.
- Every work item/task maps to an OpenSpec task, and execution status is tracked in the OpenSpec change.
- Any database migration remains paused until the user has reviewed and explicitly approved the proposed migration.
- A localized fix may use a proportionate documentation and OpenSpec change; it does not trigger the full five-document workflow unless scope or main architecture changes.

## Risks

- OpenSpec command-line tooling is not installed in this workspace. The change follows the documented OpenSpec artifact structure and records its completed task directly in the artifacts.

## Open questions

None for this documentation change.
