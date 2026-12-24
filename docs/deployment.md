# Deployment

The game is live at <https://spidey-skyrigger.vercel.app>. Merging to `main` deploys it automatically through `.github/workflows/deploy.yml`.

| Trigger | Result |
|---|---|
| Push or merge to `main`, or a manual run on `main` | Lint, typecheck, tests and build, then a staged production build, a smoke test, and promotion to the live address |
| Pull request | The same checks, then a preview deployment linked from the pull request |
| Pull request from a fork or Dependabot | Checks only; these runs have no access to secrets |

Vercel's own Git builds are off in `vercel.json`, so nothing deploys twice.

## Secrets

The workflow needs three repository secrets. `gh secret set` prompts for the value, so it stays out of the shell history.

| Secret | Value |
|---|---|
| `VERCEL_TOKEN` | A token from <https://vercel.com/account/tokens>, scoped to the team, with an expiry date. Replace it before it expires |
| `VERCEL_ORG_ID` | `orgId` in `.vercel/project.json` |
| `VERCEL_PROJECT_ID` | `projectId` in `.vercel/project.json` |

The Vercel project also needs a secret under **Settings > Deployment Protection > Protection Bypass for Automation**. The smoke test reads it
through the Vercel CLI to get past the login wall on deployment URLs, so it is not stored in GitHub. If it is removed, the smoke test fails.

To require approval before a release, add reviewers to the `production` environment in the GitHub settings.

## Deploy by hand

```bash
npx vercel login
npx vercel --prod
```

This uploads the files in your folder, committed or not, and skips the checks. Use `npx vercel` for a preview.

## Analytics

Vercel Web Analytics counts page views on the deployed site, without cookies. `app/layout.tsx` includes it only when `VERCEL=1` is set during the
build, which the workflow does, so local and CI builds send nothing. Turn it on once under **Analytics** in the Vercel project.

## City data

The whole city ships with the app: `public/city` holds about 2,560 files, 50 MB, and the browser builds the 3D tiles from them. No object
storage, server code or environment variables are needed. This fits Vercel's CLI upload limit of 100 MB on Hobby (1 GB on Pro);
`tests/city-gen.test.ts` fails if the data grows past 90 MB. Chunks are requested with their content hash and cached as immutable.

The trailer in `public/trailer` adds 29 MB to the upload. It is fetched only when a visitor opens **Watch trailer**, and each full view transfers
those 29 MB. `tests/trailer.test.ts` keeps it under 32 MB.

A player downloads about 5 MB of city before play and more while travelling, all of which counts towards Vercel's data transfer allowance.
Confirm the data terms in [world data](world-data.md) before publishing: both the public repository and the site distribute this data.

## Rollback

Run `npx vercel rollback <deployment-url>` with the last good production deployment. Later runs of the workflow promote as usual.
