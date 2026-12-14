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
  for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test("trace lookup is authenticated and isolated to its owner", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const owners = {
    "token-a": "00000000-0000-4000-8000-000000000001",
    "token-b": "00000000-0000-4000-8000-000000000002",
  };
  const traceId = "11111111-1111-4111-8111-111111111111";
  const trace = {
    trace_id: traceId,
    owner_id: owners["token-a"],
    request_id: "request-a",
    workflow: "AI Employee",
    provider: "openai",
    model: "test-model",
    status: "SUCCEEDED",
    status_code: 200,
    output_length: 72,
    error_code: null,
  };
  const requestedOwners = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      const token = (init.headers || {}).authorization?.replace("Bearer ", "");
      const id = owners[token];
      return new Response(JSON.stringify(id ? { id } : {}), { status: id ? 200 : 401 });
    }
    if (url.pathname === "/rest/v1/veyra_api_traces") {
      const owner = url.searchParams.get("owner_id")?.replace("eq.", "");
      requestedOwners.push(owner);
      return new Response(JSON.stringify(owner === trace.owner_id ? [trace] : []), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };

  const ownerA = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/developer/traces/" + traceId,
    headers: { authorization: "Bearer token-a" },
  }, ownerA);
  assert.equal(ownerA.statusCode, 200);
  assert.equal(ownerA.body.trace.trace_id, traceId);

  const ownerB = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/developer/traces/" + traceId,
    headers: { authorization: "Bearer token-b" },
  }, ownerB);
  assert.equal(ownerB.statusCode, 404);
  assert.equal(ownerB.body.error, "TRACE_NOT_FOUND");
  assert.deepEqual(requestedOwners, [owners["token-a"], owners["token-b"]]);
});
