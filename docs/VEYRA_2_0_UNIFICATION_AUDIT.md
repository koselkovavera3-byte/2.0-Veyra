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
| Personal cabinet | Local browser workspace, history and employee subscription records; developer cabinet now lists cloud projects and offers explicit import | PARTIAL — main workspace data remains local until imported; cloud schema must be applied |
| Developer access | `src/DeveloperAccess.tsx` uses Supabase Auth, API-key endpoints, cloud project list and explicit local import | PARTIAL — requires valid deployment configuration and applied migration |
| Live AI execution | UI explicitly labels several flows as demo; no successful live model execution was verified in this audit | MISSING / NOT VERIFIED |

## CI evidence

At commit `28486defc4569528c333994900af7a626c00b9a0`, GitHub Actions run `48842692759` reported `VEYRA CI` as completed with conclusion `success`. The `TypeScript, build and developer API tests` job completed successfully, including `npm run test:developer-api` and `npm run build`.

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
- Migration `202612090001_veyra_developer_api_p0.sql` creates workspaces, API-key registry, usage ledger, RLS policies and active-key limit.
- New migration `202612110001_veyra_projects_p0.sql` defines owner-scoped project storage, workspace ownership FK, RLS and an owner/source-key unique constraint for idempotent imports. It is committed but has NOT been confirmed applied in Supabase.
- The other migrations cover public inquiries and admin inbox/archive, not user workspace projects or AI run history.

### Updated statuses

| Capability | Status | Evidence |
|---|---|---|
| Developer sign-in and API-key management code | PARTIAL | Routes and UI exist; live Supabase configuration/migrations not verified here |
| API-key validation | PARTIAL | Validation route exists; live database integration not verified |
| AI request execution | BLOCKED / intentionally disabled | `/api/v1/requests/run` returns 503 |
| Usage history | PARTIAL | Read endpoint and table exist; populated usage requires an execution path that is currently disabled |
| Cloud projects / persistent workspace | PARTIAL | Owner-scoped GET/POST/PATCH/archive API and cloud project listing/import UI added; migration is committed but not applied/verified in Supabase |
| Run history / trace runtime | MISSING | No AI execution route or run-history table in the inspected API/migrations |

### Project persistence implementation update

- Added `GET /api/developer/projects`, `POST /api/developer/projects`, `PATCH /api/developer/projects/:id`, and soft-archive `DELETE /api/developer/projects/:id`.
- Every query is filtered by the authenticated owner; workspace ID is derived server-side. Writes require explicit approval. Payloads are size-bounded and client-supplied ownership fields are rejected.
- Added `source_key` idempotency for local imports so retries do not duplicate the same proposal/order for the same owner.
- Developer cabinet now lists cloud projects and offers an explicit import action for local `veyra-demo-proposals` and `veyra-demo-orders`. Import does not run automatically. Client profile, subscriptions, favorites and other local browser state are not included.
- Added tests for owner isolation, approval, malformed inputs, archive confirmation and idempotent imports.
- CI for commit `28486defc4569528c333994900af7a626c00b9a0` passed. Production and `main` remain unchanged.

### Remaining release gates

1. Apply `supabase/migrations/202612110001_veyra_projects_p0.sql` in the intended Supabase project and verify the table/constraints/RLS. Repository commit alone does not migrate the database.
2. Verify cloud project listing and one controlled import against the real Supabase project, then retry import to prove duplicate protection.
3. Run browser QA for signed-in and signed-out states.
4. Run history / trace runtime remains MISSING. Do not enable AI execution merely by changing the 503 response: rate limiting, provider execution, permission checks, trace persistence, and failure handling must be implemented and tested first.


## AI run history / Trace foundation update

- Added migration `202612110002_veyra_ai_trace_p0.sql` defining owner-scoped AI run and event tables, bounded summaries/metadata, lifecycle status constraints, indexes, composite ownership foreign keys and service-role-only writes.
- Added read-only authenticated endpoints: `GET /api/developer/runs` and `GET /api/developer/runs/:id/events`. Event reads first verify that the parent run belongs to the authenticated user.
- Added tests for owner filtering, read-only behavior, and preventing event access when the parent run is not owned by the caller.
- This is storage/API foundation only. No run creation endpoint, provider execution, synthetic records, UI history claim, or live AI execution is enabled. Migration application and runtime verification remain pending.


### Trace developer UI update

- Developer cabinet now loads the latest 50 owner-scoped AI run records from `GET /api/developer/runs`.
- Each run can be expanded to load its event timeline from `GET /api/developer/runs/:id/events`; the API verifies ownership of the parent run before returning events.
- Empty history is explicitly described as no real runs yet. The UI does not create synthetic events or imply that AI execution is active.
- The Trace event UI and newline correction passed CI at commit `7469f31cd2f6059e82b103a7aa5aba749e880507`, run `48843900308`: developer API tests and production build both succeeded.
- Run creation and provider execution remain disabled. `POST /api/v1/requests/run` still returns HTTP 503 `LIVE_REQUESTS_NOT_ENABLED`.
- Supabase migrations `202612110001_veyra_projects_p0.sql` and `202612110002_veyra_ai_trace_p0.sql` remain committed but their application to the target project has not been confirmed. No live database/browser verification is claimed.


### Safe AI runtime preflight audit (2026-12-11)

Read-only review of the current release branch after Trace UI completion:

- `POST /api/v1/requests/run` remains a deliberate fail-closed 503 response. No request body is accepted for execution and no provider is called.
- `api/v1/[...path].js` only re-exports the developer API handler; it is not an independent AI runtime.
- The inspected server handler contains API-key validation and read-only Trace endpoints, but no run-creation/event-write path, atomic rate limiter, provider adapter, or permission policy for agent tools.
- `package.json` has no installed Yandex SDK; the inspected server code has no Yandex endpoint/model configuration. `VEYRA_AI_API_KEY` appears in the health endpoint only as an environment-presence check. This does not establish which provider or API format the key belongs to.
- The health endpoint intentionally reports `environment_present_not_verified`; it does not prove provider authentication, database connectivity, or migration application.
- The last known CI run for Trace UI commit `7469f31cd2f6059e82b103a7aa5aba749e880507` is run `48843900308`, completed successfully.

#### Runtime enablement blockers

1. Confirm the target Supabase project and apply the two committed migrations for cloud projects and AI Trace; then verify the resulting tables, constraints and RLS against the live project.
2. Confirm the intended AI provider and its exact API contract. Do not infer Yandex compatibility from the presence of a generic API key.
3. Implement an atomic server-side rate/quota gate and idempotency before provider invocation.
4. Implement run/event persistence with owner/workspace binding, explicit agent/tool permissions, bounded input/output, timeout and sanitized failure handling.
5. Add mocked provider, quota exhaustion, duplicate request, permission denial, provider timeout/failure and trace-persistence tests.
6. Keep the 503 kill switch until the above checks pass and a controlled end-to-end test is completed.

No production, main-branch, Supabase, or deployment settings were changed during this audit.


### Yandex AI Studio adapter foundation

- Added an isolated server-side adapter at `api/lib/yandex-provider.js` for the official OpenAI-compatible Chat Completions endpoint `https://ai.api.cloud.yandex.net/v1/chat/completions`.
- Uses `Authorization: Api-Key …`, `OpenAI-Project: <folder_ID>`, and model URI `gpt://<folder_ID>/yandexgpt/latest`, following the [official Yandex AI Studio basic request guide](https://yandex.cloud/en/docs/ai-studio/operations/generation/completions-basic).
- Server environment: `YANDEX_API_KEY` (or legacy `VEYRA_AI_API_KEY`) and `YANDEX_FOLDER_ID`; optional `YANDEX_MODEL`. The folder ID is required and is not interchangeable with the API key.
- Adapter validates roles, message count and input size; bounds generation options; applies a timeout; and maps provider/network failures to sanitized error codes.
- Added mocked tests for request shape, missing configuration, invalid input, input bounds, and sanitized provider errors.
- The adapter is NOT connected to `POST /api/v1/requests/run`. The route remains fail-closed with HTTP 503; no live provider call, database write, or production enablement has occurred. Rate/quota gating, idempotency, explicit agent/tool permissions, Trace writes, and end-to-end checks remain release blockers.
