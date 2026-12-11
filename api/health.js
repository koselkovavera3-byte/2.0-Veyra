const requiredEnv = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "VEYRA_AI_API_KEY",
  "YANDEX_API_KEY",
  "YANDEX_FOLDER_ID",
];

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  }

  const configured = Object.fromEntries(
    requiredEnv.map((name) => [name, Boolean(process.env[name])])
  );

  return res.status(200).json({
    service: "VEYRA 2.0",
    status: "ok",
    mode: "frontend_demo",
    capabilities: {
      frontend: "available",
      supabase_auth: configured.SUPABASE_URL && (configured.SUPABASE_PUBLISHABLE_KEY || configured.SUPABASE_ANON_KEY)
        ? "environment_present_not_verified"
        : "not_configured",
      api_key_store: configured.SUPABASE_URL && configured.SUPABASE_SERVICE_ROLE_KEY
        ? "environment_present_migrations_unverified"
        : "not_configured",
      ai_provider: (configured.YANDEX_API_KEY || configured.VEYRA_AI_API_KEY) && configured.YANDEX_FOLDER_ID
        ? "environment_present_not_verified"
        : (configured.YANDEX_API_KEY || configured.VEYRA_AI_API_KEY)
          ? "folder_id_not_configured"
          : "not_configured",
      developer_api: "key_management_requires_supabase_auth_service_role_and_migration",
    },
    secrets_exposed: false,
  });
}
