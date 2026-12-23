# Changelog

## 0.1.1

- README: the custom-endpoint example now sets each model's name and thinking levels. OpenClaw rejects a config whose
  models have no `name`, and from OpenClaw 2026.12.18, Sarvam rejects GLM-5.3 and GLM-5.3 Flash requests with a 400
  if the levels are missing. If you use a custom endpoint, add `name` and `compat` to your models as the README shows;
  updating the plugin does not change your config.
- No change to the plugin's code, models or defaults.

## 0.1.0

- Sarvam AI provider for OpenClaw: API-key setup (`--sarvam-api-key` or `SARVAM_API_KEY`), Sarvam 105B as the
  default model, and the serverless chat models from the public `https://api.sarvam.ai/v2/models` listing, fetched
  without the API key.
- Catalog rows with pricing, context windows, image input and thinking levels for Sarvam 105B, Sarvam 105B
  Conversations, GLM-5.3, GLM-5.3 Flash, DeepSeek V4.1 Flash 1214, 1017 and 1017 Interactive, Qwen 3.8 27B and
  Gemma 4 31B.
- GLM-5.3 defaults to the `high` thinking level; `max` is an opt-in, since on long tasks it reasons far longer
  than `high`.
- Requests carry `User-Agent: openclaw-sarvam-provider/<version>`, and every turn of a Gemma 4 session carries the
  same `x-session-affinity`, so it keeps hitting the prompt cache.
- A listed model the catalog does not describe gets an output cap of a quarter of its context window.
- GLM-5.3, GLM-5.3 Flash and DeepSeek V4.1 Flash get a 131,072-token output cap, so long reasoning tasks reach the
  answer. Sarvam 105B and Qwen 3.8 27B keep 32,768 and Sarvam 105B Conversations gets 8,192, so a long code prompt
  plus the cap stays inside their windows.
