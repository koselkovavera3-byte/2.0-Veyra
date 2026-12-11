# VEYRA AI Runtime P0 — implementation contract

Status: DESIGN ONLY. This document does not enable live requests and does not apply database migrations.

## Guardrail

`POST /api/v1/requests/run` must continue returning `503 LIVE_REQUESTS_NOT_ENABLED` until the complete runtime is implemented, migrations are applied to the intended Supabase project, and runtime tests pass. Do not merge this branch or enable production as part of this task.

## Request contract

- Require `Authorization: Bearer vyr_...` and a valid `Idempotency-Key` UUID.
- Accept a strict JSON object with `agent_key`, `messages`, and bounded generation options only.
- Reject unknown fields, oversized bodies, invalid message roles, missing user message, and unsupported agent keys before provider invocation.
- Never accept owner_id, workspace_id, api_key_id, scopes, quota, provider URL, or model URI from the caller.
- Resolve key by SHA-256 digest and prefix; reject missing, revoked, expired, or insufficient-scope keys.
- Use only the server-configured Yandex adapter. Never return provider credentials or raw provider errors.

## Atomic reservation transaction

The existing schema already provides `veyra_ai_runs.request_id` unique per owner and a usage ledger, but it does not yet provide an atomic run-and-quota reservation operation.

Add a migration that creates a SECURITY DEFINER RPC with an empty search_path and EXECUTE granted only to service_role. In one database transaction it must:

1. Lock on the workspace (or another stable quota bucket) using a transaction-scoped advisory lock.
2. Re-check the API key is active, unexpired, owned by the resolved owner/workspace, and has `requests:run`.
3. Check idempotency using the owner + client idempotency UUID. If an earlier run exists, return that run without charging a second unit or invoking the provider again.
4. Enforce a server-supplied quota limit against committed usage for the defined quota window. The limit and window must be selected by product configuration, never supplied by the caller.
5. Insert the `queued` run, initial Trace event, and one usage reservation row atomically.
6. Return only the run ID, request ID, and whether this was a replay.

Add a unique constraint/index for the usage reservation identity so retries cannot double-charge. The RPC must not trust owner/workspace values from HTTP input; the API handler supplies values only after server-side key lookup. Document the quota window and limit before implementation; do not silently invent a paid plan or charge model.

## Execution lifecycle

1. After reservation succeeds, append `started` event and transition `queued -> running`.
2. Call `generateWithYandex` with validated messages and bounded options.
3. On success, persist bounded input/output summaries, provider model/usage metadata, `succeeded`, completion time, and a Trace event.
4. On provider failure/timeout, persist a sanitized stable error code, `failed`, completion time, and a Trace event. Do not store secrets or full sensitive prompts in Trace.
5. Return the result only after persistence succeeds. If persistence fails after provider execution, return a safe server error and retain the reservation/run for reconciliation; never retry the provider blindly.
6. Update API-key last-used metadata without exposing key material.

## Replay and failure rules

- Same owner + same idempotency key: return the existing run state/result; never start a second provider call.
- Same idempotency key from another owner: independent namespace.
- Invalid/revoked/expired key: reject before reservation.
- Quota exhausted: reject before provider invocation.
- Provider timeout/error: one failed run, one reserved usage unit according to the documented quota policy.
- Database unavailable: fail closed; no provider call.
- Unknown agent or unsupported tool/action: reject; no implicit tool execution.

## Required tests before enabling

- Missing/malformed authorization and invalid key.
- Revoked, expired, and wrong-scope keys.
- Unknown request fields, body/message bounds, invalid roles.
- Concurrent requests at quota boundary: never exceed the limit.
- Concurrent same-idempotency requests: exactly one reservation and at most one provider call.
- Provider success, provider timeout, provider non-2xx, malformed provider response.
- DB reservation failure: provider is not called.
- Trace persistence failure after provider response: no blind provider retry.
- Owner isolation for run and event reads.
- Route remains fail-closed when any runtime dependency is absent.

## Release gates

- CI unit/integration tests pass.
- SQL migration is actually applied to the intended Supabase project and schema/RLS/grants are verified there.
- A controlled non-production end-to-end request is proven with a test key and a minimal test prompt.
- Trace and usage records are read back and owner isolation is tested.
- Only then propose a separate explicit production-enablement decision.

## Current verified baseline

- Yandex adapter exists at `api/lib/yandex-provider.js`, but is not wired to the run endpoint.
- Trace read APIs exist; current migration grants writes only to service_role.
- `POST /api/v1/requests/run` currently returns `503 LIVE_REQUESTS_NOT_ENABLED`.
- Presence of environment variables is not proof of provider or database connectivity.
