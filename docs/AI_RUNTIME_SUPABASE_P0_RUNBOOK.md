# VEYRA AI Runtime P0 — Supabase migration runbook

Status: prepared for operator review. This document does not apply migrations or enable live AI.

## Safety boundary

- Keep `VEYRA_AI_RUNTIME_ENABLED` unset or set to `false`.
- Never paste API keys, publishable keys, service-role keys, access tokens, or database passwords into chat.
- Apply only to the intended Supabase project after confirming its project name and region in the dashboard.
- Use the repository migration files as the source of truth. Do not copy SQL from chat history.
- Take/confirm a recoverable database backup before applying schema changes.
- Apply migrations in timestamp order. Do not skip earlier prerequisites.

## Relevant migration order

Apply the repository migrations in timestamp order, including prerequisites:

1. `202612090001_veyra_developer_api_p0.sql` — workspaces, API keys, usage ledger.
2. `202612110001_veyra_projects_p0.sql` — developer projects (unrelated to runtime, but part of the existing schema set).
3. `202612110002_veyra_ai_trace_p0.sql` — AI runs and run events.
4. `202612120001_veyra_ai_runtime_reservation_p0.sql` — idempotency and atomic quota reservation.
5. `202612120002_veyra_ai_runtime_lifecycle_p0.sql` — queued/running/terminal transitions.
6. `202612120003_veyra_ai_runtime_lease_recovery_p0.sql` — 120-second execution lease and stale-run recovery.
7. `202612120004_veyra_ai_runtime_idempotency_workspace_scope.sql` — aligns the unique idempotency index with owner + workspace lookup scope.

Also apply any earlier prerequisite migrations in the repository that have not yet been applied (for example inquiries/admin migrations) according to their timestamps. Do not reapply manually if the Supabase migration history already records them.

## Read-only preflight

Run this first in Supabase SQL Editor. It only inspects schema metadata.

```sql
select
  to_regclass('public.veyra_workspaces') as workspaces,
  to_regclass('public.veyra_projects') as projects,
  to_regclass('public.veyra_api_keys') as api_keys,
  to_regclass('public.veyra_api_usage') as api_usage,
  to_regclass('public.veyra_ai_runs') as ai_runs,
  to_regclass('public.veyra_ai_run_events') as ai_run_events;

select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'veyra_workspaces', 'veyra_projects', 'veyra_api_keys', 'veyra_api_usage',
    'veyra_ai_runs', 'veyra_ai_run_events'
  )
order by c.relname;

select
  has_table_privilege('service_role', 'public.veyra_projects', 'SELECT') as service_role_can_select_projects,
  has_table_privilege('service_role', 'public.veyra_projects', 'INSERT') as service_role_can_insert_projects,
  has_table_privilege('authenticated', 'public.veyra_projects', 'SELECT') as authenticated_can_select_projects,
  has_table_privilege('anon', 'public.veyra_projects', 'SELECT') as anon_can_select_projects;

select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'veyra_reserve_ai_run', 'veyra_claim_ai_run',
    'veyra_finish_ai_run', 'veyra_recover_expired_ai_runs'
  )
order by p.proname;
```

Expected:
- All six tables exist, including `veyra_projects` for the cloud project cabinet.
- RLS is enabled on all six tables.
- `service_role_can_select_projects` and `service_role_can_insert_projects` are true; `authenticated_can_select_projects` and `anon_can_select_projects` are false.
The four Runtime RPC functions are intentionally checked after the Runtime migrations, not as a prerequisite to applying them. Their absence at this stage is expected if migrations 001–003 have not yet been applied.

If any expected baseline table, RLS setting, or project privilege differs, stop. Do not apply Runtime migrations or enable the runtime. Capture the SQL error or non-secret query output and investigate before continuing.

## Post-migration verification

After applying the ordered migrations, verify the Runtime RPC functions and their execution grants:

```sql
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'veyra_reserve_ai_run', 'veyra_claim_ai_run',
    'veyra_finish_ai_run', 'veyra_recover_expired_ai_runs'
  )
order by p.proname;
```

Expected: all four functions exist; `anon_can_execute` and `authenticated_can_execute` are false; `service_role_can_execute` is true for each function.

If any function or grant differs, stop and investigate. Do not enable the runtime.



After applying the ordered migrations, run the preflight again and verify the lease column and index:

```sql
select column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'veyra_ai_runs'
  and column_name in ('idempotency_key', 'lease_expires_at')
order by column_name;

select indexname
from pg_indexes
where schemaname = 'public'
  and tablename = 'veyra_ai_runs'
  and indexname in (
    'veyra_ai_runs_owner_workspace_idempotency_uidx',
    'veyra_ai_runs_expired_lease_idx'
  )
order by indexname;
```

Expected:
- `idempotency_key` is `uuid`.
- `lease_expires_at` is `timestamp with time zone`.
- Both indexes are present: `veyra_ai_runs_owner_workspace_idempotency_uidx` and `veyra_ai_runs_expired_lease_idx`.

## Not yet authorized / not yet proven

Even after migrations are applied, live execution remains disabled until a separate non-production integration test verifies:
- API key authentication and revocation/expiry behavior.
- Reservation, quota accounting, idempotency replay, and owner/workspace isolation.
- Claim, Yandex provider call, finish, and Trace read-back.
- Provider timeout/error handling and stale lease recovery.
- No cross-owner data exposure.

Do not set `VEYRA_AI_RUNTIME_ENABLED=true`, deploy/merge to production, or run real customer requests as part of this migration step.
