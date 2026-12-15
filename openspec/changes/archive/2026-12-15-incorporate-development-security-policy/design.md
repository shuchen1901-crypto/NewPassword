# Design: Incorporate development and security rules

## Approach

Add a dedicated governance section to the root `AGENTS.md` that points to `openspec/docs/開發與資安規則.md` as the detailed rule source. State the minimum cross-cutting controls in the constitution so contributors know when to stop, what to track in OpenSpec, how to handle security evidence, and which source documents to load. Keep domain-specific architecture, identity, data, frontend, management, and AI requirements in the referenced policy instead of duplicating its full catalog.

Update `openspec/specs/project-governance/spec.md` with testable requirements for policy preflight and lifecycle/security gates. Preserve the existing requirements-led documentation sequence and the stricter user-review requirement for database migration.

## Decisions

- The exact reference path in this workspace is `openspec/docs/開發與資安規則.md`; the root `docs/` directory is not present.
- Gates 0–7 remain documentation-only. Product implementation, prototypes, builds, product tests, and deployment require an authorized task outside those gates.
- A work card maps to one OpenSpec change. Relevant implementation work requires a fresh `card_gate.py` pass and an active change before product-file writes.
- Missing or unverifiable mandatory preflight sources, failed gates, scan errors, and missing acceptance evidence are blocking states, not passes.
- The referenced document remains the source for detailed security controls. This constitution summarizes the workflow and does not rewrite its non-normative observations or immutable baseline.
- The existing database migration rule remains unchanged: user review and explicit approval are required before creating or running a migration.

## Risks

- The referenced policy lists several required baseline and profile files that are not present in this workspace. The constitution must make their absence a blocking condition rather than imply those checks have passed.
- The policy and this constitution may later move to a different canonical path; such a change must update this reference and its OpenSpec requirement together.

## Open questions

None for this documentation update.
