# VEYRA 2.0 — P0 project storage design

Status: DESIGN COMPLETE / IMPLEMENTATION NOT STARTED
Branch: \`release/veyra-2.0-unification\`
Scope: private project persistence for authenticated owners on the existing Supabase Free project.

## Evidence from the current release branch

- \`api/developer/[...path].js\` authenticates Supabase sessions and performs owner-filtered API-key and usage queries through the server-side service role.
- \`veyra_workspaces\` already provides one workspace per authenticated owner.
- \`src/main.tsx\` currently stores proposals, orders, workspace selections, team data, and employee workspace state in browser \`localStorage\`. The cabinet labels project data as a local demo and explicitly says it is not separated by account/workspace.
- The current proposal record includes title, task, business type/goal, budget range, team, employee task assignments, input/output, criteria, and creation time.
- \`POST /api/v1/requests/run\` deliberately returns \`503 LIVE_REQUESTS_NOT_ENABLED\`. This design does not change that behavior.

## P0 objective

Move saved project/proposal records from device-only demo storage to owner-scoped cloud storage after sign-in. Keep anonymous/local demo mode available. Do not silently upload browser data or merge records between accounts.

## Proposed database object

Add one table, \`public.veyra_projects\`:

| Field | Type | Purpose |
|---|---|---|
| id | uuid | Primary key |
| workspace_id | uuid | Existing owner workspace |
| owner_id | uuid | Supabase Auth owner |
| title | text | Required, 1–160 chars |
| summary | text | Optional short summary, max 2,000 chars |
| payload | jsonb | Structured proposal/project data, bounded by API to 64 KiB |
| status | text | draft / active / archived |
| created_at | timestamptz | Server timestamp |
| updated_at | timestamptz | Server timestamp |
| archived_at | timestamptz | Soft archive timestamp |

Integrity and access:
- Composite foreign key \`(workspace_id, owner_id)\` references the existing workspace owner pair.
- Unique composite key \`(id, workspace_id, owner_id)\` for safe future child relations.
- Index \`(owner_id, updated_at desc)\` and \`(workspace_id, updated_at desc)\`.
- Enable RLS; revoke direct access from \`public\`, \`anon\`, and \`authenticated\`; grant only the service role required table privileges.
- Every server query must include the authenticated \`owner_id\`; workspace ID must be derived server-side, never trusted from request JSON.
- Do not store credentials, API secrets, access tokens, or provider keys inside \`payload\`.

A separate task table is intentionally deferred: current UI tasks are embedded in proposal employee assignments, and no stable independent task lifecycle exists yet. Keep that data in the bounded JSON payload until the UI and task semantics are audited.

## Proposed API contract

All routes require a valid Supabase user session (\`Authorization: Bearer <access_token>\`). Use the existing auth verification and server-only service-role database helper.

- \`GET /api/developer/projects\`: list the signed-in owner's non-archived projects, newest updated first, with pagination/limit capped server-side.
- \`POST /api/developer/projects\`: create a project from validated title, summary, and JSON payload. Derive owner/workspace from the verified session. Require explicit \`approved: true\` for the write.
- \`PATCH /api/developer/projects/:id\`: update only an owner-matching project; validate fields and require \`approved: true\`.
- \`DELETE /api/developer/projects/:id\`: soft archive only, owner-scoped, with explicit confirmation; no irreversible delete in P0.

Validation:
- UUID-check path IDs.
- Reject unknown or malformed fields, oversized payloads, invalid status values, and empty titles.
- Return no-store headers and generic storage errors; never return service-role details.
- Fail closed when Supabase auth/admin configuration is missing or unavailable.
- Add tests for unauthenticated access, cross-owner isolation, workspace derivation, invalid payloads, approval gates, and archive behavior.

## Run history and traces — separate gated phase

Do not create fake AI run records or show a successful run when no provider execution occurred. Keep \`/api/v1/requests/run\` returning 503.

A real run/trace schema and endpoint may be implemented only alongside all of:
1. Provider selection and server-side secret handling.
2. Rate limiting and per-key scope/owner checks.
3. Explicit permission/approval policy for external actions.
4. Durable trace records for request, policy decision, action, result, and failure.
5. Timeouts, idempotency, bounded input/output, and failure handling.
6. Automated tests proving blocked actions remain blocked and cross-owner data cannot be read.

Until then, usage history remains API request usage only, not AI execution history.

## UI integration sequence

1. Preserve current local demo behavior for signed-out visitors.
2. After sign-in, offer an explicit “Import local projects” action; show a count and require confirmation before upload.
3. Fetch cloud projects for the authenticated account and display their cloud/local status distinctly.
4. Never automatically copy localStorage data to a newly signed-in account.
5. Add conflict-safe updates only after a stable project ID and updated_at revision check are implemented.

## Acceptance criteria

- Project data is private to the authenticated owner and workspace.
- No client can supply or override owner_id/workspace_id.
- Anonymous demo still works without Supabase.
- Existing API-key and inquiry flows remain unchanged.
- AI run endpoint remains disabled until the separate runtime gate is satisfied.
- Migration is reviewed and applied explicitly in Supabase; repository presence alone does not mean the database has been migrated.
- Build, API tests, and owner-isolation tests pass before any deployment.
- No merge to \`main\` and no production deployment as part of this P0 work.
