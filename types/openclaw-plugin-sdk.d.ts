/**
 * Declarations for the `openclaw` plugin-sdk subpaths this plugin imports that the
 * published host package ships as JavaScript only. Shapes follow the OpenClaw source
 * (`src/plugin-sdk/provider-entry.ts` and `provider-catalog-live-runtime.ts`) at the
 * version pinned in devDependencies; update them when that version changes.
 *
 * Global ambient script: no top-level imports or exports.
 */

declare module "openclaw/plugin-sdk/provider-catalog-live-runtime" {
  import type { ProviderCatalogResult } from "openclaw/plugin-sdk/plugin-entry";

  type ProviderConfig = Extract<NonNullable<ProviderCatalogResult>, { provider: unknown }>["provider"];
  export type ModelDefinitionConfig = NonNullable<ProviderConfig["models"]>[number];
  export type ModelProviderConfig = ProviderConfig & { models: ModelDefinitionConfig[] };

  export function clearLiveCatalogCacheForTests(): void;

  export function buildOpenAICompatibleLiveModels(
    rows: readonly unknown[],
    fallback: ModelProviderConfig,
    acceptUnknownModel?: (params: { id: string; record: Record<string, unknown> }) => boolean,
    unknownModelChatEvidence?: "unlikely",
  ): ModelDefinitionConfig[];
}

declare module "openclaw/plugin-sdk/provider-entry" {
  import type {
    OpenClawPluginApi,
    OpenClawPluginDefinition,
    ProviderPlugin,
  } from "openclaw/plugin-sdk/plugin-entry";

  export interface SingleProviderPluginManifest {
    setup?: { providers?: readonly { id: string; envVars?: readonly string[] }[] };
    providerAuthChoices?: readonly Record<string, unknown>[];
    modelCatalog?: Record<string, unknown>;
  }

  import type {
    ModelDefinitionConfig,
    ModelProviderConfig,
  } from "openclaw/plugin-sdk/provider-catalog-live-runtime";

  export interface OpenAICompatibleModelDiscoveryOptions {
    authentication?: "none";
    endpointPath?: string;
    projectRows?: (
      rows: readonly unknown[],
      fallback: ModelProviderConfig,
    ) => readonly ModelDefinitionConfig[];
    acceptUnknownModel?: (params: { id: string; record: Record<string, unknown> }) => boolean;
    unknownModelChatEvidence?: "unlikely";
  }

  export interface SingleProviderPluginDefinition
    extends Omit<
      ProviderPlugin,
      "id" | "label" | "docsPath" | "aliases" | "envVars" | "auth" | "catalog" | "staticCatalog"
    > {
    label: string;
    docsPath: string;
    manifestAuth?: { preserveExistingPrimary?: boolean; noteTitle?: string; noteMessage?: string };
    catalog: {
      allowExplicitBaseUrl?: boolean;
      liveModelDiscovery?: true | OpenAICompatibleModelDiscoveryOptions;
      discoveryMode?: "strict";
    };
  }

  export function defineSingleProviderPluginEntry(options: {
    id: string;
    name: string;
    description: string;
    manifest?: SingleProviderPluginManifest;
    provider?: SingleProviderPluginDefinition;
    register?: (api: OpenClawPluginApi) => void;
  }): OpenClawPluginDefinition;
}
