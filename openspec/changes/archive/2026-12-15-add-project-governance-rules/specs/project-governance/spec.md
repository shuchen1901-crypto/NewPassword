# Project governance

## ADDED Requirements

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
