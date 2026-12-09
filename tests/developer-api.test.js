import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/developer/[...path].js";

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
const originalEnv = { ...process.env };
test.afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test("developer API fails closed when Supabase server configuration is absent", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = responseRecorder();
  await handler({ method: "GET", url: "/api/developer/keys", headers: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "DEVELOPER_API_NOT_CONFIGURED");
});

test("developer API rejects requests without a Supabase user token", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  const res = responseRecorder();
  await handler({ method: "GET", url: "/api/developer/keys", headers: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "UNAUTHORIZED");
});

test("developer API reports auth provider outages as unavailable, not unauthorized", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  globalThis.fetch = async () => new Response("{}", { status: 503 });
  const res = responseRecorder();
  await handler({ method: "GET", url: "/api/developer/keys", headers: { authorization: "Bearer user-session-token" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "AUTH_SERVICE_UNAVAILABLE");
});

test("key creation requires explicit approval after authentication", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  globalThis.fetch = async url => {
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 });
    }
    throw new Error("Unexpected database request");
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/developer/keys",
    headers: { authorization: "Bearer user-session-token" },
    body: { approved: false, label: "test" },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "APPROVAL_REQUIRED");
});

test("live AI requests remain disabled until runtime controls are verified", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const res = responseRecorder();
  await handler({ method: "POST", url: "/api/v1/requests/run", headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "LIVE_REQUESTS_NOT_ENABLED");
});
