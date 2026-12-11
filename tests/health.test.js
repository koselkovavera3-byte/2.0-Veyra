import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/health.js";

function invoke() {
  const headers = {};
  let statusCode = 0;
  let body;
  const res = {
    setHeader(name, value) { headers[name] = value; return this; },
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; },
  };
  handler({ method: "GET" }, res);
  return { headers, statusCode, body };
}

test("health reports Supabase Auth as configured with publishable key", () => {
  const original = { ...process.env };
  try {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
    delete process.env.SUPABASE_ANON_KEY;
    const result = invoke();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.capabilities.supabase_auth, "environment_present_not_verified");
  } finally {
    for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"]) delete process.env[key];
    for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"]) if (original[key] !== undefined) process.env[key] = original[key];
  }
});

test("health recognizes the anon-key fallback accepted by the server", () => {
  const original = { ...process.env };
  try {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    process.env.SUPABASE_ANON_KEY = "anon-test-key";
    const result = invoke();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.capabilities.supabase_auth, "environment_present_not_verified");
  } finally {
    for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"]) delete process.env[key];
    for (const key of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"]) if (original[key] !== undefined) process.env[key] = original[key];
  }
});
