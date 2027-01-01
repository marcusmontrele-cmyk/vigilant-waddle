# AppDeploy deployment and source details

## Application

- Name: Merchant Treasury Dashboard
- App ID: `merchant-treasury-dashboard-orn9z1`
- Production URL: https://merchant-treasury-dashboard-orn9z1.v2.appdeploy.ai/
- Preview app ID: `83fa264eb33d408493`
- Preview URL: https://83fa264eb33d408493.preview.v2.appdeploy.ai
- Preview management: https://dashboard.appdeploy.ai/my/dashboard/merchant-treasury-dashboard-orn9z1/preview
- Imported source snapshot version: `1798840654460`

There are other AppDeploy apps in the account with similar names. This repository import targets the production app ID above, not the older demo dashboard or the separate Merchant Payment Tracker.

## AppDeploy source files

The application source is under `merchant-treasury-dashboard/`. The UI test scenario file is `tests/tests.json`. AppDeploy deployment configuration, runtime secrets, database contents, users, and live operational state are not exportable as ordinary source files and are not represented as a complete infrastructure backup in this repository.

## Existing production secret metadata

At the time of inspection, AppDeploy listed these production secret names:

- `CIRCLE_API_KEY`
- `CIRCLE_ENTITY_SECRET`

Secret values were not read or exported.

The current backend source checks for these Coinbase secret names, but they were not present in the production secret-name inventory at the time of inspection:

- `CDP_API_KEY_ID`
- `CDP_API_KEY_SECRET`
- `CDP_CUSTODY_ALLOWED_WALLET`
- `CDP_SANDBOX_API_KEY_ID`
- `CDP_SANDBOX_API_KEY_SECRET`
- `CDP_FIAT_ALLOWED_WALLET`

This means the repository contains the Coinbase integration code, but the corresponding production secret slots were not evidenced by the inspected AppDeploy inventory. Configure them through AppDeploy's secure secret-entry flow; never add their values to GitHub.

## Resources

The AppDeploy production resource inventory returned no separately uploaded binary resource paths. The imported source includes the app's text assets and CSS. If the app later uses uploaded logos, images, fonts, or other binary files, add them to the repository only through an authorized export and retain their original licensing information.

## Deploying changes

This import did not create a GitHub Actions workflow or connect a GitHub-to-AppDeploy deployment hook. Review code and tests first. AppDeploy deployment remains a separate, explicit operation. Before production changes, use AppDeploy Preview, verify backend and frontend behavior, check secret availability, and obtain production approval.
