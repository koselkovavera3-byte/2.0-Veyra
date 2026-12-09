import { createHmac } from "node:crypto";

const json = (res, status, body) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  return res.status(status).json(body);
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const supabaseUrl = process.env.SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const rateSalt = process.env.VEYRA_INQUIRY_RATE_SALT || "";
  if (process.env.VEYRA_INQUIRIES_ENABLED !== "true" || !supabaseUrl || !serviceKey || rateSalt.length < 32) {
    return json(res, 503, { error: "INQUIRIES_NOT_CONFIGURED" });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  // Browser submissions must carry a valid same-origin Origin and Host.
  // Fail closed when either header is absent or malformed.
  if (typeof origin !== "string" || typeof host !== "string" || !origin || !host) {
    return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  }
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.origin !== origin || parsedOrigin.host.toLowerCase() !== host.toLowerCase()) {
      return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
    }
  } catch {
    return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (typeof body.website === "string" && body.website.trim()) {
    return json(res, 202, { ok: true, spam: true });
  }
  const format = typeof body.format === "string" ? body.format.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  const task = typeof body.task === "string" ? body.task.trim() : "";
  if (body.consent !== true) return json(res, 400, { error: "CONSENT_REQUIRED" });
  if (!format || format.length > 100) return json(res, 400, { error: "INVALID_FORMAT" });
  if (name.length > 100) return json(res, 400, { error: "INVALID_NAME" });
  if (contact.length < 3 || contact.length > 200) return json(res, 400, { error: "INVALID_CONTACT" });
  if (task.length < 5 || task.length > 3000) return json(res, 400, { error: "INVALID_TASK" });

  // Vercel supplies x-real-ip. Do not trust client-controlled x-forwarded-for as a fallback.
  const ip = req.headers["x-real-ip"];
  if (!ip || ip.length > 128) return json(res, 503, { error: "CLIENT_ADDRESS_UNAVAILABLE" });
  const ipHash = createHmac("sha256", rateSalt).update(ip).digest("hex");

  try {
    const response = await fetch(new URL("/rest/v1/rpc/veyra_submit_inquiry", supabaseUrl), {
      method: "POST",
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_ip_hash: ipHash,
        p_format: format,
        p_name: name || null,
        p_contact: contact,
        p_task: task,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const raw = await response.text();
    let result = null;
    try { result = raw ? JSON.parse(raw) : null; } catch { result = null; }
    if (response.status === 429 || result?.message === "INQUIRY_RATE_LIMITED") {
      return json(res, 429, { error: "RATE_LIMITED" });
    }
    if (!response.ok) return json(res, 503, { error: "INQUIRY_STORAGE_UNAVAILABLE" });
    return json(res, 201, { ok: true, id: typeof result === "string" ? result : result?.id || null });
  } catch {
    return json(res, 503, { error: "INQUIRY_STORAGE_UNAVAILABLE" });
  }
}
