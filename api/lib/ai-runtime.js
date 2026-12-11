import { createHash } from "node:crypto";
import { generateWithYandex, YandexProviderError } from "./yandex-provider.js";

const json = (res, status, body) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.status(status).json(body);
};
const sha256 = value => createHash("sha256").update(value, "utf8").digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^vyr_[A-Za-z0-9]{8}\.[A-Za-z0-9_-]{40,48}$/;

async function rest(config, path, init = {}) {
  const response = await fetch(new URL(path, config.url), {
    ...init,
    headers: {
      apikey: config.serviceKey,
      authorization: `Bearer ${config.serviceKey}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* handled below */ }
  if (!response.ok) {
    const error = new Error("DATABASE_OPERATION_FAILED");
    error.code = data?.message || "DATABASE_OPERATION_FAILED";
    throw error;
  }
  return data;
}

export async function handleAiRun(req, res) {
  if (process.env.VEYRA_AI_RUNTIME_ENABLED !== "true") {
    return json(res, 503, { error: "LIVE_REQUESTS_NOT_ENABLED" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const url = process.env.SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !serviceKey || !(process.env.YANDEX_API_KEY || process.env.VEYRA_AI_API_KEY) || !process.env.YANDEX_FOLDER_ID) {
    return json(res, 503, { error: "AI_RUNTIME_NOT_CONFIGURED" });
  }

  const auth = req.headers.authorization || "";
  const keyMatch = auth.match(/^Bearer (.+)$/);
  const secret = keyMatch?.[1] || "";
  const idempotencyKey = req.headers["idempotency-key"] || "";
  if (!KEY.test(secret)) return json(res, 401, { error: "API_KEY_INVALID" });
  if (typeof idempotencyKey !== "string" || !UUID.test(idempotencyKey)) {
    return json(res, 400, { error: "IDEMPOTENCY_KEY_REQUIRED" });
  }

  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(k => !["agent_key", "messages", "max_tokens", "temperature"].includes(k))) {
    return json(res, 400, { error: "INVALID_REQUEST_BODY" });
  }
  const agentKey = typeof body.agent_key === "string" ? body.agent_key.trim() : "";
  const messages = body.messages;
  if (!agentKey || agentKey.length > 100 || !Array.isArray(messages) ||
      messages.length < 1 || messages.length > 20 ||
      messages.some(m => !m || !["system", "user", "assistant"].includes(m.role) ||
        typeof m.content !== "string" || !m.content.trim()) ||
      !messages.some(m => m.role === "user") ||
      messages.reduce((n, m) => n + m.content.length, 0) > 20000) {
    return json(res, 400, { error: "INVALID_MESSAGES" });
  }
  const maxTokens = body.max_tokens ?? 1000;
  const temperature = body.temperature ?? 0.2;
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 2000 ||
      !Number.isFinite(temperature) || temperature < 0 || temperature > 1) {
    return json(res, 400, { error: "INVALID_GENERATION_OPTIONS" });
  }

  const config = { url, serviceKey };
  try {
    const keyHash = sha256(secret);
    const keyPrefix = secret.slice(0, 12);
    const keyQuery = new URLSearchParams({
      select: "id,owner_id,workspace_id,scopes,expires_at,revoked_at",
      key_hash: `eq.${keyHash}`, key_prefix: `eq.${keyPrefix}`, limit: "1",
    });
    const keys = await rest(config, `/rest/v1/veyra_api_keys?${keyQuery}`);
    const key = keys?.[0];
    if (!key || key.revoked_at || (key.expires_at && Date.parse(key.expires_at) <= Date.now()) ||
        !Array.isArray(key.scopes) || !key.scopes.includes("requests:run")) {
      return json(res, 401, { error: "API_KEY_INVALID" });
    }

    await rest(config, "/rest/v1/rpc/veyra_recover_expired_ai_runs", {
      method: "POST",
      body: JSON.stringify({
        p_owner_id: key.owner_id,
        p_workspace_id: key.workspace_id,
        p_limit: 20,
      }),
    });

    const inputSummary = messages.find(m => m.role === "user").content.slice(0, 2000);
    const reserved = await rest(config, "/rest/v1/rpc/veyra_reserve_ai_run", {
      method: "POST",
      body: JSON.stringify({
        p_api_key_id: key.id,
        p_owner_id: key.owner_id,
        p_workspace_id: key.workspace_id,
        p_key_hash: keyHash,
        p_idempotency_key: idempotencyKey,
        p_agent_key: agentKey,
        p_input_summary: inputSummary,
        p_quota_limit: Number.parseInt(process.env.VEYRA_AI_QUOTA_LIMIT || "20", 10),
        p_quota_window_seconds: Number.parseInt(process.env.VEYRA_AI_QUOTA_WINDOW_SECONDS || "3600", 10),
      }),
    });
    const reservation = Array.isArray(reserved) ? reserved[0] : reserved;
    if (!reservation?.run_id) return json(res, 503, { error: "AI_RESERVATION_FAILED" });
    if (reservation.replayed) {
      return json(res, 202, {
        run_id: reservation.run_id, request_id: reservation.request_id,
        status: "already_reserved", replayed: true,
      });
    }

    const claimed = await rest(config, "/rest/v1/rpc/veyra_claim_ai_run", {
      method: "POST",
      body: JSON.stringify({ p_run_id: reservation.run_id, p_owner_id: key.owner_id }),
    });
    if (claimed !== true) {
      return json(res, 409, { error: "AI_RUN_ALREADY_CLAIMED", run_id: reservation.run_id });
    }

    await rest(config, `/rest/v1/veyra_api_keys?id=eq.${key.id}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
    }).catch(() => null);

    try {
      const result = await generateWithYandex(
        { messages, maxTokens, temperature },
      );
      const finished = await rest(config, "/rest/v1/rpc/veyra_finish_ai_run", {
        method: "POST",
        body: JSON.stringify({
          p_run_id: reservation.run_id, p_owner_id: key.owner_id,
          p_succeeded: true, p_output_summary: result.text.slice(0, 8000),
          p_error_code: null,
        }),
      });
      if (finished !== true) return json(res, 503, { error: "AI_TRACE_FINALIZATION_FAILED", run_id: reservation.run_id });
      return json(res, 200, {
        run_id: reservation.run_id, request_id: reservation.request_id,
        status: "succeeded", output: result.text, model: result.model, usage: result.usage,
      });
    } catch (providerError) {
      const code = providerError instanceof YandexProviderError ? providerError.code : "YANDEX_REQUEST_FAILED";
      await rest(config, "/rest/v1/rpc/veyra_finish_ai_run", {
        method: "POST",
        body: JSON.stringify({
          p_run_id: reservation.run_id, p_owner_id: key.owner_id,
          p_succeeded: false, p_output_summary: "", p_error_code: code,
        }),
      }).catch(() => null);
      return json(res, 502, { error: "AI_PROVIDER_FAILED", run_id: reservation.run_id });
    }
  } catch (error) {
    if (error?.code === "API_KEY_INVALID_OR_UNAUTHORIZED") return json(res, 401, { error: "API_KEY_INVALID" });
    if (error?.code === "AI_REQUEST_QUOTA_EXCEEDED") return json(res, 429, { error: "AI_REQUEST_QUOTA_EXCEEDED" });
    return json(res, 503, { error: "AI_RUNTIME_UNAVAILABLE" });
  }
}
