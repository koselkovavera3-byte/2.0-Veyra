import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/developer/[...path].js";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; },
  };
}

const keys = [
  "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY", "YANDEX_API_KEY", "YANDEX_FOLDER_ID",
  "VEYRA_AI_RUNTIME_ENABLED", "VEYRA_AI_QUOTA_LIMIT", "VEYRA_AI_QUOTA_WINDOW_SECONDS",
];
const original = Object.fromEntries(keys.map(k => [k, process.env[k]]));
const originalFetch = globalThis.fetch;

test.afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
  globalThis.fetch = originalFetch;
});

function configure() {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test-key";
  process.env.YANDEX_API_KEY = "yandex-test-key";
  process.env.YANDEX_FOLDER_ID = "folder-test-123";
}

test("AI runtime stays disabled unless the explicit server feature flag is true", async () => {
  configure();
  delete process.env.VEYRA_AI_RUNTIME_ENABLED;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No external calls expected"); };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/v1/requests/run", headers: {},
    body: { agent_key: "sales", messages: [{ role: "user", content: "Hello" }] },
  }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "LIVE_REQUESTS_NOT_ENABLED");
  assert.equal(calls, 0);
});

test("AI runtime does not require the browser-facing Supabase public key", async () => {
  configure();
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  process.env.VEYRA_AI_RUNTIME_ENABLED = "true";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No database call expected"); };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/v1/requests/run",
    headers: { authorization: "Bearer not-a-veyra-key", "idempotency-key": "11111111-1111-4111-8111-111111111111" },
    body: { agent_key: "sales", messages: [{ role: "user", content: "Hello" }] },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "API_KEY_INVALID");
  assert.equal(calls, 0);
});

test("enabled AI runtime rejects missing idempotency key before database access", async () => {
  configure();
  process.env.VEYRA_AI_RUNTIME_ENABLED = "true";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No database call expected"); };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/v1/requests/run",
    headers: { authorization: "Bearer vyr_12345678.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ" },
    body: { agent_key: "sales", messages: [{ role: "user", content: "Hello" }] },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "IDEMPOTENCY_KEY_REQUIRED");
  assert.equal(calls, 0);
});

test("enabled AI runtime rejects malformed API keys before database access", async () => {
  configure();
  process.env.VEYRA_AI_RUNTIME_ENABLED = "true";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No database call expected"); };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/v1/requests/run",
    headers: { authorization: "Bearer not-a-veyra-key", "idempotency-key": "11111111-1111-4111-8111-111111111111" },
    body: { agent_key: "sales", messages: [{ role: "user", content: "Hello" }] },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "API_KEY_INVALID");
  assert.equal(calls, 0);
});

test("enabled AI runtime validates request shape before database access", async () => {
  configure();
  process.env.VEYRA_AI_RUNTIME_ENABLED = "true";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No database call expected"); };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/v1/requests/run",
    headers: { authorization: "Bearer vyr_12345678.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ", "idempotency-key": "11111111-1111-4111-8111-111111111111" },
    body: { agent_key: "sales", messages: [{ role: "user", content: "Hello" }], admin: true },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "INVALID_REQUEST_BODY");
  assert.equal(calls, 0);
});
