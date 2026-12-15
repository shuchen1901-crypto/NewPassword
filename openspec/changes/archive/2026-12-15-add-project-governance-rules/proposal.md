# Proposal: Add project governance rules

## Why

The workspace needs explicit rules for discussing requirements with the user, tracing each development work item through planning and testing, using OpenSpec for planning and execution, and requiring user review before any database migration.

## What changes

- Create the root `AGENTS.md` by preserving the existing five-document workflow and adding the requested requirement discussion, system analysis/design rules, one test case per development work item, requirements-led acceptance, OpenSpec tracking, and migration review restriction.
- Record the resulting governance requirements in the OpenSpec project specification.

## Non-goals

- This change does not create or modify application behavior, application data, or database schemas.
- This change does not initiate a database migration.
