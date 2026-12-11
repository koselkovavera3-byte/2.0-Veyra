const ENDPOINT = "https://ai.api.cloud.yandex.net/v1/chat/completions";
const MAX_MESSAGES = 20;
const MAX_INPUT_CHARS = 20000;

export class YandexProviderError extends Error {
  constructor(code) {
    super(code);
    this.name = "YandexProviderError";
    this.code = code;
  }
}

export async function generateWithYandex(
  { messages, maxTokens = 1000, temperature = 0.2 },
  { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {},
) {
  const apiKey = env.YANDEX_API_KEY || env.VEYRA_AI_API_KEY || "";
  const folderId = env.YANDEX_FOLDER_ID || "";
  const modelName = env.YANDEX_MODEL || "yandexgpt/latest";

  if (!apiKey || !folderId) throw new YandexProviderError("YANDEX_NOT_CONFIGURED");
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new YandexProviderError("INVALID_MESSAGES");
  }

  let totalChars = 0;
  const safeMessages = messages.map((message) => {
    if (!message || !["system", "user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" || !message.content.trim()) {
      throw new YandexProviderError("INVALID_MESSAGES");
    }
    totalChars += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (!safeMessages.some((message) => message.role === "user") || totalChars > MAX_INPUT_CHARS) {
    throw new YandexProviderError("INPUT_LIMIT_EXCEEDED");
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 2000 ||
      !Number.isFinite(temperature) || temperature < 0 || temperature > 1) {
    throw new YandexProviderError("INVALID_GENERATION_OPTIONS");
  }
  if (!/^[a-zA-Z0-9-]{3,80}$/.test(folderId) ||
      !/^[a-zA-Z0-9._/-]{1,80}$/.test(modelName)) {
    throw new YandexProviderError("INVALID_YANDEX_CONFIGURATION");
  }

  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Api-Key ${apiKey}`,
        "OpenAI-Project": folderId,
      },
      body: JSON.stringify({
        model: `gpt://${folderId}/${modelName}`,
        messages: safeMessages,
        max_tokens: maxTokens,
        temperature,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new YandexProviderError("YANDEX_REQUEST_FAILED");
  }

  if (!response.ok) throw new YandexProviderError("YANDEX_PROVIDER_ERROR");

  let data;
  try {
    data = await response.json();
  } catch {
    throw new YandexProviderError("YANDEX_INVALID_RESPONSE");
  }
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new YandexProviderError("YANDEX_INVALID_RESPONSE");
  }

  return {
    text,
    model: typeof data.model === "string" ? data.model : `gpt://${folderId}/${modelName}`,
    usage: data.usage && typeof data.usage === "object"
      ? {
          prompt_tokens: Number.isFinite(data.usage.prompt_tokens) ? data.usage.prompt_tokens : null,
          completion_tokens: Number.isFinite(data.usage.completion_tokens) ? data.usage.completion_tokens : null,
          total_tokens: Number.isFinite(data.usage.total_tokens) ? data.usage.total_tokens : null,
        }
      : null,
  };
}
