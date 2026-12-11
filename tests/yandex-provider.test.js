import test from "node:test";
import assert from "node:assert/strict";
import { generateWithYandex, YandexProviderError } from "../api/lib/yandex-provider.js";

const env = {
  YANDEX_API_KEY: "test-secret",
  YANDEX_FOLDER_ID: "b1g-testfolder",
};

test("Yandex adapter sends authenticated OpenAI-compatible request", async () => {
  let request;
  const result = await generateWithYandex(
    { messages: [{ role: "user", content: "Привет" }] },
    {
      env,
      fetchImpl: async (url, options) => {
        request = { url, options };
        return {
          ok: true,
          json: async () => ({
            model: "gpt://b1g-testfolder/yandexgpt/latest",
            choices: [{ message: { content: "Здравствуйте!" } }],
            usage: { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 },
          }),
        };
      },
    },
  );
  assert.equal(request.url, "https://ai.api.cloud.yandex.net/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Api-Key test-secret");
  assert.equal(request.options.headers["OpenAI-Project"], "b1g-testfolder");
  assert.equal(JSON.parse(request.options.body).model, "gpt://b1g-testfolder/yandexgpt/latest");
  assert.equal(result.text, "Здравствуйте!");
  assert.equal(result.usage.total_tokens, 9);
});

test("Yandex adapter requires both API key and folder ID", async () => {
  await assert.rejects(
    generateWithYandex({ messages: [{ role: "user", content: "Hi" }] }, { env: { YANDEX_API_KEY: "key" } }),
    (error) => error instanceof YandexProviderError && error.code === "YANDEX_NOT_CONFIGURED",
  );
});

test("Yandex adapter rejects invalid messages before network call", async () => {
  let called = false;
  await assert.rejects(
    generateWithYandex({ messages: [{ role: "tool", content: "not allowed" }] }, {
      env,
      fetchImpl: async () => { called = true; },
    }),
    (error) => error.code === "INVALID_MESSAGES",
  );
  assert.equal(called, false);
});

test("Yandex adapter bounds input size", async () => {
  await assert.rejects(
    generateWithYandex({ messages: [{ role: "user", content: "x".repeat(20001) }] }, { env }),
    (error) => error.code === "INPUT_LIMIT_EXCEEDED",
  );
});

test("Yandex adapter does not expose provider response details", async () => {
  await assert.rejects(
    generateWithYandex({ messages: [{ role: "user", content: "Hi" }] }, {
      env,
      fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: "private provider detail" }) }),
    }),
    (error) => error.code === "YANDEX_PROVIDER_ERROR" && !error.message.includes("private"),
  );
});
