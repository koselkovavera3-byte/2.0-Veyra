import { createHash, randomBytes } from "node:crypto";
import { handleAiRun } from "../lib/ai-runtime.js";

const json = (res, status, body) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  return res.status(status).json(body);
};
const env = () => ({
  url: process.env.SUPABASE_URL || "",
  publicKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "",
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
});
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

async function authUser(req, config) {
  const authorization = req.headers.authorization || "";
  if (!authorization.startsWith("Bearer ") || !config.url || !config.publicKey) return null;
  const response = await fetch(new URL("/auth/v1/user", config.url), {
    headers: { apikey: config.publicKey, authorization },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    const error = new Error("SUPABASE_AUTH_REQUEST_FAILED");
    error.status = response.status;
    throw error;
  }
  const user = await response.json();
  return user?.id ? user : null;
}

async function db(config, path, options = {}) {
  if (!config.url || !config.serviceKey) {
    const error = new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
    error.code = "SUPABASE_ADMIN_NOT_CONFIGURED";
    throw error;
  }
  const response = await fetch(new URL(path, config.url), {
    ...options,
    headers: {
      apikey: config.serviceKey,
      authorization: `Bearer ${config.serviceKey}`,
      "content-type": "application/json",
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let payload = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
  if (!response.ok) {
    const error = new Error(payload?.message || "SUPABASE_REQUEST_FAILED");
    error.code = payload?.message === "ACTIVE_API_KEY_LIMIT_REACHED"
      ? "ACTIVE_API_KEY_LIMIT_REACHED"
      : "SUPABASE_REQUEST_FAILED";
    error.status = response.status;
    throw error;
  }
  return payload;
}

export default async function handler(req, res) {
  const config = env();
  const pathname = new URL(req.url, "https://veyra.invalid").pathname;
  const route = pathname.replace(/^\/api\/(?:developer|v1)\/?/, "");
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return res.status(204).end();
  }

  // The machine-to-machine AI route uses only server-side Supabase credentials.
  // It must not depend on the browser-facing publishable/anon key.
  if (pathname === "/api/v1/requests/run") {
    return handleAiRun(req, res);
  }

  if (!config.url || !config.publicKey || !config.serviceKey) {
    return json(res, 503, { error: "DEVELOPER_API_NOT_CONFIGURED" });
  }

  if (pathname.startsWith("/api/developer/")) {
    let user;
    try {
      user = await authUser(req, config);
    } catch {
      return json(res, 503, { error: "AUTH_SERVICE_UNAVAILABLE" });
    }
    if (!user) return json(res, 401, { error: "UNAUTHORIZED" });

    try {
      if (route === "projects" && req.method === "GET") {
        const query = new URLSearchParams({
          select: "id,workspace_id,title,summary,payload,source_key,status,created_at,updated_at,archived_at",
          owner_id: `eq.${user.id}`, archived_at: "is.null",
          order: "updated_at.desc", limit: "50",
        });
        return json(res, 200, { projects: await db(config, `/rest/v1/veyra_projects?${query}`) || [] });
      }

      if (route === "projects" && req.method === "POST") {
        if (req.body?.approved !== true) return json(res, 403, { error: "APPROVAL_REQUIRED" });
        const allowedFields = new Set(["approved", "title", "summary", "payload", "source_key"]);
        if (Object.keys(req.body || {}).some(key => !allowedFields.has(key))) {
          return json(res, 400, { error: "INVALID_FIELDS" });
        }
        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        const summary = req.body?.summary === undefined ? "" : req.body.summary;
        const payload = req.body?.payload ?? {};
        const sourceKey = req.body?.source_key ?? null;
        if (sourceKey !== null && (typeof sourceKey !== "string" || !/^[a-z0-9:_-]{1,160}$/i.test(sourceKey))) {
          return json(res, 400, { error: "INVALID_SOURCE_KEY" });
        }
        if (!title || title.length > 160) return json(res, 400, { error: "INVALID_TITLE" });
        if (typeof summary !== "string" || summary.trim().length > 2000) {
          return json(res, 400, { error: "INVALID_SUMMARY" });
        }
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          return json(res, 400, { error: "INVALID_PAYLOAD" });
        }
        if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 65536) {
          return json(res, 413, { error: "PAYLOAD_TOO_LARGE" });
        }
        const workspacesQuery = new URLSearchParams({ select: "id", owner_id: `eq.${user.id}`, limit: "1" });
        const workspaces = await db(config, `/rest/v1/veyra_workspaces?${workspacesQuery}`);
        const workspaceId = workspaces?.[0]?.id;
        if (!workspaceId) return json(res, 409, { error: "WORKSPACE_NOT_FOUND" });
        const projectQuery = sourceKey
          ? "?on_conflict=owner_id,source_key"
          : "";
        const rows = await db(config, `/rest/v1/veyra_projects${projectQuery}`, {
          method: "POST",
          headers: { Prefer: sourceKey ? "resolution=ignore-duplicates,return=representation" : "return=representation" },
          body: JSON.stringify({
            workspace_id: workspaceId, owner_id: user.id, title, summary: summary.trim(), payload,
            source_key: sourceKey, status: "draft",
          }),
        });
        if (rows?.[0]) return json(res, 201, { project: rows[0], imported: true });
        if (sourceKey) {
          const existingQuery = new URLSearchParams({
            select: "id,workspace_id,title,summary,payload,source_key,status,created_at,updated_at,archived_at",
            owner_id: `eq.${user.id}`, source_key: `eq.${sourceKey}`, limit: "1",
          });
          const existing = await db(config, `/rest/v1/veyra_projects?${existingQuery}`);
          if (existing?.[0]) return json(res, 200, { project: existing[0], imported: false, duplicate: true });
        }
        return json(res, 502, { error: "PROJECT_CREATE_FAILED" });
      }

      const projectMatch = route.match(/^projects\/([0-9a-f-]+)$/i);
      if (projectMatch && !isUuid(projectMatch[1])) {
        return json(res, 400, { error: "INVALID_PROJECT_ID" });
      }
      if (projectMatch && req.method === "PATCH") {
        if (req.body?.approved !== true) return json(res, 403, { error: "APPROVAL_REQUIRED" });
        const allowedFields = new Set(["approved", "title", "summary", "payload"]);
        if (Object.keys(req.body || {}).some(key => !allowedFields.has(key))) {
          return json(res, 400, { error: "INVALID_FIELDS" });
        }
        const update = {};
        if (Object.hasOwn(req.body || {}, "title")) {
          if (typeof req.body.title !== "string" || !req.body.title.trim() || req.body.title.trim().length > 160) {
            return json(res, 400, { error: "INVALID_TITLE" });
          }
          update.title = req.body.title.trim();
        }
        if (Object.hasOwn(req.body || {}, "summary")) {
          if (typeof req.body.summary !== "string" || req.body.summary.trim().length > 2000) {
            return json(res, 400, { error: "INVALID_SUMMARY" });
          }
          update.summary = req.body.summary.trim();
        }
        if (Object.hasOwn(req.body || {}, "payload")) {
          const payload = req.body.payload;
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            return json(res, 400, { error: "INVALID_PAYLOAD" });
          }
          if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 65536) {
            return json(res, 413, { error: "PAYLOAD_TOO_LARGE" });
          }
          update.payload = payload;
        }
        if (Object.keys(update).length === 0) return json(res, 400, { error: "NO_VALID_FIELDS" });
        update.updated_at = new Date().toISOString();
        const query = new URLSearchParams({
          id: `eq.${projectMatch[1]}`, owner_id: `eq.${user.id}`,
          archived_at: "is.null",
          select: "id,workspace_id,title,summary,payload,status,created_at,updated_at,archived_at",
        });
        const rows = await db(config, `/rest/v1/veyra_projects?${query}`, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify(update),
        });
        return rows?.[0]
          ? json(res, 200, { project: rows[0] })
          : json(res, 404, { error: "PROJECT_NOT_FOUND" });
      }

      if (projectMatch && req.method === "DELETE") {
        if (req.body?.confirmArchive !== true) return json(res, 400, { error: "ARCHIVE_CONFIRMATION_REQUIRED" });
        const now = new Date().toISOString();
        const query = new URLSearchParams({
          id: `eq.${projectMatch[1]}`, owner_id: `eq.${user.id}`,
          archived_at: "is.null", select: "id,title,status,archived_at",
        });
        const rows = await db(config, `/rest/v1/veyra_projects?${query}`, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status: "archived", archived_at: now, updated_at: now }),
        });
        return rows?.[0]
          ? json(res, 200, { project: rows[0], archived: true })
          : json(res, 404, { error: "PROJECT_NOT_FOUND" });
      }

      if (route === "keys" && req.method === "GET") {
        const query = new URLSearchParams({
          select: "id,label,key_prefix,scopes,created_at,last_used_at,expires_at,revoked_at",
          owner_id: `eq.${user.id}`,
          order: "created_at.desc",
        });
        return json(res, 200, { keys: await db(config, `/rest/v1/veyra_api_keys?${query}`) || [] });
      }

      if (route === "keys" && req.method === "POST") {
        if (req.body?.approved !== true) return json(res, 403, { error: "APPROVAL_REQUIRED" });
        const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
        const scopes = req.body?.scopes ?? ["requests:run"];
        const expiresAt = req.body?.expires_at ?? null;
        if (!label || label.length > 80) return json(res, 400, { error: "INVALID_LABEL" });
        if (!Array.isArray(scopes) || scopes.length !== 1 || scopes[0] !== "requests:run") {
          return json(res, 400, { error: "INVALID_SCOPES" });
        }
        if (expiresAt !== null && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())) {
          return json(res, 400, { error: "INVALID_EXPIRY" });
        }
        const workspacesQuery = new URLSearchParams({ select: "id", owner_id: `eq.${user.id}`, limit: "1" });
        const workspaces = await db(config, `/rest/v1/veyra_workspaces?${workspacesQuery}`);
        const workspaceId = workspaces?.[0]?.id;
        if (!workspaceId) return json(res, 409, { error: "WORKSPACE_NOT_FOUND" });
        const secret = `vyr_${randomBytes(4).toString("hex")}.${randomBytes(32).toString("base64url")}`;
        const keyPrefix = secret.slice(0, 12);
        const rows = await db(config, "/rest/v1/veyra_api_keys", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            workspace_id: workspaceId,
            owner_id: user.id,
            label,
            key_prefix: keyPrefix,
            key_hash: digest(secret),
            scopes,
            expires_at: expiresAt,
          }),
        });
        const row = rows?.[0];
        if (!row?.id) return json(res, 502, { error: "API_KEY_CREATE_FAILED" });
        return json(res, 201, {
          key: secret,
          key_record: {
            id: row.id, label: row.label, key_prefix: row.key_prefix,
            scopes: row.scopes, created_at: row.created_at, expires_at: row.expires_at,
          },
          warning: "Секрет показывается только один раз. Сохраните его в безопасном хранилище.",
        });
      }

      const revokeMatch = route.match(/^keys\/([0-9a-f-]+)\/revoke$/i);
      if (revokeMatch && req.method === "POST") {
        if (req.body?.approved !== true) return json(res, 403, { error: "APPROVAL_REQUIRED" });
        if (!isUuid(revokeMatch[1])) return json(res, 400, { error: "INVALID_KEY_ID" });
        const query = new URLSearchParams({
          id: `eq.${revokeMatch[1]}`, owner_id: `eq.${user.id}`,
          revoked_at: "is.null", select: "id,label,revoked_at",
        });
        const rows = await db(config, `/rest/v1/veyra_api_keys?${query}`, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ revoked_at: new Date().toISOString() }),
        });
        return rows?.[0]
          ? json(res, 200, { key: rows[0] })
          : json(res, 404, { error: "API_KEY_NOT_FOUND" });
      }

      if (route === "runs" && req.method === "GET") {
        const query = new URLSearchParams({
          select: "id,workspace_id,request_id,agent_key,status,input_summary,output_summary,error_code,started_at,completed_at,created_at",
          owner_id: `eq.${user.id}`, order: "created_at.desc", limit: "50",
        });
        return json(res, 200, { runs: await db(config, `/rest/v1/veyra_ai_runs?${query}`) || [] });
      }

      const runEventsMatch = route.match(/^runs\/([0-9a-f-]+)\/events$/i);
      if (runEventsMatch && req.method === "GET") {
        if (!isUuid(runEventsMatch[1])) return json(res, 400, { error: "INVALID_RUN_ID" });
        const runQuery = new URLSearchParams({
          select: "id", id: `eq.${runEventsMatch[1]}`, owner_id: `eq.${user.id}`, limit: "1",
        });
        const ownedRuns = await db(config, `/rest/v1/veyra_ai_runs?${runQuery}`);
        if (!ownedRuns?.[0]) return json(res, 404, { error: "RUN_NOT_FOUND" });
        const eventQuery = new URLSearchParams({
          select: "id,run_id,event_type,message,metadata,created_at",
          run_id: `eq.${runEventsMatch[1]}`, owner_id: `eq.${user.id}`,
          order: "created_at.asc", limit: "200",
        });
        return json(res, 200, { events: await db(config, `/rest/v1/veyra_ai_run_events?${eventQuery}`) || [] });
      }

      if (route === "usage" && req.method === "GET") {
        const query = new URLSearchParams({
          select: "id,api_key_id,request_id,trace_id,endpoint,status_code,units,created_at",
          owner_id: `eq.${user.id}`, order: "created_at.desc", limit: "50",
        });
        return json(res, 200, { usage: await db(config, `/rest/v1/veyra_api_usage?${query}`) || [] });
      }
      return json(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      const code = error?.code || "DEVELOPER_API_FAILED";
      const status = code === "ACTIVE_API_KEY_LIMIT_REACHED" ? 409 :
        code === "SUPABASE_ADMIN_NOT_CONFIGURED" ? 503 : 502;
      return json(res, status, { error: code });
    }
  }

  if (pathname === "/api/v1/validate" && req.method === "GET") {
    const supplied = req.headers.authorization || "";
    const match = supplied.match(/^Bearer (vyr_[A-Za-z0-9]{8}\.[A-Za-z0-9_-]{40,48})$/);
    if (!match) return json(res, 200, { valid: false });
    const secret = match[1];
    const query = new URLSearchParams({
      select: "id,workspace_id,owner_id,scopes,expires_at,revoked_at",
      key_hash: `eq.${digest(secret)}`, key_prefix: `eq.${secret.slice(0, 12)}`, limit: "1",
    });
    try {
      const rows = await db(config, `/rest/v1/veyra_api_keys?${query}`);
      const row = rows?.[0];
      if (!row || row.revoked_at || (row.expires_at && Date.parse(row.expires_at) <= Date.now())) {
        return json(res, 200, { valid: false });
      }
      return json(res, 200, { valid: true, scopes: row.scopes, key_id: row.id });
    } catch {
      return json(res, 503, { error: "API_KEY_VALIDATION_UNAVAILABLE" });
    }
  }

  return json(res, 404, { error: "NOT_FOUND" });
}
