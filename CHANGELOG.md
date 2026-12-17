# Changelog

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
- Catalog models use their full output limits (131,072 on GLM-5.3, 384,000 on DeepSeek V4.1 Flash, 128,000 on
  Sarvam 105B) instead of 32,768, so long reasoning tasks reach the answer.
