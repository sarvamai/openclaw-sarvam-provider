import {
  buildOpenAICompatibleLiveModels,
  type ModelDefinitionConfig,
  type ModelProviderConfig,
} from "openclaw/plugin-sdk/provider-catalog-live-runtime";
import { defineSingleProviderPluginEntry } from "openclaw/plugin-sdk/provider-entry";
import manifest from "./openclaw.plugin.json" with { type: "json" };
import packageJson from "./package.json" with { type: "json" };

const PROVIDER_ID = "sarvam";
const USER_AGENT = `openclaw-sarvam-provider/${packageJson.version}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `GET /v2/models` also lists Provisioned Throughput rows (`access: "provisioned"`), which
 * need a dedicated deployment, and non-chat rows (`type: "decision"` or `"embedding"`).
 * A model the static catalog does not publish is admitted only when it is a serverless chat
 * row. A row that carries neither field, as an OpenAI-compatible proxy lists it, is admitted.
 */
export function isServerlessChatModel(record: Record<string, unknown>): boolean {
  return (
    (record.type === undefined || record.type === "chat") &&
    (record.access === undefined || record.access === "standard")
  );
}

/**
 * Sarvam lists input modalities under `modalities.input` and describes reasoning as an
 * object (`{ efforts, can_disable, default_effort }`). The shared projection reads
 * `input_modalities` and a boolean `reasoning`, so restate those two facts in its terms.
 */
function toSharedRow(row: unknown): unknown {
  if (!isRecord(row)) {
    return row;
  }
  const input = isRecord(row.modalities) ? row.modalities.input : undefined;
  return {
    ...row,
    ...(Array.isArray(input) && row.input_modalities === undefined
      ? { input_modalities: input }
      : {}),
    ...(isRecord(row.reasoning) ? { reasoning: true } : {}),
  };
}

const THINKING_COMPAT_KEYS = [
  "supportsReasoningEffort",
  "supportedReasoningEfforts",
  "thinkingRequired",
  "thinkingLevels",
  "thinkingLevelLabels",
  "defaultThinkingLevel",
] as const;

/**
 * A listed model the catalog does not describe takes its thinking ladder from its own
 * reasoning block: the efforts Sarvam accepts (`none` when it can turn reasoning off),
 * whether reasoning is mandatory, and the server's default effort. Sarvam lists
 * `reasoning: null` for a model without reasoning controls; that answer wins over the
 * profile shared discovery borrows from a catalog row with a similar ID.
 */
function withListedThinking(
  model: ModelDefinitionConfig,
  reasoning: unknown,
): ModelDefinitionConfig {
  const efforts =
    isRecord(reasoning) && Array.isArray(reasoning.efforts)
      ? reasoning.efforts.filter((effort): effort is string => typeof effort === "string")
      : [];
  const compat: Record<string, unknown> = { ...model.compat };
  for (const key of THINKING_COMPAT_KEYS) {
    delete compat[key];
  }
  const { thinkingLevelMap: _borrowed, ...rest } = model as ModelDefinitionConfig & {
    thinkingLevelMap?: unknown;
  };
  if (!isRecord(reasoning) || efforts.length === 0) {
    return { ...rest, reasoning: false, compat } as ModelDefinitionConfig;
  }
  const defaultEffort =
    typeof reasoning.default_effort === "string" && efforts.includes(reasoning.default_effort)
      ? reasoning.default_effort
      : undefined;
  return {
    ...rest,
    reasoning: true,
    compat: {
      ...compat,
      supportsReasoningEffort: true,
      supportedReasoningEfforts: efforts,
      ...(reasoning.can_disable === false ? { thinkingRequired: true } : {}),
      ...(defaultEffort ? { defaultThinkingLevel: defaultEffort } : {}),
    },
  } as ModelDefinitionConfig;
}

/**
 * A model the catalog does not describe gets an output cap of a quarter of its window, at most the
 * cap shared discovery gives it, so a small-window model keeps room for the prompt.
 */
function withWindowedOutputCap(model: ModelDefinitionConfig): ModelDefinitionConfig {
  const { contextWindow, maxTokens } = model as { contextWindow?: number; maxTokens?: number };
  if (typeof contextWindow !== "number" || typeof maxTokens !== "number") {
    return model;
  }
  return { ...model, maxTokens: Math.min(maxTokens, Math.floor(contextWindow / 4)) };
}

export function projectSarvamModels(
  rows: readonly unknown[],
  fallback: ModelProviderConfig,
): ModelDefinitionConfig[] {
  const catalogIds = new Set(fallback.models.map((model) => model.id));
  const listedReasoning = new Map<string, unknown>();
  for (const row of rows) {
    // A row without the field (an OpenAI-compatible proxy) keeps the shared projection.
    if (isRecord(row) && typeof row.id === "string" && "reasoning" in row) {
      listedReasoning.set(row.id, row.reasoning);
    }
  }
  return buildOpenAICompatibleLiveModels(rows.map(toSharedRow), fallback, ({ record }) =>
    isServerlessChatModel(record),
  ).map((model) => {
    if (catalogIds.has(model.id)) {
      return model;
    }
    const capped = withWindowedOutputCap(model);
    return listedReasoning.has(model.id)
      ? withListedThinking(capped, listedReasoning.get(model.id))
      : capped;
  });
}

/**
 * Headers for every chat request. The User-Agent identifies the plugin, since the OpenAI client
 * otherwise sends its own. Gemma 4 keeps its prompt cache per replica, so every turn of a session
 * carries the same `x-session-affinity` and reaches the same replica; `prompt_cache_key` does not
 * route it.
 */
export function sarvamTurnHeaders(ctx: {
  modelId: string;
  sessionId?: string;
}): Record<string, string> {
  const sessionId = ctx.sessionId?.trim();
  return {
    "User-Agent": USER_AGENT,
    ...(ctx.modelId === "gemma4" && sessionId ? { "x-session-affinity": sessionId } : {}),
  };
}

export default defineSingleProviderPluginEntry({
  id: PROVIDER_ID,
  name: "Sarvam AI Provider",
  description: "Sarvam AI model provider plugin",
  manifest,
  provider: {
    label: "Sarvam AI",
    docsPath: "https://github.com/sarvamai/openclaw-sarvam-provider#readme",
    manifestAuth: {
      // Setup sets sarvam/sarvam-105b as the primary model only when none is configured yet.
      preserveExistingPrimary: true,
      noteTitle: "Sarvam AI",
      noteMessage: "Create an API key at https://dashboard.sarvam.ai",
    },
    catalog: {
      discoveryMode: "strict",
      allowExplicitBaseUrl: true,
      // `GET /v2/models` is public, so discovery sends no API key. A proxy that requires a key
      // for its listing falls back to the catalog below.
      liveModelDiscovery: { authentication: "none", projectRows: projectSarvamModels },
    },
    resolveTransportTurnState: (ctx) => ({ headers: sarvamTurnHeaders(ctx) }),
  },
});
