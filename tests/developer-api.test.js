import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/developer/[...path].js";
import inquiryHandler from "../api/inquiries.js";
import adminInquiryHandler from "../api/admin/inquiries.js";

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
  for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "VEYRA_INQUIRIES_ENABLED", "VEYRA_INQUIRY_RATE_SALT", "VEYRA_ADMIN_USER_IDS"]) {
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
    headers: { authorization: "Bearer user-session-token", origin: "https://veyra.test", host: "veyra.test" },
    body: { approved: false, label: "test" },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "APPROVAL_REQUIRED");
});

test("API key listing is isolated to the authenticated owner", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const owners = {
    "token-a": "00000000-0000-4000-8000-000000000001",
    "token-b": "00000000-0000-4000-8000-000000000002",
  };
  const rows = [
    { id: "key-a", owner_id: owners["token-a"], label: "A key" },
    { id: "key-b", owner_id: owners["token-b"], label: "B key" },
  ];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      const token = (init.headers || {}).authorization?.replace("Bearer ", "");
      const id = owners[token];
      return new Response(JSON.stringify(id ? { id } : {}), { status: id ? 200 : 401 });
    }
    if (url.pathname === "/rest/v1/veyra_api_keys") {
      const owner = url.searchParams.get("owner_id")?.replace("eq.", "");
      return new Response(JSON.stringify(rows.filter(row => row.owner_id === owner)), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  for (const [token, expected] of [["token-a", "A key"], ["token-b", "B key"]]) {
    const res = responseRecorder();
    await handler({ method: "GET", url: "/api/developer/keys", headers: { authorization: "Bearer " + token } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.keys.map(row => row.label), [expected]);
  }
});

test("usage history is isolated to the authenticated owner", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const owners = {
    "token-a": "00000000-0000-4000-8000-000000000001",
    "token-b": "00000000-0000-4000-8000-000000000002",
  };
  const rows = [
    { id: "usage-a", owner_id: owners["token-a"], endpoint: "/a" },
    { id: "usage-b", owner_id: owners["token-b"], endpoint: "/b" },
  ];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      const token = (init.headers || {}).authorization?.replace("Bearer ", "");
      const id = owners[token];
      return new Response(JSON.stringify(id ? { id } : {}), { status: id ? 200 : 401 });
    }
    if (url.pathname === "/rest/v1/veyra_api_usage") {
      const owner = url.searchParams.get("owner_id")?.replace("eq.", "");
      return new Response(JSON.stringify(rows.filter(row => row.owner_id === owner)), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  for (const [token, expected] of [["token-a", "/a"], ["token-b", "/b"]]) {
    const res = responseRecorder();
    await handler({ method: "GET", url: "/api/developer/usage", headers: { authorization: "Bearer " + token } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.usage.map(row => row.endpoint), [expected]);
  }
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

test("an authenticated owner cannot revoke another owner's API key", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerA = "00000000-0000-4000-8000-000000000001";
  const ownerB = "00000000-0000-4000-8000-000000000002";
  const foreignKeyId = "11111111-1111-4111-8111-111111111111";
  let patchUrl = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerA }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_api_keys" && init.method === "PATCH") {
      patchUrl = url;
      // Simulate PostgREST returning no row because owner_id does not match.
      return new Response("[]", { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/developer/keys/" + foreignKeyId + "/revoke",
    headers: { authorization: "Bearer token-a" },
    body: { approved: true },
  }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "API_KEY_NOT_FOUND");
  assert.ok(patchUrl);
  assert.equal(patchUrl.searchParams.get("id"), "eq." + foreignKeyId);
  assert.equal(patchUrl.searchParams.get("owner_id"), "eq." + ownerA);
  assert.equal(patchUrl.searchParams.get("revoked_at"), "is.null");
});
test("API key creation derives owner and workspace from the authenticated session", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  const attackerWorkspaceId = "33333333-3333-4333-8333-333333333333";
  let inserted = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_workspaces") {
      assert.equal(url.searchParams.get("owner_id"), "eq." + ownerId);
      return new Response(JSON.stringify([{ id: workspaceId }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_api_keys" && init.method === "POST") {
      inserted = JSON.parse(init.body);
      return new Response(JSON.stringify([{
        id: "44444444-4444-4444-8444-444444444444",
        label: inserted.label,
        key_prefix: inserted.key_prefix,
        scopes: inserted.scopes,
        created_at: "2026-12-09T00:00:00.000Z",
        expires_at: null,
      }]), { status: 201 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/developer/keys",
    headers: { authorization: "Bearer user-session-token", origin: "https://veyra.test", host: "veyra.test" },
    body: {
      approved: true,
      label: "My key",
      scopes: ["requests:run"],
      owner_id: "00000000-0000-4000-8000-000000000002",
      workspace_id: attackerWorkspaceId,
    },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(inserted.owner_id, ownerId);
  assert.equal(inserted.workspace_id, workspaceId);
  assert.notEqual(inserted.workspace_id, attackerWorkspaceId);
  assert.ok(inserted.key_hash);
  assert.equal(inserted.key_hash.length, 64);
  assert.equal(inserted.key_hash.includes(res.body.key), false);
});


test("developer API treats an explicit Supabase 403 as an invalid session", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  globalThis.fetch = async () => new Response("{}", { status: 403 });
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/developer/keys",
    headers: { authorization: "Bearer expired-or-rejected-token" },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "UNAUTHORIZED");
});

test("developer API maps non-auth Supabase 5xx failures to service unavailable", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  globalThis.fetch = async () => new Response("{}", { status: 502 });
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/developer/keys",
    headers: { authorization: "Bearer user-session-token", origin: "https://veyra.test", host: "veyra.test" },
  }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "AUTH_SERVICE_UNAVAILABLE");
});


function inquiryRequest(body = {}) {
  return {
    method: "POST",
    url: "/api/inquiries",
    headers: { host: "veyra.test", origin: "https://veyra.test", "x-real-ip": "203.0.113.10" },
    body: {
      format: "Пакеты услуг VEYRA",
      name: "Тест",
      contact: "test@example.com",
      task: "Нужен сайт для бизнеса",
      consent: true,
      ...body,
    },
  };
}

test("public inquiry endpoint fails closed until explicitly enabled", async () => {
  delete process.env.VEYRA_INQUIRIES_ENABLED;
  const res = responseRecorder();
  await inquiryHandler(inquiryRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "INQUIRIES_NOT_CONFIGURED");
});

test("public inquiry endpoint rejects missing consent and invalid input", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  const noConsent = responseRecorder();
  await inquiryHandler(inquiryRequest({ consent: false }), noConsent);
  assert.equal(noConsent.statusCode, 400);
  assert.equal(noConsent.body.error, "CONSENT_REQUIRED");
  const stringConsent = responseRecorder();
  await inquiryHandler(inquiryRequest({ consent: "false" }), stringConsent);
  assert.equal(stringConsent.statusCode, 400);
  assert.equal(stringConsent.body.error, "CONSENT_REQUIRED");
  const badContact = responseRecorder();
  await inquiryHandler(inquiryRequest({ contact: "x" }), badContact);
  assert.equal(badContact.statusCode, 400);
  assert.equal(badContact.body.error, "INVALID_CONTACT");
});

test("public inquiry endpoint stores only validated data and sends an HMAC IP fingerprint", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  let requestUrl = null;
  let inserted = null;
  globalThis.fetch = async (input, init = {}) => {
    requestUrl = new URL(String(input));
    inserted = JSON.parse(init.body);
    return new Response(JSON.stringify("55555555-5555-4555-8555-555555555555"), { status: 200 });
  };
  const res = responseRecorder();
  await inquiryHandler(inquiryRequest(), res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.ok, true);
  assert.equal(requestUrl.pathname, "/rest/v1/rpc/veyra_submit_inquiry");
  assert.equal(inserted.p_contact, "test@example.com");
  assert.equal(inserted.p_task, "Нужен сайт для бизнеса");
  assert.equal(inserted.p_ip_hash.length, 64);
  assert.equal(inserted.p_ip_hash.includes("203.0.113.10"), false);
});

test("public inquiry endpoint does not trust a client-supplied forwarded IP header", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  const req = inquiryRequest();
  delete req.headers["x-real-ip"];
  req.headers["x-forwarded-for"] = "198.51.100.77";
  const res = responseRecorder();
  await inquiryHandler(req, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "CLIENT_ADDRESS_UNAVAILABLE");
});

test("public inquiry endpoint rejects cross-origin requests", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  const res = responseRecorder();
  const req = inquiryRequest();
  req.headers.origin = "https://attacker.example";
  await inquiryHandler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "ORIGIN_NOT_ALLOWED");
});

test("public inquiry endpoint rejects missing Origin before storage access", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("Storage must not be called"); };
  const req = inquiryRequest();
  delete req.headers.origin;
  const res = responseRecorder();
  await inquiryHandler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "ORIGIN_NOT_ALLOWED");
  assert.equal(calls, 0);
});

test("public inquiry endpoint rejects missing Host and malformed Origin", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  for (const header of ["host", "origin"]) {
    const req = inquiryRequest();
    if (header === "host") delete req.headers.host;
    else req.headers.origin = "not-a-valid-origin";
    const res = responseRecorder();
    await inquiryHandler(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error, "ORIGIN_NOT_ALLOWED");
  }
});


function adminRequest(method = "GET", body) {
  return {
    method,
    url: "/api/admin/inquiries",
    headers: { authorization: "Bearer user-session-token", origin: "https://veyra.test", host: "veyra.test" },
    ...(body ? { body } : {}),
  };
}

function configureAdmin(ids = "11111111-1111-4111-8111-111111111111") {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_ADMIN_USER_IDS = ids;
}

test("admin inbox fails closed without an explicit allowlist", async () => {
  configureAdmin("");
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "ADMIN_NOT_CONFIGURED");
});

test("admin inbox rejects authenticated users outside the allowlist", async () => {
  configureAdmin("22222222-2222-4222-8222-222222222222");
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 }); };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest(), res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "ADMIN_ACCESS_REQUIRED");
  assert.equal(calls, 1);
});

test("admin inbox returns inquiries only after Supabase auth and allowlist checks", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls++;
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    }
    assert.equal(url.pathname, "/rest/v1/veyra_inquiries");
    assert.equal(url.searchParams.get("deleted_at"), "is.null");
    return new Response(JSON.stringify([{ id: "55555555-5555-4555-8555-555555555555", status: "new" }]), { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.inquiries.length, 1);
  assert.equal(calls, 2);
});

test("admin inbox rejects cross-origin mutations before auth or storage", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No calls expected"); };
  for (const headers of [
    { authorization: "Bearer user-session-token", origin: "https://attacker.example", host: "veyra.test" },
    { authorization: "Bearer user-session-token", origin: "https://veyra.test" },
    { authorization: "Bearer user-session-token", host: "veyra.test" },
  ]) {
    const res = responseRecorder();
    await adminInquiryHandler({ method: "PATCH", url: "/api/admin/inquiries", headers, body: { id: "55555555-5555-4555-8555-555555555555", status: "done" } }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error, "ORIGIN_NOT_ALLOWED");
  }
  assert.equal(calls, 0);
});

test("admin inbox validates status updates before touching storage", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls++;
    return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("PATCH", { id: "55555555-5555-4555-8555-555555555555", status: "unexpected" }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "INVALID_STATUS");
  assert.equal(calls, 1);
});

test("admin inbox requires explicit server-side confirmation before deletion", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async (input, init = {}) => {
    calls++;
    if (new URL(String(input)).pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    }
    throw new Error("Storage must not be touched without delete confirmation");
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("DELETE", { id: "55555555-5555-4555-8555-555555555555" }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "DELETE_CONFIRMATION_REQUIRED");
  assert.equal(calls, 1);
});

test("admin inbox archives only the explicitly confirmed inquiry UUID", async () => {
  configureAdmin();
  const targetId = "55555555-5555-4555-8555-555555555555";
  let deleteUrl = null;
  let archiveMethod = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_inquiries" && init.method === "PATCH") {
      deleteUrl = url;
      archiveMethod = init.method;
      assert.equal(JSON.parse(init.body).deleted_at.length > 0, true);
      return new Response(JSON.stringify([{ id: targetId }]), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("DELETE", { id: targetId, confirmDelete: true }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.archived, true);
  assert.equal(archiveMethod, "PATCH");
  assert.equal(deleteUrl.searchParams.get("id"), "eq." + targetId);
  assert.equal(deleteUrl.searchParams.get("deleted_at"), "is.null");
});


test("admin status updates cannot modify archived inquiries", async () => {
  configureAdmin();
  let updateUrl = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    updateUrl = url;
    assert.equal(init.method, "PATCH");
    return new Response("[]", { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("PATCH", { id: "55555555-5555-4555-8555-555555555555", status: "done" }), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "NOT_FOUND");
  assert.equal(updateUrl.searchParams.get("deleted_at"), "is.null");
});

test("admin inbox archive view filters only archived records", async () => {
  configureAdmin();
  let query = null;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    query = url.searchParams;
    return new Response(JSON.stringify([]), { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler({ ...adminRequest(), url: "/api/admin/inquiries?archived=true" }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(query.get("deleted_at"), "not.is.null");
});

test("admin can restore an archived inquiry without changing its status", async () => {
  configureAdmin();
  const targetId = "55555555-5555-4555-8555-555555555555";
  let updateUrl = null;
  let updateBody = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    updateUrl = url;
    updateBody = JSON.parse(init.body);
    return new Response(JSON.stringify([{ id: targetId, status: "done" }]), { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("PATCH", { id: targetId, action: "restore" }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.restored, true);
  assert.deepEqual(updateBody, { deleted_at: null });
  assert.equal(updateUrl.searchParams.get("id"), "eq." + targetId);
  assert.equal(updateUrl.searchParams.get("deleted_at"), "not.is.null");
});

test("API key validation accepts only an active, unexpired stored hash", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const { createHash } = await import("node:crypto");
  const secret = "vyr_1234abcd." + "A".repeat(43);
  const expectedHash = createHash("sha256").update(secret, "utf8").digest("hex");
  let lookup = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname !== "/rest/v1/veyra_api_keys") throw new Error("Unexpected request");
    lookup = url;
    return new Response(JSON.stringify([{
      id: "55555555-5555-4555-8555-555555555555",
      scopes: ["requests:run"],
      expires_at: null,
      revoked_at: null,
    }]), { status: 200 });
  };
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/v1/validate",
    headers: { authorization: "Bearer " + secret },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.valid, true);
  assert.deepEqual(res.body.scopes, ["requests:run"]);
  assert.equal(lookup.searchParams.get("key_hash"), "eq." + expectedHash);
  assert.equal(lookup.searchParams.get("key_prefix"), "eq.vyr_1234abcd");
  assert.equal(JSON.stringify(res.body).includes(secret), false);
});

test("API key validation rejects revoked and expired keys", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const secret = "vyr_1234abcd." + "B".repeat(43);
  const records = [
    { revoked_at: "2026-12-09T00:00:00.000Z", expires_at: null },
    { revoked_at: null, expires_at: "2000-01-01T00:00:00.000Z" },
  ];
  let index = 0;
  globalThis.fetch = async () => new Response(JSON.stringify([{
    id: "66666666-6666-4666-8666-666666666666",
    scopes: ["requests:run"],
    ...records[index++],
  }]), { status: 200 });
  for (let i = 0; i < records.length; i++) {
    const res = responseRecorder();
    await handler({
      method: "GET",
      url: "/api/v1/validate",
      headers: { authorization: "Bearer " + secret },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.valid, false);
  }
});

test("API key validation rejects malformed bearer credentials without a database lookup", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("Should not query DB"); };
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/v1/validate",
    headers: { authorization: "Bearer not-an-api-key" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.valid, false);
  assert.equal(called, false);
});

test("public inquiry endpoint rejects unsupported methods without contacting storage", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("Storage must not be called"); };
  const res = responseRecorder();
  await inquiryHandler({ ...inquiryRequest(), method: "GET" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "POST");
  assert.equal(calls, 0);
});

test("public inquiry honeypot acknowledges bots without storing their payload", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("Bot payload must not be stored"); };
  const res = responseRecorder();
  await inquiryHandler(inquiryRequest({ website: "https://spam.example" }), res);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.body, { ok: true, spam: true });
  assert.equal(calls, 0);
});

test("public inquiry endpoint maps storage outages to a generic unavailable response", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  globalThis.fetch = async () => new Response("database detail must not leak", { status: 500 });
  const res = responseRecorder();
  await inquiryHandler(inquiryRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "INQUIRY_STORAGE_UNAVAILABLE");
  assert.equal(JSON.stringify(res.body).includes("database detail"), false);
});

test("public inquiry endpoint maps database rate limits to HTTP 429", async () => {
  process.env.VEYRA_INQUIRIES_ENABLED = "true";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  process.env.VEYRA_INQUIRY_RATE_SALT = "test-rate-salt-that-is-long-enough-123456";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "INQUIRY_RATE_LIMITED" }), { status: 400 });
  const res = responseRecorder();
  await inquiryHandler(inquiryRequest(), res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error, "RATE_LIMITED");
});

test("admin inbox rejects missing and invalid sessions before accessing storage", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("{}", { status: 401 }); };
  const missing = responseRecorder();
  await adminInquiryHandler({ method: "GET", url: "/api/admin/inquiries", headers: {} }, missing);
  assert.equal(missing.statusCode, 401);
  assert.equal(missing.body.error, "UNAUTHORIZED");
  const invalid = responseRecorder();
  await adminInquiryHandler(adminRequest(), invalid);
  assert.equal(invalid.statusCode, 401);
  assert.equal(invalid.body.error, "UNAUTHORIZED");
  assert.equal(calls, 1);
});

test("admin inbox reports auth provider outages without attempting privileged database access", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("{}", { status: 503 }); };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "AUTH_UNAVAILABLE");
  assert.equal(calls, 1);
});

test("admin inbox hides database errors behind a generic unavailable response", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async input => {
    calls++;
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
    }
    return new Response("private database diagnostics", { status: 500 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "ADMIN_STORAGE_UNAVAILABLE");
  assert.equal(JSON.stringify(res.body).includes("private database diagnostics"), false);
  assert.equal(calls, 2);
});

test("admin inbox rejects malformed inquiry IDs before touching storage", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
  };
  const res = responseRecorder();
  await adminInquiryHandler(adminRequest("PATCH", { id: "../../other-table", status: "done" }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "INVALID_INQUIRY_ID");
  assert.equal(calls, 1);
});

test("admin inbox rejects unsupported methods before auth or storage calls", async () => {
  configureAdmin();
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("No calls expected"); };
  const res = responseRecorder();
  await adminInquiryHandler({ method: "POST", url: "/api/admin/inquiries", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET, PATCH, DELETE");
  assert.equal(calls, 0);
});

test("API key creation maps the database active-key cap to a conflict", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  let insertAttempted = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_workspaces") {
      assert.equal(url.searchParams.get("owner_id"), "eq." + ownerId);
      return new Response(JSON.stringify([{ id: workspaceId }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_api_keys" && init.method === "POST") {
      insertAttempted = true;
      return new Response(JSON.stringify({
        message: "ACTIVE_API_KEY_LIMIT_REACHED",
        code: "23514",
      }), { status: 400 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST",
    url: "/api/developer/keys",
    headers: { authorization: "Bearer owner-session" },
    body: { approved: true, label: "Sixth key", scopes: ["requests:run"] },
  }, res);
  assert.equal(insertAttempted, true);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error, "ACTIVE_API_KEY_LIMIT_REACHED");
  assert.equal(res.body.key, undefined);
});


test("project creation requires explicit approval before workspace or database access", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  let databaseCalls = 0;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 });
    }
    databaseCalls++;
    throw new Error("Database must not be accessed without approval");
  };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
    body: { approved: false, title: "Test project", payload: {} },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, "APPROVAL_REQUIRED");
  assert.equal(databaseCalls, 0);
});

test("project creation derives owner and workspace from the authenticated session", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  let inserted = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_workspaces") {
      assert.equal(url.searchParams.get("owner_id"), "eq." + ownerId);
      return new Response(JSON.stringify([{ id: workspaceId }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_projects" && init.method === "POST") {
      inserted = JSON.parse(init.body);
      return new Response(JSON.stringify([{ id: "33333333-3333-4333-8333-333333333333", ...inserted }]), { status: 201 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
    body: {
      approved: true, title: "Сайт компании", summary: "Первый проект",
      payload: { task: "Создать сайт", team: ["Вера", "Миша"] },
    },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(inserted.owner_id, ownerId);
  assert.equal(inserted.workspace_id, workspaceId);
  assert.equal(inserted.title, "Сайт компании");
  assert.equal(res.body.project.id, "33333333-3333-4333-8333-333333333333");
});

test("project reads are filtered to the authenticated owner", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  let query = null;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_projects") {
      query = url.searchParams;
      return new Response(JSON.stringify([{ id: "project-a", title: "Owner A project" }]), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "GET", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(query.get("owner_id"), "eq." + ownerId);
  assert.equal(query.get("archived_at"), "is.null");
  assert.equal(res.body.projects[0].title, "Owner A project");
});

test("project update cannot modify another owner's record", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const foreignProjectId = "44444444-4444-4444-8444-444444444444";
  let updateQuery = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_projects" && init.method === "PATCH") {
      updateQuery = url.searchParams;
      return new Response("[]", { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "PATCH", url: "/api/developer/projects/" + foreignProjectId,
    headers: { authorization: "Bearer owner-session" },
    body: { approved: true, title: "Hijack attempt" },
  }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "PROJECT_NOT_FOUND");
  assert.equal(updateQuery.get("id"), "eq." + foreignProjectId);
  assert.equal(updateQuery.get("owner_id"), "eq." + ownerId);
});

test("project archive requires explicit confirmation", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  let databaseCalls = 0;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 });
    }
    databaseCalls++;
    throw new Error("Database must not be accessed without archive confirmation");
  };
  const res = responseRecorder();
  await handler({
    method: "DELETE", url: "/api/developer/projects/44444444-4444-4444-8444-444444444444",
    headers: { authorization: "Bearer owner-session" },
    body: { confirmArchive: false },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "ARCHIVE_CONFIRMATION_REQUIRED");
  assert.equal(databaseCalls, 0);
});


test("project creation rejects client-supplied ownership fields", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  let databaseCalls = 0;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 });
    }
    databaseCalls++;
    throw new Error("Untrusted ownership fields must be rejected before database access");
  };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
    body: {
      approved: true, title: "Attempted takeover", payload: {},
      owner_id: "99999999-9999-4999-8999-999999999999",
    },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "INVALID_FIELDS");
  assert.equal(databaseCalls, 0);
});


test("project import uses owner-scoped idempotency key and reports existing import", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  let conflictTarget = "";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_workspaces") {
      return new Response(JSON.stringify([{ id: workspaceId }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_projects" && init.method === "POST") {
      conflictTarget = url.searchParams.get("on_conflict");
      assert.equal(init.headers.Prefer, "resolution=ignore-duplicates,return=representation");
      return new Response("[]", { status: 201 });
    }
    if (url.pathname === "/rest/v1/veyra_projects" && url.searchParams.get("source_key") === "eq.proposal:123") {
      assert.equal(url.searchParams.get("owner_id"), "eq." + ownerId);
      return new Response(JSON.stringify([{
        id: "33333333-3333-4333-8333-333333333333",
        owner_id: ownerId, source_key: "proposal:123", title: "Existing import",
      }]), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
    body: {
      approved: true, title: "Imported proposal", summary: "",
      payload: { kind: "proposal" }, source_key: "proposal:123",
    },
  }, res);
  assert.equal(conflictTarget, "owner_id,source_key");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.duplicate, true);
  assert.equal(res.body.project.source_key, "proposal:123");
});

test("project import rejects malformed idempotency keys", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  let databaseCalls = 0;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 });
    }
    databaseCalls++;
    throw new Error("Invalid source key must be rejected before database access");
  };
  const res = responseRecorder();
  await handler({
    method: "POST", url: "/api/developer/projects",
    headers: { authorization: "Bearer owner-session" },
    body: { approved: true, title: "Bad import", payload: {}, source_key: "proposal/123" },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "INVALID_SOURCE_KEY");
  assert.equal(databaseCalls, 0);
});


test("AI run history is owner-scoped and read-only through the developer API", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const otherOwner = "00000000-0000-4000-8000-000000000002";
  let runQuery = null;
  let runWrites = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    if (url.pathname === "/rest/v1/veyra_ai_runs") {
      runQuery = url.searchParams;
      if (init.method && init.method !== "GET") runWrites++;
      return new Response(JSON.stringify([
        { id: "33333333-3333-4333-8333-333333333333", owner_id: ownerId, status: "succeeded" },
        { id: "44444444-4444-4444-8444-444444444444", owner_id: otherOwner, status: "failed" },
      ].filter(row => row.owner_id === runQuery.get("owner_id").replace("eq.", ""))), { status: 200 });
    }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({ method: "GET", url: "/api/developer/runs", headers: { authorization: "Bearer owner-session" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(runQuery.get("owner_id"), "eq." + ownerId);
  assert.equal(res.body.runs.length, 1);
  assert.equal(res.body.runs[0].status, "succeeded");
  assert.equal(runWrites, 0);
});

test("AI run events require an owner-scoped parent run before reading events", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-test-key";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const runId = "33333333-3333-4333-8333-333333333333";
  let eventRead = false;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify({ id: ownerId }), { status: 200 });
    if (url.pathname === "/rest/v1/veyra_ai_runs") {
      assert.equal(url.searchParams.get("id"), "eq." + runId);
      assert.equal(url.searchParams.get("owner_id"), "eq." + ownerId);
      return new Response("[]", { status: 200 });
    }
    if (url.pathname === "/rest/v1/veyra_ai_run_events") { eventRead = true; return new Response("[]", { status: 200 }); }
    throw new Error("Unexpected request: " + url.pathname);
  };
  const res = responseRecorder();
  await handler({ method: "GET", url: "/api/developer/runs/" + runId + "/events", headers: { authorization: "Bearer owner-session" } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "RUN_NOT_FOUND");
  assert.equal(eventRead, false);
});
