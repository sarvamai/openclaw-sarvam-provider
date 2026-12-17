// Live checks against https://api.sarvam.ai. Run with `SARVAM_API_KEY=... npm run test:live`.
// They compare the catalog with Sarvam's own model listing and send one request per thinking
// level the catalog offers, so a changed model shows up before users hit it.
import { describe, expect, it } from "vitest";
import manifest from "./openclaw.plugin.json" with { type: "json" };

const API = "https://api.sarvam.ai/v2";
const apiKey = process.env.SARVAM_API_KEY;
const catalog = manifest.modelCatalog.providers.sarvam;

type ListedModel = {
  id: string;
  type?: string;
  access?: string;
  context_length?: number;
  modalities?: { input?: string[] };
  reasoning?: { efforts?: string[]; can_disable?: boolean } | null;
};

async function listModels(): Promise<ListedModel[]> {
  const response = await fetch(`${API}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: ListedModel[] }).data;
}

async function chat(model: string, reasoningEffort?: string) {
  const response = await fetch(`${API}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "What is 17*23? Reply with just the number." }],
      max_completion_tokens: 4096,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    }),
  });
  const body = (await response.json()) as {
    usage?: { completion_tokens_details?: { reasoning_tokens?: number } };
  };
  return {
    status: response.status,
    reasoningTokens: body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}

describe.skipIf(!apiKey)("Sarvam live API", () => {
  it("lists every catalog model as a serverless chat model with the same limits", async () => {
    const listed = new Map((await listModels()).map((model) => [model.id, model]));
    for (const model of catalog.models) {
      const row = listed.get(model.id);
      expect(row, `${model.id} is listed`).toBeDefined();
      expect(row?.type, model.id).toBe("chat");
      expect(row?.access, model.id).toBe("standard");
      expect(row?.context_length, model.id).toBe(model.contextWindow);
      expect(row?.modalities?.input?.includes("image") ?? false, model.id).toBe(
        model.input.includes("image"),
      );
    }
  });

  it("accepts every effort the catalog sends, and `none` turns reasoning off", async () => {
    const results = await Promise.all(
      catalog.models.flatMap((model) =>
        (model.compat.supportedReasoningEfforts ?? []).map(async (effort) => ({
          model: model.id,
          effort,
          ...(await chat(model.id, effort)),
        })),
      ),
    );
    for (const result of results) {
      expect(result.status, `${result.model} ${result.effort}`).toBe(200);
      if (result.effort === "none") {
        expect(result.reasoningTokens, `${result.model} none`).toBe(0);
      }
    }
  }, 300_000);

  it("rejects `none` on the models the catalog marks as always thinking", async () => {
    for (const model of catalog.models.filter((row) => row.compat.thinkingRequired)) {
      expect((await chat(model.id, "none")).status, model.id).toBe(400);
    }
  }, 120_000);
});
