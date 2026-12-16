# Pre-merge review fixes

## Goal

Resolve the code review findings that affect API failure logging, login rate limiting behind a reverse proxy, and enrollment retry behavior. Preserve the documented provisional business rules and do not add database storage or migrations.

Execution status: code and individual test cases are drafted; the full suite and final verification remain pending.

## Files and boundaries

- `src/http/api.js`: API error boundary and rate-limit client identity.
- `src/app.js`, `src/config.js`, `.env.example`: inject the logger and configure explicitly trusted proxy addresses.
- `public/enrollment-retry.js`, `public/index.html`, `public/app.js`: keep a per-course idempotency key until the server confirms success.
- `test/logging.test.js`, `test/config.test.js`, `test/http-auth.test.js`, `test/enrollment-retry.test.js`: regressions at the real API/config/key-manager boundaries.
- `docs/nanhu-community-college-registration/02-system-analysis.md`, `03-development-plan.md`, `04-test-plan.md`, and `README.md`: document proxy trust and the retry behavior if implementation changes those contracts.

## Tasks

### 1. Log API failures through the real application path

- Add an integration test that sends rejected credentials through `createSystem` and asserts one warning record with safe method/status/code/trace metadata and no email or password.
- Run the new test and confirm it fails because `createApiHandler` currently catches the error before `createApplication` can log it.
- Pass the shared logger into the API handler and log at `warn` for 4xx and `error` for 5xx before returning the existing safe response.
- Re-run the test and then the full suite.

### 2. Scope rate limits to the client only behind explicitly trusted proxies

- Add config tests for parsing valid trusted proxy addresses and rejecting malformed entries.
- Add an HTTP regression showing that two forwarded client addresses behind a configured trusted proxy use separate login buckets, while an untrusted socket cannot evade its bucket by changing `X-Forwarded-For`.
- Run these tests first and confirm the current implementation fails the trusted-client isolation case.
- Normalize and validate socket and forwarded IP values; walk the forwarded chain from the socket peer only when the immediate peer exactly matches the configured trusted-proxy allowlist. Never trust forwarded headers from other peers.
- Document that the edge proxy must strip or correctly overwrite/extend client-supplied `X-Forwarded-For` values; do not infer a proxy address or enable proxy trust by default.
- Re-run targeted and full tests.

### 3. Reuse enrollment idempotency keys after a failed response

- Add tests for a real per-course retry-key manager: repeated attempts reuse a key, different courses use different keys, and a confirmed success clears only that course's key.
- Run the tests and confirm they fail before the helper exists.
- Add the browser helper and use it from the enrollment click handler; retain keys on errors and clear them only after a successful response. Clear pending keys when the account changes.
- Re-run targeted and full tests.

## Verification and handoff

- Run the full `npm test` suite and syntax checks after all three fixes.
- Review the final diff and have an independent code review assess the corrected range before creating or merging a PR.
- Do not run a database migration. Report unresolved requirement, baseline, deployment, and acceptance gaps separately from these fixes.
