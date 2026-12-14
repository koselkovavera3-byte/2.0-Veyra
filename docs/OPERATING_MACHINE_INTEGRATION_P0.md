# VEYRA Operating Machine Integration — P0

Status: IN PROGRESS  
Target branch: `feat/operating-machine-integration-p0`  
Baseline: `feat/employee-profiles-p1` at `ad0e68ef325d3456594769801df32427e8114991`  
Audit date: 2026-12-14

## Product boundary

VEYRA 2.0 remains the product frontend: marketplace, employee profiles, team builder, workspace UI and Developer Access. The separate `VEYRA` repository is the source of the supervised AI-work runtime pattern. The integration must not replace the React interface with the older HTML Studio.

Target workflow:

`Business Request → Employee Context → AI Work → Permission → Result → Trace → Response`

P0 scope is authenticated text generation and traceable results. External actions (sending messages, CRM writes, payments, publishing) remain OUT OF SCOPE until each connector has a permission model, approval step, execution receipt and end-to-end verification.

## Read-only baseline evidence

### VEYRA 2.0 frontend/API

- React + Vite + TypeScript frontend; current package scripts include `build` and `test:developer-api`.
- `src/DeveloperAccess.tsx` contains Supabase Auth login/signup and keeps access/refresh tokens in sessionStorage for that component.
- `api/developer/[...path].js` implements owner-scoped API-key create/list/revoke and usage history through Supabase service-role access on the server.
- API keys are stored as SHA-256 hashes; the raw key is returned only at creation.
- `api/v1/[...path].js` re-exports the developer handler.
- `POST /api/v1/requests/run` currently returns `503 LIVE_REQUESTS_NOT_ENABLED`. This is an intentional fail-closed boundary, not a working AI endpoint.
- Main marketplace/workspace state in `src/main.tsx` is substantially localStorage-backed. It is not yet a multi-tenant authenticated task workspace.
- The existing migration creates workspaces, API keys and a usage ledger with RLS enabled and grants server-side service_role access. It does not create a durable trace table or an atomic API rate-limit function.
- `api/health.js` reports environment presence only; it does not prove credentials, migrations, auth or provider calls work.

### VEYRA runtime repository

- `server/src/server.js` contains an authenticated `POST /api/studio/tasks/run` route requiring a Supabase user token and `approved: true`.
- It rate-limits authenticated AI runs and fails closed if the limiter is unavailable.
- `server/src/workflow.js` validates request/context, creates a trace, calls the provider and finalizes the trace.
- `server/src/provider.js` currently supports the OpenAI Responses API only. It generates text and explicitly does not perform external business actions.
- Runtime traces are in-memory unless the Cloudflare Durable Object binding is available; this is not durable trace storage for a standard Vercel deployment.
- Runtime config defaults to demo mode. A live provider key and `VEYRA_DEMO_MODE=false` are required for live text generation.

## Integration decision

Do not copy the old Express website or claim the existing frontend workspace is production-authenticated. Integrate in layers:

1. Keep the existing React UI and Developer Access.
2. Implement the API-key request route behind the existing `/api/v1/requests/run` endpoint, with server-side key validation, scope validation, explicit approval, request limits, provider configuration checks and sanitized trace metadata.
3. Add durable trace storage and an atomic rate-limit mechanism before enabling live provider calls.
4. Add UI task execution only after there is a real authenticated user/session path and durable task ownership. Do not silently use demo localStorage records as production tasks.
5. Keep external action execution disabled until a separate permissioned connector contract is implemented.

## Implementation progress

Status: PARTIAL — code is present on the feature branch; live runtime is not enabled.

Implemented in this branch:
- `POST /api/v1/requests/run` validates the hashed API key, active state and `requests:run` scope.
- Every run requires `approved: true`; unsupported providers, demo mode and missing secrets fail closed.
- The current provider adapter uses the OpenAI Responses API only and is configured with server-side `VEYRA_AI_API_KEY`, `VEYRA_AI_MODEL` and optional `VEYRA_AI_BASE_URL`.
- Supabase RPC functions atomically admit up to 5 requests per API key per minute, create a durable trace and usage row, and finalize their status.
- `GET /api/developer/traces/:traceId` returns trace metadata only to its authenticated owner.
- Tests cover provider-off, approval, scope, successful text generation, rate limiting and cross-owner trace isolation.

Still blocked / not verified:
- The new migration has not been applied to the user's Supabase project.
- Production/preview secrets and provider compatibility have not been verified. A Yandex-specific provider adapter is not implemented by this OpenAI Responses adapter.
- The marketplace/workspace UI still has localStorage-backed demo data; this branch does not yet make it a multi-tenant task workspace.
- No external action connector is implemented.

## Release gates

- [ ] API key authentication rejects malformed, expired and revoked keys.
- [ ] API key scopes are checked server-side.
- [ ] Missing approval returns 403 before any provider call.
- [ ] Missing provider configuration returns 503; no demo result is represented as live.
- [ ] Rate limiting is atomic and fails closed.
- [ ] Trace metadata is durable, owner-scoped and sanitized; request body, raw key and provider secret are never stored.
- [ ] Usage records are owner-scoped and do not contain prompt/output bodies.
- [ ] Tests cover auth, approval, scope, expiry, revocation, provider failure, rate limit, trace failure and cross-owner isolation.
- [ ] Build and tests pass in CI.
- [ ] Preview runtime smoke test confirms actual deployment configuration before any live claim.

## Explicit non-goals for this P0

- No design rewrite or replacement of the marketplace.
- No migration of old HTML Studio pages.
- No payment/billing activation.
- No new paid database, hosting or infrastructure.
- No external message sending, CRM mutation or other business action.
- No production claim based only on code, environment-variable presence or a successful build.
