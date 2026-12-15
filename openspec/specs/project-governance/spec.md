# Project governance

## Requirements

### Requirement: Traceable planning and execution

Every software work item and task MUST be planned and tracked through OpenSpec. Work items MUST be mapped to OpenSpec tasks, and their execution and completion status MUST be recorded there.

#### Scenario: A feature is planned

- **WHEN** a feature is included in a development plan
- **THEN** it has a corresponding OpenSpec task and traceable requirement, design, and test coverage

#### Scenario: A task is implemented

- **WHEN** implementation begins or progresses
- **THEN** it follows the approved OpenSpec artifacts and its task status is maintained in OpenSpec

### Requirement: Ordered system documentation

Before formal implementation of a new system, the project MUST document requirements, system analysis, development plan, test plan, and acceptance plan in that order, and keep their traceability current.

#### Scenario: A new system is prepared for implementation

- **WHEN** implementation is about to begin
- **THEN** all five documents exist under `docs/<system-slug>/`, are registered in `docs/README.md`, and link requirements to analysis, work items, test cases, and acceptance criteria

#### Scenario: A development work item is planned for testing

- **WHEN** a work item appears in the development plan
- **THEN** the test plan contains one individually identifiable test case mapped to that work item

### Requirement: User review before database migration

Database migrations MUST NOT be created or executed until the user has reviewed and explicitly approved the proposed migration.

#### Scenario: A solution requires a database migration

- **WHEN** analysis determines that a migration is required
- **THEN** work stops before migration creation or execution and the migration's scope, data impact, safety, and rollback approach are submitted for user review

### Requirement: Requirements-led acceptance

Acceptance criteria MUST primarily express user-observable outcomes derived from requirements, with development-plan feature coverage used as a secondary completeness check.

#### Scenario: Acceptance criteria are prepared

- **WHEN** the acceptance plan is written
- **THEN** each criterion is decidable and maps to a requirement and an acceptance method, with related test cases linked where useful

### Requirement: Development and security policy preflight

Before planning, writing, testing, deploying, or releasing a software change, contributors MUST read `openspec/docs/開發與資安規則.md` and load the mandatory project baseline, profiles, and change-specific evidence named by that policy. If a mandatory source is missing, its integrity cannot be verified, or requirement traceability is unavailable, work MUST be marked `BLOCKED` before proceeding.

#### Scenario: Preflight sources are available

- **WHEN** a software task begins
- **THEN** the applicable baseline, profiles, project policies, lifecycle and task artifacts, and relevant review/test rules are loaded before work, and the preflight record identifies them

#### Scenario: A mandatory preflight source is missing or unverifiable

- **WHEN** a required source, digest, authorization, or requirement mapping cannot be verified
- **THEN** no dependent work proceeds and the task is recorded as `BLOCKED` with the precise missing evidence

### Requirement: Lifecycle gates and OpenSpec work cards

Work in Gates 0–7 MUST remain documentation-only. Each authorized implementation work card MUST use exactly one OpenSpec change, and product-file writes MUST NOT begin until the current card gate passes and the change is active.

#### Scenario: Work remains in Gates 0–7

- **WHEN** a task is inside a documentation gate
- **THEN** it may produce or revise documents only and does not implement, build, execute product tests, or deploy product behavior

#### Scenario: An authorized implementation card begins

- **WHEN** product implementation is authorized outside the documentation gates
- **THEN** the current card has one active OpenSpec change and a fresh successful `card_gate.py` result before the first product-file write

### Requirement: Security evidence and independent completion review

Security, review, test, and scan failures MUST be reported as `error` or `BLOCKED`, never as a pass. Completion MUST link requirements, implementation, test, review, and scan evidence to the same candidate revision and requirement baseline, and builders MUST NOT approve their own changes.

#### Scenario: A required scanner or test fails or is unavailable

- **WHEN** a required check fails, times out, or has no evidence
- **THEN** the check is recorded as failed or blocked and the change cannot be marked complete

#### Scenario: A change is ready for completion review

- **WHEN** the change is submitted for completion
- **THEN** an independent reviewer can trace its required behaviors and acceptance evidence to the same candidate revision and baseline digest
