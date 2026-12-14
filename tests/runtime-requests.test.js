import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/runtime/requests.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; },
  };
}

const originalFetch = globalThis.fetch;
const envNames = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "VEYRA_AI_PROVIDER",
  "VEYRA_AI_MODEL",
  "VEYRA_AI_BASE_URL",
  "VEYRA_AI_API_KEY",
  "VEYRA_DEMO_MODE",
];
const originalEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

function configure() {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_AI_PROVIDER = "openai";
  process.env.VEYRA_AI_MODEL = "test-model";
  process.env.VEYRA_AI_BASE_URL = "https://provider.example/v1";
  process.env.VEYRA_AI_API_KEY = "provider-test-key";
  process.env.VEYRA_DEMO_MODE = "false";
}

const secret = "vyr_12345678." + "a".repeat(43);
const activeKey = {
  id: "11111111-1111-4111-8111-111111111111",
  workspace_id: "22222222-2222-4222-8222-222222222222",
  owner_id: "33333333-3333-4333-8333-333333333333",
  scopes: ["requests:run"],
};

test("runtime refuses requests when provider is not configured", async () => {
  configure();
  delete process.env.VEYRA_AI_API_KEY;
  globalThis.fetch = async () => new Response(JSON.stringify([activeKey]), { status: 200 });
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/v1/requests/run",
    headers: { authorization: "Bearer " + secret },
    body: { approved: true, request: "Prepare a lead summary" },
  }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "LIVE_PROVIDER_NOT_CONFIGURED");
});

test("runtime requires explicit approval before starting a trace or provider call", async () => {
  configure();
  let providerCalled = false;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/veyra_api_keys") {
      return new Response(JSON.stringify([activeKey]), { status: 200 });
    }
    if (url.pathname.endsWith("/responses")) providerCalled = true;
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/v1/requests/run",
    headers: { authorization: "Bearer " + secret },
    body: { approved: false, request: "Prepare a lead summary" },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "APPROVAL_REQUIRED");
  assert.equal(providerCalled, false);
});

test("runtime validates scope and rejects keys without requests:run", async () => {
  configure();
  globalThis.fetch = async () => new Response(JSON.stringify([{ ...activeKey, scopes: ["usage:read"] }]), { status: 200 });
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/v1/requests/run",
    headers: { authorization: "Bearer " + secret },
    body: { approved: true, request: "Prepare a lead summary" },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "INSUFFICIENT_SCOPE");
});

test("runtime records a durable trace and returns text without performing external actions", async () => {
  configure();
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ path: url.pathname, init });
    if (url.pathname === "/rest/v1/veyra_api_keys") {
      assert.equal(url.searchParams.get("key_prefix"), "eq.vyr_12345678");
      return new Response(JSON.stringify([activeKey]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/veyra_begin_api_request") {
      const body = JSON.parse(init.body);
      assert.equal(body.p_api_key_id, activeKey.id);
      assert.equal(body.p_provider, "openai");
      assert.equal(body.p_model, "test-model");
      return new Response(JSON.stringify({ allowed: true }), { status: 200 });
    }
    if (url.pathname.endsWith("/responses")) {
      assert.equal(init.headers.authorization, "Bearer provider-test-key");
      const body = JSON.parse(init.body);
      assert.equal(body.model, "test-model");
      return new Response(JSON.stringify({
        id: "resp_test",
        output_text: "Краткий анализ заявки и следующий шаг.",
        usage: { input_tokens: 20, output_tokens: 12 },
      }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/veyra_finish_api_request") {
      const body = JSON.parse(init.body);
      assert.equal(body.p_status, "SUCCEEDED");
      assert.equal(body.p_output_length, "Краткий анализ заявки и следующий шаг.".length);
      return new Response("true", { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };

  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/v1/requests/run",
    headers: { authorization: "Bearer " + secret },
    body: {
      approved: true,
      request: "Prepare a lead summary",
      context: { employee: "AI Sales Manager" },
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.result.output, "Краткий анализ заявки и следующий шаг.");
  assert.equal(res.body.external_actions_performed, false);
  assert.ok(res.body.trace_id);
  assert.equal(calls.filter(call => call.path.endsWith("/responses")).length, 1);
  assert.equal(calls.filter(call => call.path.endsWith("veyra_begin_api_request")).length, 1);
  assert.equal(calls.filter(call => call.path.endsWith("veyra_finish_api_request")).length, 1);
  assert.ok(calls.every(call => !String(call.init.body || "").includes(secret)));
});

test("runtime returns rate limit response when atomic admission rejects the request", async () => {
  configure();
  let providerCalled = false;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/veyra_api_keys") {
      return new Response(JSON.stringify([activeKey]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/veyra_begin_api_request") {
      return new Response(JSON.stringify({ allowed: false, reason: "RATE_LIMITED" }), { status: 200 });
    }
    if (url.pathname.endsWith("/responses")) providerCalled = true;
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/v1/requests/run",
    headers: { authorization: "Bearer " + secret },
    body: { approved: true, request: "Prepare a lead summary" },
  }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error, "RATE_LIMITED");
  assert.equal(providerCalled, false);
});
