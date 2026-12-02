import { describe, expect, it } from "vitest";
import { defineHarnessConfig, resolveEmbeddingModel, resolveModel } from "./config";

const config = defineHarnessConfig({
  agents: {
    assistant: { model: "fast", prompt: "a.md" },
    reply: { model: "smart", prompt: "r.md" },
    replyTriage: { model: "fast", prompt: "t.md" },
    replyJudge: { model: "fast", prompt: "j.md" },
    replyStyle: { model: "smart", prompt: "s.md" },
    replyStyleJudge: { model: "fast", prompt: "sj.md" },
  },
  models: {
    fast: {
      provider: "openai",
      modelId: "fast-1",
      apiKeyEnv: "FAST_KEY",
      contextWindow: 1000,
      maxOutputTokens: 100,
      reasoningEfforts: [],
    },
    smart: {
      provider: "openai",
      modelId: "smart-1",
      apiKeyEnv: "SMART_KEY",
      contextWindow: 1000,
      maxOutputTokens: 100,
      reasoningEfforts: [],
    },
  },
  evalJudgeModel: "smart",
  embeddingModels: {
    small: {
      provider: "openai",
      modelId: "embed-1",
      apiKeyEnv: "EMBED_KEY",
      baseUrl: "https://embed.test/v1",
      dimensions: 8,
    },
  },
  defaultEmbeddingModel: "small",
  pluginsDir: "plugins",
});

describe("resolveModel", () => {
  it("resolves a model by its key with its API key", () => {
    const resolved = resolveModel(config, "smart", { SMART_KEY: "s" });

    expect(resolved.key).toBe("smart");
    expect(resolved.definition.modelId).toBe("smart-1");
    expect(resolved.apiKey).toBe("s");
  });

  it("lists the available keys when the key is unknown", () => {
    expect(() => resolveModel(config, "nope", {})).toThrow(/"nope".*fast, smart/);
  });

  it("names the missing API key variable", () => {
    expect(() => resolveModel(config, "fast", {})).toThrow(/FAST_KEY is not set/);
  });
});

describe("resolveEmbeddingModel", () => {
  it("uses the default embedding model when the variable is empty", () => {
    const resolved = resolveEmbeddingModel(config, { EMBEDDING_MODEL: "", EMBED_KEY: "e" });

    expect(resolved.key).toBe("small");
    expect(resolved.definition.dimensions).toBe(8);
    expect(resolved.apiKey).toBe("e");
  });

  it("lists the available keys when the key is unknown", () => {
    expect(() => resolveEmbeddingModel(config, { EMBEDDING_MODEL: "nope" })).toThrow(
      /EMBEDDING_MODEL="nope".*small/,
    );
  });

  it("names the missing API key variable", () => {
    expect(() => resolveEmbeddingModel(config, {})).toThrow(/EMBED_KEY is not set/);
  });
});
