# 南湖社大報名系統 Implementation Plan

> **Execution:** Native implementation in the current isolated worktree. This plan follows the user's explicit direction to implement from the existing drafts and skip the missing process gates. Database migrations remain outside the authorized scope.

**Goal:** Deliver the confirmed student registration, course discovery/enrollment, and course-manager maintenance flows as a runnable web application.

**Architecture:** Use a small Node.js HTTP application with explicit dependency wiring, server-side authorization, a domain event bus, and an encrypted atomic JSON store. Keep modules separated by identity, courses, enrollment, and platform services. Do not create or migrate a database.

**Tech Stack:** Node.js 24 built-in HTTP, crypto, filesystem, and native browser HTML/CSS/JavaScript; no third-party runtime dependencies.

**Spec:** `docs/nanhu-community-college-registration/01-requirements.md`, `02-system-analysis.md`, `03-development-plan.md`, and `docs/開發與資安規則.md`.

## Global Constraints

- Preserve the user-approved scope: student registration, sign-in, course search/details/enrollment, and course-manager course creation/maintenance.
- Do not run or create database migrations; persist state in an encrypted file for this initial implementation.
- Enforce identity, tenant scope, validation, and role permissions on the server.
- Do not claim enrollment is confirmed; return a submitted/pending result until OQ-01 is decided.
- Do not implement payment, refunds, waitlists, attendance, grades, legacy import, or outbound email without an explicit scope decision.
- Record unresolved decisions as provisional behavior in the docs; do not treat them as approved business rules.
- Implement and run the applicable test cases in the existing `04-test-plan.md`; do not claim unexecuted cases passed.

## Review Focus

- Duplicate student registration must not create a second account for the same normalized email.
- Missing, expired, or forged sessions must not grant access.
- Student requests to manager routes must be rejected by the server.
- Duplicate enrollment submissions must not create conflicting records.
- Course changes must not silently erase existing enrollment records.

---

### Task 1: Application foundation and protected persistence

**Files:**
- Create: `package.json`, `VERSION`, `.env.example`
- Create: `src/server.js`, `src/config.js`, `src/core/errors.js`, `src/core/event-bus.js`
- Create: `src/store/encrypted-store.js`, `src/security/permissions.js`, `src/security/tenant.js`
- Test: `test/core.test.js`, `test/encrypted-store.test.js`
- Create: `docs/design-patterns.md`, `docs/module-guidelines.md`, `docs/exception-matrix.md`

**Interfaces:**
- `createApplication({config, services})` wires the HTTP server and services.
- `EncryptedStore.read()` returns validated state; `EncryptedStore.update(mutator)` serializes updates and atomically saves authenticated ciphertext.
- `PermissionCatalog.has(role, permissionId)` is shared by routes and UI capability responses.
- `EventBus.publish(event)` validates a versioned event envelope and notifies SSE subscribers.

- [x] Create the runtime manifest and reject missing or malformed encryption configuration at startup.
- [x] Implement encrypted, atomic state reads/writes with a serialized mutation queue and fixed maximum file size.
- [x] Implement safe error codes, tenant-scoped records, the permission catalog, and versioned event envelopes.
- [x] Add the HTTP entry point, health/readiness response, and clean shutdown behavior.
- [x] Record the module boundaries, pattern decision, and user-safe error mapping in `docs/`.

### Task 2: Account bootstrap, registration, and sessions

**Files:**
- Create: `src/security/passwords.js`, `src/security/sessions.js`, `src/services/accounts.js`
- Create: `src/http/api.js`, `src/app.js`
- Modify: `src/server.js`
- Test: `test/accounts.test.js`, `test/http-auth.test.js`

**Interfaces:**
- `AccountsService.registerStudent({name, email, password})` creates a least-privilege student account and returns its profile plus a one-time `dataKey`.
- `AccountsService.bootstrapManager({setupSecret, name, email, password})` succeeds only before the first manager exists.
- `SessionService.authenticate(token)` returns a server-validated principal or a typed safe error; `verifyCsrf(principal, csrfToken)` validates mutations.

- [x] Implement one-time manager bootstrap that closes permanently after success.
- [x] Implement normalized-email uniqueness and memory-hard password hashes using Node crypto.
- [x] Issue and revoke short-lived, server-checked sessions; protect state-changing requests against CSRF.
- [x] Return only safe profile/capability information; never return password hashes or encryption keys.

### Task 3: Course maintenance, search, details, and enrollment

**Files:**
- Create: `src/services/courses.js`, `src/services/enrollments.js`
- Modify: `src/server.js`, `public/app.js`, `public/index.html`
- Create: `docs/assumptions-and-open-decisions.md`
- Test: `test/courses-enrollments.test.js`, `test/http-courses.test.js`

**Interfaces:**
- `CoursesService.create(principal, input)` and `CoursesService.update(principal, courseId, input)` require manager permissions.
- `CoursesService.search(principal, query)` returns only tenant-scoped published courses.
- `EnrollmentsService.submit(principal, courseId, idempotencyKey)` creates at most one enrollment per student/course and reports `submitted`.

- [x] Validate course title and description; keep courses with enrollment history instead of deleting them.
- [x] Implement manager create/update/publish actions with server-side authorization and audit events.
- [x] Implement authenticated course search and a course detail view.
- [x] Implement enrollment submission, duplicate protection, and a clear pending result without implying admission.
- [x] Record provisional visibility, field, duplicate, and enrollment-state choices against OQ-01, OQ-02, OQ-04, OQ-11, and OQ-13.

### Task 4: Responsive student and manager experience

**Files:**
- Create: `public/index.html`, `public/app.js`, `public/styles.css`
- Create: `public/locales/zh-Hant.json`, `public/locales/en.json`
- Test: extend `test/http-auth.test.js` for capability filtering and service behavior states.

**Interfaces:**
- Shared UI components consume the server's permission catalog response; the server remains authoritative.
- Preferences are stored per signed-in account and validated by the server.

- [x] Add responsive navigation, a collapsible sidebar, adjustable text size, theme switching, and a floating return-to-top control.
- [x] Add replaceable Traditional Chinese and English locale files and notification read/delete controls.
- [x] Display signed-in identity, profile access, sign-out, application version, and a live dashboard state.
- [x] Use semantic HTML, keyboard navigation, visible focus, and high-contrast styles; formal WCAG AA verification remains pending.

### Task 5: Manager operations and handoff

**Files:**
- Create: `src/services/notifications.js`, `src/services/audit.js`, `src/services/platform.js`
- Create: `openapi.yaml`, `public/api-console.html`
- Modify: `src/server.js`, `README.md`, `docs/README.md`
- Test: `test/platform.test.js`, `test/openapi.test.js`

**Interfaces:**
- Admin routes use the same server-side permission IDs as student/manager features.
- SSE streams publish redacted operation states and reconnect without exposing secrets.
- The API console renders operations from `openapi.yaml` and uses the current authenticated session.

- [x] Add per-user notifications with ownership checks and safe audit entries.
- [ ] Implement separate, leveled operation/security/diagnostic logs with rotation and access controls.
- [x] Add a live resource/status page, SSE status stream, OpenAPI contract, and same-origin API console.
- [x] Add validated CORS allowlist settings with audit/restore and encrypted tenant-filtered backup controls.
- [x] Add safe scheduled operation adapters for health snapshots and expired-session cleanup.
- [x] Update runtime configuration and document index; deployment instructions still need an approved target.
- [x] Record test execution and incomplete review/acceptance status; do not report them as passed.

### Task 6: Complete remaining mandatory platform security and quality requirements

**Dependencies:** Tasks 1–5 and user/project decisions for provider credentials, credential enrollment, deployment, and recovery.

- [ ] Implement and test Authenticator, PassKey, Email Verify Code, manager-enforced 2FA, and OAuth providers.
- [ ] Complete manager role provisioning, cross-tenant step-up access, and tamper-resistant audit.
- [ ] Separate and rotate system/security/diagnostic logs; add backup retention and restore operations/tests.
- [ ] Complete event replay/dead-letter and schema/timeout/retry/idempotency-backed scheduling for applicable features.
- [ ] Complete keyboard/contrast/WCAG AA and device/browser RWD verification, browser E2E, security matrix, performance and load tests.
- [ ] Confirm the deployment target and deliver reproducible release/operations handoff.

## Risks and Provisional Behavior

- The repository has no application stack or deployment target. Node.js 24 with built-in modules is the implementation choice for this work, not a user-approved platform decision.
- OQ-01 remains unresolved. The UI will report an enrollment as submitted/pending, never confirmed or paid.
- OQ-02, OQ-04, and OQ-10 remain unresolved. This plan uses minimal title/description fields, manager-controlled publication, and authenticated course search as provisional behavior.
- OQ-11 and OQ-13 remain unresolved. Course records with enrollments will be retained; duplicate enrollment requests will be rejected without creating another record.
- Database operations and migrations are excluded. Tests are authorized by the user's instruction to implement according to the drafts and are run as explicit verification, with unexecuted cases reported as pending.

## Self-Review

- Requirement coverage: Tasks 2–3 map to FR-01–FR-08; Task 1 and Task 5 support NFR-01–NFR-03; NFR-04 cannot be measured until a deployment/platform target is provided.
- Task boundaries: foundation precedes identity; identity precedes course and enrollment routes; UI consumes server contracts; operational handoff follows the usable flows.
- Review focus: session forgery, role escalation, duplicate accounts/enrollments, and course-history preservation are named above and assigned to their owning modules.
- Known gap: this plan does not claim the unresolved platform, performance, payment, account-recovery, or external identity-provider requirements are approved or complete.
- Current verification: `node --test` covers the implemented core and platform APIs; see `docs/nanhu-community-college-registration/04-test-plan.md` for case-level results and pending checks.
