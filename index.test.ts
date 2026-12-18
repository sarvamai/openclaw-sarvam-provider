import type {
  OpenClawPluginApi,
  ProviderCatalogContext,
  ProviderPlugin,
} from "openclaw/plugin-sdk/plugin-entry";
import { clearLiveCatalogCacheForTests } from "openclaw/plugin-sdk/provider-catalog-live-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin, { isServerlessChatModel } from "./index";
// `GET https://api.sarvam.ai/v2/models`, captured 2026-12-16 and trimmed to the fields
// discovery reads. It lists serverless chat rows, Provisioned Throughput chat rows, and
// decision and embedding rows.
import sarvamListing from "./test/fixtures/sarvam-v2-models.json" with { type: "json" };

const SARVAM_BASE_URL = "https://api.sarvam.ai/v2";

let fetchMock: ReturnType<typeof vi.fn>;

function serveListing(listing: unknown) {
  fetchMock = vi.fn(async () => Response.json(listing));
  vi.stubGlobal("fetch", fetchMock);
}

function registerSarvamProvider(): ProviderPlugin {
  const registered: ProviderPlugin[] = [];
  const api = {
    registerProvider: (provider: ProviderPlugin) => {
      registered.push(provider);
    },
    registerModelCatalogProvider: () => {},
  } as unknown as OpenClawPluginApi;
  plugin.register?.(api);
  const provider = registered[0];
  if (!provider) {
    throw new Error("expected the sarvam plugin entry to register its provider");
  }
  return provider;
}

async function runSarvamCatalog(config: ProviderCatalogContext["config"] = {}) {
  const result = await registerSarvamProvider().catalog?.run({
    config,
    env: {},
    providerIds: ["sarvam"],
    resolveProviderApiKey: () => ({ apiKey: "contract-test-key" }),
    resolveProviderAuth: () => ({ apiKey: "contract-test-key", mode: "api_key", source: "env" }),
  } as ProviderCatalogContext);
  if (!result || !("provider" in result)) {
    throw new Error("expected a single-provider sarvam catalog");
  }
  return result.provider;
}

beforeEach(() => {
  clearLiveCatalogCacheForTests();
  serveListing(sarvamListing);
});

afterEach(() => {
  clearLiveCatalogCacheForTests();
  vi.unstubAllGlobals();
});

describe("live model discovery", () => {
  it("publishes the serverless chat models and leaves Provisioned Throughput rows out", async () => {
    const provider = await runSarvamCatalog();

    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      `${SARVAM_BASE_URL}/models`,
    ]);
    const models = provider.models ?? [];
    const chatIds = models
      .filter((model) => model.inference?.chat !== false)
      .map((model) => model.id)
      .sort();
    expect(chatIds).toEqual([
      "deepseekv4.1-flash-1017",
      "deepseekv4.1-flash-1017-interactive",
      "deepseekv4.1-flash-1214",
      "gemma4",
      "glm5.3",
      "glm5.3-flash",
      "qwen38-27b",
      "sarvam-105b",
      "sarvam-105b-conversations",
    ]);
    // Provisioned Throughput needs a dedicated deployment: never offered.
    expect(models.map((model) => model.id)).not.toContain("deepseekv4-pro");
    expect(models.map((model) => model.id)).not.toContain("kimi-k3.1-pro");
    // Decision and embedding rows are never offered for chat.
    for (const id of ["clef", "sarvam-prism", "embeddinggemma-2"]) {
      expect(models.find((model) => model.id === id)?.inference?.chat ?? false).toBe(false);
    }
  });

  it("keeps the catalog's pricing, limits and thinking profile for a listed model", async () => {
    const provider = await runSarvamCatalog();
    const sarvam105b = provider.models?.find((model) => model.id === "sarvam-105b");
    expect(sarvam105b).toMatchObject({
      name: "Sarvam 105B",
      contextWindow: 128_000,
      reasoning: true,
      cost: { input: 0.10638298, output: 0.26595745 },
    });
    expect(sarvam105b?.compat).toMatchObject({
      defaultThinkingLevel: "low",
      supportedReasoningEfforts: ["none", "low", "medium", "high"],
    });
  });

  // Accepted `reasoning_effort` values and server defaults from the model pages on docs.sarvam.ai
  // (Open-weight models > Reasoning, and the Sarvam 105B page), checked 2026-12-17. GLM-5.3 is the
  // exception: the server defaults to `max`, which on long tasks reasons far longer than `high`, so the
  // plugin defaults it to `high` and keeps `max` as an opt-in.
  it.each([
    ["sarvam-105b", ["none", "low", "medium", "high"], "low"],
    ["glm5.3", ["low", "high", "max"], "high"],
    ["glm5.3-flash", ["low", "high", "max"], "high"],
    ["deepseekv4.1-flash-1214", ["none", "low", "high", "max"], "high"],
    ["deepseekv4.1-flash-1017", ["none", "low", "high", "max"], "high"],
    ["deepseekv4.1-flash-1017-interactive", ["none", "low", "high", "max"], "high"],
    ["gemma4", ["none", "low", "high", "max"], "off"],
  ])("lists the documented reasoning efforts for %s", async (id, efforts, defaultLevel) => {
    const provider = await runSarvamCatalog();
    const model = provider.models?.find((entry) => entry.id === id);
    expect(model?.compat).toMatchObject({
      supportedReasoningEfforts: efforts,
      defaultThinkingLevel: defaultLevel,
    });
    // GLM cannot turn reasoning off: off is not offered, and no level sends `none`.
    const levelMap = (model as { thinkingLevelMap?: Record<string, string | null> }).thinkingLevelMap;
    const sent = Object.values(levelMap ?? {}).filter((value) => value !== null);
    expect(sent.every((value) => efforts.includes(value as string))).toBe(true);
  });

  it("admits a new serverless chat model with the image input and thinking its row lists", async () => {
    serveListing({
      object: "list",
      data: [
        ...sarvamListing.data,
        {
          id: "sarvam-next",
          object: "model",
          type: "chat",
          access: "standard",
          display_name: "Sarvam Next",
          context_length: 65536,
          modalities: { input: ["text", "image"], output: ["text"] },
          reasoning: { can_disable: false, efforts: ["low", "high"], default_effort: "high" },
        },
        { id: "sarvam-next-dedicated", object: "model", type: "chat", access: "provisioned" },
      ],
    });
    const models = (await runSarvamCatalog()).models ?? [];
    const next = models.find((model) => model.id === "sarvam-next");
    expect(next).toMatchObject({
      name: "Sarvam Next",
      contextWindow: 65_536,
      input: ["text", "image"],
      reasoning: true,
    });
    expect(next?.compat).toMatchObject({
      supportedReasoningEfforts: ["low", "high"],
      thinkingRequired: true,
      defaultThinkingLevel: "high",
    });
    expect(models.map((model) => model.id)).not.toContain("sarvam-next-dedicated");
  });

  it("keeps a new model listed with `reasoning: null` as a plain chat model", async () => {
    // Without the row's own answer, shared discovery would borrow sarvam-105b's thinking
    // profile for this ID.
    serveListing({
      object: "list",
      data: [
        {
          id: "sarvam-lite",
          object: "model",
          type: "chat",
          access: "standard",
          modalities: { input: ["text"], output: ["text"] },
          reasoning: null,
        },
      ],
    });
    const lite = (await runSarvamCatalog()).models?.find((model) => model.id === "sarvam-lite");
    expect(lite).toMatchObject({ reasoning: false, input: ["text"] });
    expect(lite?.compat?.supportedReasoningEfforts).toBeUndefined();
  });

  it.each([
    [503, "unavailable"],
    [403, "auth-rejected"],
  ])("reports a failed listing (HTTP %i) as %s instead of an empty catalog", async (status, outcome) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("error", { status })));
    const result = await registerSarvamProvider().catalog?.run({
      config: {},
      env: {},
      providerIds: ["sarvam"],
      resolveProviderApiKey: () => ({ apiKey: "contract-test-key" }),
      resolveProviderAuth: () => ({ apiKey: "contract-test-key", mode: "api_key", source: "env" }),
    } as ProviderCatalogContext);
    expect(result).toMatchObject({ outcomes: [{ provider: "sarvam", status: outcome }] });
  });
});

describe("output cap of a model the catalog does not describe", () => {
  it("is a quarter of the window, so a small-window model keeps room for the prompt", async () => {
    serveListing({
      object: "list",
      data: [
        ...sarvamListing.data,
        { id: "sarvam-small", object: "model", type: "chat", access: "standard", context_length: 32768 },
      ],
    });
    const models = (await runSarvamCatalog()).models ?? [];
    expect(models.find((model) => model.id === "sarvam-small")?.maxTokens).toBe(8192);
    // A catalog model keeps its own cap.
    expect(models.find((model) => model.id === "sarvam-105b")?.maxTokens).toBe(32_768);
  });
});

describe("output cap of a catalog model", () => {
  // Sarvam refuses a request whose real prompt tokens plus the cap exceed the window, and OpenClaw
  // lowers the cap only by an estimate of the prompt (about characters / 4), which code exceeds.
  // So every cap stays well below the window: 131,072 where long reasoning needs it and the 1M
  // window leaves room, 32,768 (8,192 on the 32K Conversations model) elsewhere.
  it.each([
    ["sarvam-105b", 32_768],
    ["sarvam-105b-conversations", 8_192],
    ["glm5.3", 131_072],
    ["glm5.3-flash", 131_072],
    ["deepseekv4.1-flash-1214", 131_072],
    ["deepseekv4.1-flash-1017", 131_072],
    ["deepseekv4.1-flash-1017-interactive", 131_072],
    ["qwen38-27b", 32_768],
    ["gemma4", 32_768],
  ])("caps %s output at %i, under half its window", async (id, cap) => {
    serveListing(sarvamListing);
    const model = ((await runSarvamCatalog()).models ?? []).find((entry) => entry.id === id) as
      | { maxTokens?: number; contextWindow?: number }
      | undefined;
    expect(model?.maxTokens).toBe(cap);
    expect(model?.maxTokens).toBeLessThan((model?.contextWindow ?? 0) / 2);
  });
});

describe("transport turn headers", () => {
  function turnHeaders(modelId: string, sessionId?: string) {
    const state = registerSarvamProvider().resolveTransportTurnState?.({
      provider: "sarvam",
      modelId,
      sessionId,
      turnId: "turn-1",
      attempt: 0,
      transport: "stream",
    });
    return state?.headers ?? {};
  }

  it("identifies the plugin on every request", () => {
    for (const id of ["sarvam-105b", "glm5.3", "gemma4"]) {
      expect(turnHeaders(id, "s-1")["User-Agent"]).toMatch(/^openclaw-sarvam-provider\/\d+\.\d+\.\d+/);
    }
  });

  it("pins every turn of a Gemma 4 session to one replica with the session id", () => {
    expect(turnHeaders("gemma4", "s-1")["x-session-affinity"]).toBe("s-1");
    expect(turnHeaders("gemma4", "s-1")).toEqual(turnHeaders("gemma4", "s-1"));
  });

  it("sends no session affinity for other models or without a session", () => {
    expect(turnHeaders("sarvam-105b", "s-1")).not.toHaveProperty("x-session-affinity");
    expect(turnHeaders("gemma4")).not.toHaveProperty("x-session-affinity");
    expect(turnHeaders("gemma4", "  ")).not.toHaveProperty("x-session-affinity");
  });
});

describe("credentials and endpoint", () => {
  it("puts the stored key on the provider and lists models from a configured proxy without it", async () => {
    const proxyBaseUrl = "https://llm-proxy.example.com/v2";
    const provider = await runSarvamCatalog({
      models: { providers: { sarvam: { baseUrl: proxyBaseUrl, models: [] } } },
    });

    expect(provider.apiKey).toBe("contract-test-key");
    expect(provider.baseUrl).toBe(proxyBaseUrl);
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(input)).toBe(`${proxyBaseUrl}/models`);
    expect(new Headers((init as RequestInit | undefined)?.headers).get("authorization")).toBeNull();
  });

  it("never sends the API key to the public Sarvam model listing", async () => {
    const provider = await runSarvamCatalog();

    expect(provider.apiKey).toBe("contract-test-key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(input)).toBe(`${SARVAM_BASE_URL}/models`);
    const headers = new Headers((init as RequestInit | undefined)?.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("api-subscription-key")).toBeNull();
  });
});

describe("isServerlessChatModel", () => {
  it.each([
    [{ type: "chat", access: "standard" }, true],
    [{}, true],
    [{ type: "chat", access: "provisioned" }, false],
    [{ type: "decision", access: "standard" }, false],
    [{ type: "embedding" }, false],
  ])("%j -> %s", (record, expected) => {
    expect(isServerlessChatModel(record)).toBe(expected);
  });
});
