# Merchant Treasury Dashboard

AppDeploy-hosted merchant treasury workspace mirrored from the AppDeploy production source snapshot into GitHub for version control and review.

## Deployment references

- App: Merchant Treasury Dashboard
- AppDeploy app ID: `merchant-treasury-dashboard-orn9z1`
- Production: https://merchant-treasury-dashboard-orn9z1.v2.appdeploy.ai/
- AppDeploy management: https://dashboard.appdeploy.ai/
- Snapshot version imported: `1798840654460`
- GitHub import branch: `import/merchant-treasury-dashboard`

This repository copy is a source backup and review baseline. GitHub commits do not automatically update AppDeploy. No deployment or production configuration was changed by this import.

## Stack

- React 19 + TypeScript
- Vite 8
- Tailwind CSS 3 / PostCSS
- Base Account SDK
- Coinbase CDP SDK authentication/JWT helpers
- viem for Base chain signature verification
- AppDeploy SDK for backend APIs, database, and secret storage
- Lucide React icons

## Project layout

- `src/App.tsx` — dashboard shell, navigation, wallet connection and ownership verification, sample overview/activity and approval UX
- `src/components/CoinbaseCustodyPanel.*` — Coinbase Custodial API status and read-only account/balance panel
- `src/components/CoinbaseFiatDepositsPanel.*` — Coinbase fiat deposit destination Sandbox workflow
- `src/components/ReconciliationPanel.*` — CSV validation/import and owner-private reconciliation ledger
- `backend/index.ts` — wallet auth, reconciliation, Coinbase custody and Sandbox fiat endpoints/webhooks
- `backend/realtime*.ts` — realtime subscription routes and disconnect cleanup
- `tests/tests.json` — AppDeploy UI acceptance scenarios
- `docs/` — integration, environment, deployment and security notes

## Local development

The AppDeploy-hosted source uses AppDeploy runtime packages `@appdeploy/client` and `@appdeploy/sdk`. Local execution requires an AppDeploy-compatible environment or the corresponding SDK packages and configuration. Do not assume that `npm run dev` alone supplies backend services or secrets.

```bash
npm install
npm run build
npm run dev
```

Scripts currently present: `dev`, `build`, `preview`. There is no configured automated unit-test script in the imported package manifest; `tests/tests.json` is an AppDeploy UI test specification.

## Important operating boundaries

- Wallet login uses a one-time signed message. It is not a transaction authorization.
- Coinbase Custody routes are intended to be read-only. Transfers are disabled in the source.
- Coinbase fiat deposit workflows are Sandbox-only; production is explicitly disabled in the source.
- Treasury approvals shown in the main dashboard are demo/sample UX and do not execute payments.
- CSV imports are wallet-owner-scoped records. A CSV row is not proof of bank, blockchain, or Coinbase settlement.
- Never commit API keys, secrets, signing material, personal data, customer records, or wallet session tokens.
- Keep human approval mandatory for any future financial action.

See [Integration notes](docs/INTEGRATIONS.md), [AppDeploy details](docs/APPDEPLOY.md), [Security notes](docs/SECURITY.md), and [.env.example](.env.example).
