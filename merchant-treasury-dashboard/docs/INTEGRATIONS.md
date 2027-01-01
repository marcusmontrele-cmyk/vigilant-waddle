# Integration inventory

## Coinbase Wallet / Base

The UI uses `@base-org/account` to connect a self-custody wallet. The backend creates short-lived, single-use nonce challenges and verifies signed messages using viem against Base Mainnet (chain ID 8453) or Base Sepolia (84532). The session token is stored in browser session storage; the server stores only its SHA-256 hash.

Wallet verification proves address ownership. It does not authorize token approvals, transactions, transfers, or spending.

## Coinbase Custody

The backend uses `@coinbase/cdp-sdk/auth` to generate request JWTs for read-only Coinbase Custody endpoints. The source includes:
- credential/status inspection
- allowlisted Base Mainnet wallet ownership gate
- custodial account listing
- account balance reads
- explicit read-only response metadata
- transfers disabled

Business verification and Coinbase Business/Prime eligibility may be required. A stored key alone does not prove API access or approval. The source returns distinct guidance for unauthorized and forbidden responses.

## Coinbase Fiat Deposit Destinations

The source implements a Sandbox-only workflow for:
- synthetic customer creation
- customer capability status
- fiat deposit destination creation and refresh
- ACH/Fedwire simulation
- webhook subscription creation
- webhook signature verification and event recording

The code explicitly reports `environment: sandbox` and `productionEnabled: false`. Do not treat a Sandbox simulation as a real bank deposit. Production enablement requires separate Coinbase approval and a separately reviewed implementation.

## Circle

AppDeploy production metadata listed `CIRCLE_API_KEY` and `CIRCLE_ENTITY_SECRET`. The inspected backend source did not contain references to `CIRCLE_` variables, so this source snapshot does not establish an active Circle API integration. The secret values were not accessed or copied.

## AppDeploy

The app imports `@appdeploy/client` in the frontend and `@appdeploy/sdk` in the backend. The backend uses AppDeploy router, database, JSON/error response helpers, and secure secret storage. Realtime subscription routes use AppDeploy websocket/database APIs.

## Other resources and external services

No binary resource uploads were listed in the production resource inventory at export time. No external service credential values, user records, database rows, webhook secrets, or production operational data were exported.
