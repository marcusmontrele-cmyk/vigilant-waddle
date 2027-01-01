# Security and operational notes

- Never store real secrets in source control, issues, pull requests, CI logs, screenshots, or documentation.
- Use AppDeploy secure secret-entry and secret-binding workflows for production credentials.
- Rotate credentials immediately if they are ever exposed.
- Keep custody API permissions read-only and retain the server-side owner wallet allowlist.
- Validate all transaction imports server-side and retain owner-scoped data boundaries.
- Treat imported CSV data as unverified source evidence until independently reconciled.
- Fiat deposit destination creation and simulation must remain Sandbox-only until Coinbase approves production access and a separate production change is reviewed.
- Keep any fund movement, payment, payout, conversion, or trade behind an explicit human approval workflow with audit records.
- Do not log bearer tokens, wallet signatures, API secrets, webhook signing secrets, or sensitive customer data.
- Review webhook replay handling, event authenticity, retention, and idempotency before production expansion.
- Run dependency/security checks and AppDeploy Preview QA before deployment.

## Known review points from the imported snapshot

- The main dashboard overview contains sample transaction, merchant, portfolio, and approval values. Do not interpret them as live financial balances.
- The main dashboard's approval decisions update a demo workspace state and explicitly state that no funds moved.
- Production AppDeploy secret inventory showed Circle secret names only; required Coinbase secret names were not present in that inventory response.
- Circle secret names exist in AppDeploy, but the imported backend source has no Circle API usage.
- The package manifest contains Vite build scripts but no dedicated automated unit test script. `tests/tests.json` describes AppDeploy UI scenarios rather than a local test runner.
- Confirm the actual authorization model for every route before exposing additional data or write operations. The reconciliation import currently accepts the wallet session token in the request body; prefer Authorization header transport consistently in a reviewed follow-up.
