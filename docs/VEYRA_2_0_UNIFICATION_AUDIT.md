# VEYRA 2.0 unification audit

Date: 2026-12-11

## Working branch

- Branch: `release/veyra-2.0-unification`
- Baseline: `feat/employee-profiles-p1`
- This is an isolated release candidate. Do not treat it as production.

## Verified in the current branch

| Area | Evidence | Status |
|---|---|---|
| AI employee catalog | `src/employees.ts` contains 32 employee records | DONE |
| Marketplace page | `page === "catalog"`, category filters, search, favorites and employee comparison in `src/main.tsx` | DONE |
| Service packages | Service marketplace and six service formats are rendered from the catalog page | DONE |
| Employee subscriptions | 1, 6 and 12 month plans; local demo request records | PARTIAL — no payment or automatic activation |
| VI helper | VI state and page guidance are present in `src/main.tsx` | DONE — site guidance, not proof of autonomous execution |
| Team builder | Project brief and team selection are present | PARTIAL — demo workflow |
| Personal cabinet | Local browser workspace, history and employee subscription records | PARTIAL — not cloud-synced |
| Developer access | `src/DeveloperAccess.tsx` uses Supabase Auth and developer API endpoints | PARTIAL — requires valid deployment configuration and backend |
| Live AI execution | UI explicitly labels several flows as demo; no successful live model execution was verified in this audit | MISSING / NOT VERIFIED |

## CI evidence

At commit `ad0e68ef325d3456594769801df32427e8114991`, GitHub Actions reported the `VEYRA CI` workflow as completed with conclusion `success`. The job was named `TypeScript, build and developer API tests`.

This CI result applies to that commit, not automatically to later commits.

## Integration comparison

The branch `feat/marketplace-enhancement-integration` is divergent from this release branch (47 commits ahead and 368 behind at audit time). Its diff touches `index.html`, `src/employees.ts`, `src/main.tsx`, `src/style.css`, `vercel.json`, and the build workflow.

The branch `integration/marketplace-p0` is also divergent (108 ahead and 368 behind) and changes the same application files plus README and an API audit document.

Do not merge either branch wholesale. The current release already contains the employee catalog, marketplace filters, favorites, comparison, service packages, subscription plans, VI helper, builder and cabinet. Port only a separately verified missing behavior after checking its server/API dependencies.

## Release gate

1. Keep production and the original feature branches unchanged.
2. Identify one missing marketplace behavior at a time.
3. Check frontend, server route, permissions, environment variables and tests together.
4. Commit to this isolated branch.
5. Require CI success for the new commit before creating a release PR.
6. Do not enable payments or claim live AI execution until those paths are verified end-to-end.


## Backend verification update

Inspected the actual server routes and Supabase migrations on this branch:

- `api/developer/[...path].js` implements Supabase Auth verification, owner-scoped API-key listing/creation/revocation, usage-history reads, and API-key validation.
- `api/v1/[...path].js` is only a re-export of the developer handler.
- `POST /api/v1/requests/run` deliberately returns HTTP 503 with `LIVE_REQUESTS_NOT_ENABLED`. It does not execute an AI request.
- `api/health.js` reports environment-variable presence, explicitly not successful provider, database, or migration verification.
- Migration `202612090001_veyra_developer_api_p0.sql` creates workspaces, API-key registry, usage ledger, RLS policies and active-key limit. It does not create project/task/run-history storage.
- The other migrations cover public inquiries and admin inbox/archive, not user workspace projects or AI run history.

### Updated statuses

| Capability | Status | Evidence |
|---|---|---|
| Developer sign-in and API-key management code | PARTIAL | Routes and UI exist; live Supabase configuration/migrations not verified here |
| API-key validation | PARTIAL | Validation route exists; live database integration not verified |
| AI request execution | BLOCKED / intentionally disabled | `/api/v1/requests/run` returns 503 |
| Usage history | PARTIAL | Read endpoint and table exist; populated usage requires an execution path that is currently disabled |
| Cloud projects / persistent workspace | MISSING | No project persistence route or project table in the inspected API/migrations |
| Run history / trace runtime | MISSING | No AI execution route or run-history table in the inspected API/migrations |

Next implementation target should be a separately scoped P0 design for project persistence and trace/run records, followed by tests and review. Do not enable AI execution merely by changing the 503 response: rate limiting, provider execution, permission checks, trace persistence, and failure handling must be implemented and tested first.
