-- VEYRA AI Runtime P0: align idempotency uniqueness with reservation lookup scope.
-- The reservation RPC looks up by owner_id + workspace_id + idempotency_key.
-- Replace the older owner-only unique index so the same UUID may safely be used
-- in two distinct workspaces owned by the same account.

drop index if exists public.veyra_ai_runs_owner_idempotency_uidx;

create unique index if not exists veyra_ai_runs_owner_workspace_idempotency_uidx
  on public.veyra_ai_runs(owner_id, workspace_id, idempotency_key)
  where idempotency_key is not null;
