# Proposal: Incorporate development and security rules into the constitution

## Why

The workspace constitution defines system documentation and OpenSpec tracking, but does not point contributors to the project's detailed development and security policy or state its lifecycle gates and evidence requirements.

## What changes

- Add `openspec/docs/開發與資安規則.md` as the detailed, required development and security policy reference in the root `AGENTS.md`.
- Summarize its cross-cutting rules for lifecycle gates, preflight, one OpenSpec change per work card, secure development, review, scanning, testing, and completion evidence.
- Keep the five-document workflow and explicit user review before database migration.
- Synchronize the OpenSpec project-governance specification and archive this change when complete.

## Non-goals

- Do not alter the referenced development and security policy or its appended baseline text.
- Do not change application code, run product tests, or create or execute a database migration.
