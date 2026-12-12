import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/migrations/202612120001_veyra_ai_runtime_reservation_p0.sql", import.meta.url),
  "utf8",
);
const idempotencyScope = readFileSync(
  new URL("../supabase/migrations/202612120004_veyra_ai_runtime_idempotency_workspace_scope.sql", import.meta.url),
  "utf8",
);
const route = readFileSync(
  new URL("../api/developer/[...path].js", import.meta.url),
  "utf8",
);
const runtime = readFileSync(
  new URL("../api/lib/ai-runtime.js", import.meta.url),
  "utf8",
);

test("AI reservation idempotency uniqueness matches owner + workspace lookup scope", () => {
  assert.match(migration, /where r\.owner_id = p_owner_id[\s\S]*r\.workspace_id = p_workspace_id[\s\S]*r\.idempotency_key = p_idempotency_key/);
  assert.match(idempotencyScope, /drop index if exists public\.veyra_ai_runs_owner_idempotency_uidx/);
  assert.match(idempotencyScope, /create unique index if not exists veyra_ai_runs_owner_workspace_idempotency_uidx[\s\S]*owner_id, workspace_id, idempotency_key/);
});

test("AI reservation serializes quota checks and enforces the configured window", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /sum\(u\.units\)/);
  assert.match(migration, /p_quota_window_seconds/);
  assert.match(migration, /AI_REQUEST_QUOTA_EXCEEDED/);
});

test("reservation atomically creates run, initial trace event, and usage ledger entry", () => {
  assert.match(migration, /insert into public\.veyra_ai_runs/);
  assert.match(migration, /insert into public\.veyra_ai_run_events/);
  assert.match(migration, /insert into public\.veyra_api_usage/);
  assert.match(migration, /grant execute on function public\.veyra_reserve_ai_run[\s\S]*to service_role/);
  assert.match(migration, /from public, anon, authenticated/);
});

test("live AI route dispatches to a runtime that remains fail-closed by default", () => {
  assert.match(route, /if \(pathname === "\/api\/v1\/requests\/run"\)\s*\{\s*return handleAiRun\(req, res\);/);
  assert.match(runtime, /VEYRA_AI_RUNTIME_ENABLED !== "true"[\s\S]*LIVE_REQUESTS_NOT_ENABLED/);
});

const lifecycle = readFileSync(
  new URL("../supabase/migrations/202612120002_veyra_ai_runtime_lifecycle_p0.sql", import.meta.url),
  "utf8",
);

test("AI run lifecycle allows only queued-to-running claim", () => {
  assert.match(lifecycle, /status = 'running'[\s\S]*where id = p_run_id[\s\S]*status = 'queued'[\s\S]*started_at is null[\s\S]*completed_at is null/);
  assert.match(lifecycle, /insert into public\.veyra_ai_run_events/);
});

test("AI run completion is owner-scoped and terminal exactly once", () => {
  assert.match(lifecycle, /where id = p_run_id[\s\S]*owner_id = p_owner_id[\s\S]*status = 'running'[\s\S]*completed_at is null/);
  assert.match(lifecycle, /status = v_status[\s\S]*completed_at = pg_catalog\.now\(\)/);
  assert.match(lifecycle, /revoke all on function public\.veyra_finish_ai_run[\s\S]*from public, anon, authenticated/);
});

const recovery = readFileSync(
  new URL("../supabase/migrations/202612120003_veyra_ai_runtime_lease_recovery_p0.sql", import.meta.url),
  "utf8",
);

test("AI run claims receive a bounded lease and completion clears it", () => {
  assert.match(recovery, /lease_expires_at = pg_catalog\.now\(\) \+ interval '120 seconds'/);
  assert.match(recovery, /completed_at = pg_catalog\.now\(\),\s*lease_expires_at = null/);
});

test("expired AI runs are owner/workspace scoped, locked safely, and never auto-retried", () => {
  assert.match(recovery, /r\.owner_id = p_owner_id[\s\S]*r\.workspace_id = p_workspace_id/);
  assert.match(recovery, /for update skip locked/);
  assert.match(recovery, /p_limit < 1 or p_limit > 100/);
  assert.match(recovery, /r\.lease_expires_at <= pg_catalog\.now\(\)/);
  assert.match(recovery, /AI_RUN_LEASE_EXPIRED/);
  assert.match(recovery, /'retry', false/);
  assert.match(recovery, /grant execute on function public\.veyra_recover_expired_ai_runs[\s\S]*to service_role/);
  assert.match(runtime, /rpc\/veyra_recover_expired_ai_runs/);
});
