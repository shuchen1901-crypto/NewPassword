# Global Constitution: Software System Documentation and Delivery Workflow

## Scope

These rules apply when creating a new software system and when making changes to an existing system. A localized fix that does not expand system scope or alter its main architecture does not require rebuilding the full five-document set. When a change expands scope or alters the main architecture, create or update the relevant documents using this workflow.

## Required workflow

Complete the following documents in order before formal implementation. Keep them synchronized when scope or design changes. Discuss the intended functionality with the user as part of requirements work; record unresolved decisions rather than assuming answers.

1. **Requirements (`01-requirements.md`)**: Discuss and record the development goals and functionality with the user. Include background and goals, users and scenarios, scope (in and out), functional and non-functional requirements, constraints, assumptions, open questions, and initial success criteria. Do not invent business rules, dates, numbers, or user decisions. Ask the user about decisions that materially affect the solution.
2. **System analysis (`02-system-analysis.md`)**: Analyze the requirements, user flows, system boundaries, major components, data and interfaces, permissions and security, failure scenarios, external dependencies, and technical constraints. Establish development rules and a design plan, and mark unresolved decisions clearly.
3. **Development plan (`03-development-plan.md`)**: Based on the requirements and analysis, list all features and deliverables, break them into work items, record dependencies, order implementation accordingly, and describe milestones, risks, and deployment or handoff arrangements.
4. **Test plan (`04-test-plan.md`)**: Create one individually identifiable test case for every work item in the development plan. Each case must state its scenario, data or setup, steps, expected results, and links to the work item and requirement it covers. Also define test scope and levels, entry criteria, and completion criteria. A work item may have one case with multiple steps or checks, but must not be omitted from the case mapping.
5. **Acceptance plan (`05-acceptance.md`)**: Derive acceptance criteria primarily from the requirements, then use development-plan feature coverage as a secondary check. State user-observable, decidable outcomes; map each criterion to its requirement and acceptance method, and link related test cases where useful.
6. **Record the documents under `docs/`**: Give each new system its own `docs/<system-slug>/` directory and save the five documents in the order above. Register their links and status in `docs/README.md`:
   - `01-requirements.md` — requirements
   - `02-system-analysis.md` — system analysis
   - `03-development-plan.md` — development plan
   - `04-test-plan.md` — test plan
   - `05-acceptance.md` — acceptance

Before formal implementation, confirm all five documents exist and that requirements, analysis, development work, tests, and acceptance criteria are traceable to one another.

## OpenSpec planning and execution

- Plan and execute every work item and task through OpenSpec. Each planned work item must map to an OpenSpec task, and implementation must follow the recorded OpenSpec change artifacts and task status.
- For each change, keep the OpenSpec proposal, applicable spec changes, design decisions, and task checklist aligned with the five documents above. Record implementation progress and completion in OpenSpec.
- Do not begin formal implementation until the required documents and OpenSpec planning artifacts are complete and traceable. A documentation-only or localized fix may use a proportionate OpenSpec change, while still tracking every task in it.

## Development and security policy

`openspec/docs/開發與資安規則.md` is the required detailed policy for development lifecycle, secure implementation, review, scanning, testing, and release. Read it before planning or writing project changes, and apply its relevant domain requirements and review standards. Keep this constitution and OpenSpec governance records aligned with it; do not duplicate its full domain-specific requirement catalog here.

- **Lifecycle gates**: Gates 0–7, including 3A and 3B, are documentation-only. Do not implement software, create or operate prototypes, mocks, or PoCs, run experiments, build, product-test, or deploy within those gates. Product implementation requires a separate named task authorized outside the gates, with its allowed scope and stop point recorded. At Gate 7, prepare the text `SKILL.md` and source index specified by the policy.
- **Preflight**: Before planning, writing, testing, migration, deployment, or release, load the immutable requirements baseline; applicable development and implementation-quality profiles; project and protected policies; mandatory requirement policy and status; lifecycle, Task Contract, Security Invariants, requirements, ADRs, Threat Model; relevant domain profiles; and applicable review, scan, test, and release rules. For UI/client work, also load the required frontend profile and review/test standards. Record the policy's AI Preflight fields for the task.
- **Blocking conditions**: If the baseline digest or authorization cannot be verified, a Requirement ID cannot be traced, a protected policy or source condition is unverifiable, or a required source/check is missing, stop dependent work and mark it `BLOCKED` with the specific evidence gap. Do not treat disabled runtime features as permission to omit implementation or tests.
- **Work cards**: One work card equals one OpenSpec change. Follow `new → continue/ff → apply → verify → archive`; keep implementation, tests, deployment, and business acceptance statuses distinct. Before the first product-file write on each card, run the registered `card_gate.py` and require exit code 0; missing registration, HOLD, inability to run, or any nonzero result blocks that card. Product implementation requires an active OpenSpec change.
- **Engineering and security**: Follow the source policy's general development behavior, implementation-quality rules, architecture and security requirements, domain profiles, and hard blocks. Do not bypass security controls, weaken tests or scanners to pass CI, expose secrets, use client-only authorization, or approve your own work. Required test/scan failures, timeouts, or missing evidence are errors or blockers, not passes. Completion requires independent review and traceable requirement, test, review, and scan evidence bound to the same candidate revision and baseline digest.
- **Policy changes**: Do not independently change immutable requirements, protected policy, CI/security gates, scanner configuration, or approval records. Changes to `SECURITY.md`, Scanner/CI Gates, CODEOWNERS, branch protection, risk thresholds, or disclosure rules require a separate PR, Security/Policy Owner approval, and a rollback plan.

## Database migration restriction

Do not perform a database migration. If a proposed solution requires one, stop before creating or running the migration and submit its scope, data impact, safety and rollback approach for the user's review. Proceed only after the user has reviewed and explicitly approved the migration. Include migration and rollback details in the required preflight record.

## Change control

When requirements change, update the requirements document first, then review and update affected analysis, development, test, and acceptance documents, the `docs/README.md` index, and the related OpenSpec artifacts. Write clear, actionable, verifiable documents. Avoid criteria such as “works normally” or “meets requirements” that cannot be checked.
