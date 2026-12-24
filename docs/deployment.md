# Deployment

`.github/workflows/deploy.yml` deploys to Vercel with the Vercel CLI.

| Trigger | Result |
|---|---|
| Pull request | Lint, typecheck, tests and build, then a preview deployment linked from the pull request |
| Push to `main`, or a manual run on `main` | The same gates, then a staged production build, a smoke test, and promotion to the live domain |
| Pull request from a fork or Dependabot | Gates only; these runs have no access to secrets |

## One-time setup

1. Create and link the project from the repository root: `npx vercel link`. Do not connect the Git repository to the project in
   Vercel, or every push deploys twice and the Git deployment skips the gates.
2. In the Vercel project, create a secret under
   **Settings > Deployment Protection > Protection Bypass for Automation**.
3. In GitHub, under **Settings > Environments**, create `preview` and `production`. Restrict `production` to the `main` branch, and add
   required reviewers if releases should wait for approval.
4. Add these secrets to both environments:

| Secret | Value |
|---|---|
| `VERCEL_TOKEN` | Token from the Vercel account settings, scoped to the team, with an expiry date |
| `VERCEL_ORG_ID` | `orgId` in `.vercel/project.json` |
| `VERCEL_PROJECT_ID` | `projectId` in `.vercel/project.json` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | The bypass secret from step 2 |

## City data

The whole city ships with the app: `public/city` holds about 2,560 files, 50 MB, and the browser builds the 3D tiles from them. No object
storage, server code or environment variables are needed. This fits Vercel's CLI upload limit of 100 MB on Hobby (1 GB on Pro);
`tests/city-gen.test.ts` fails if the data grows past 90 MB. Chunks are requested with their content hash and cached as immutable.

A player downloads about 5 MB of city before play and more while travelling, all of which counts towards Vercel's data transfer allowance.
Confirm the data terms in [world data](world-data.md) before publishing: both the public repository and the site distribute this data.

## Rollback

Run `npx vercel rollback <deployment-url>` with the last good production deployment. Later runs of the workflow promote as usual.
