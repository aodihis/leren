import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findHarnessConfig, loadHarness } from "./harness";

const CONFIG = `export default {
  agents: {
    assistant: { model: "small", prompt: "prompts/assistant.md" },
    reply: { model: "thinker", prompt: "prompts/reply.md", reasoning: "minimal", maxTokens: 50 },
    replyTriage: { model: "thinker", prompt: "prompts/reply-triage.md" },
    replyJudge: { model: "small", prompt: "prompts/reply-judge.md" },
    replyStyle: { model: "small", prompt: "prompts/reply-style.md" },
    replyStyleJudge: { model: "small", prompt: "prompts/reply-style-judge.md" },
  },
  models: {
    small: {
      provider: "openai",
      modelId: "small-1",
      apiKeyEnv: "TEST_KEY",
      baseUrl: "https://gateway.test/v1",
      api: "chat",
      contextWindow: 1000,
      maxOutputTokens: 100,
      reasoningEfforts: [],
    },
    thinker: {
      provider: "openai",
      modelId: "thinker-1",
      apiKeyEnv: "TEST_KEY",
      baseUrl: "https://gateway.test/v1",
      api: "chat",
      contextWindow: 1000,
      maxOutputTokens: 100,
      reasoningEfforts: ["minimal", "low"],
      defaultReasoningEffort: "low",
    },
  },
  evalJudgeModel: "thinker",
  pluginsDir: "plugins",
};
`;

const PROMPTS = [
  "assistant",
  "reply",
  "reply-triage",
  "reply-judge",
  "reply-style",
  "reply-style-judge",
];

const paths = { root: "" };

beforeEach(async () => {
  paths.root = await mkdtemp(join(tmpdir(), "harness-"));
  await mkdir(join(paths.root, "prompts"));
  await mkdir(join(paths.root, "nested", "deeper"), { recursive: true });

  for (const name of PROMPTS) {
    await writeFile(join(paths.root, "prompts", `${name}.md`), `${name} prompt.`);
  }

  await writeFile(join(paths.root, "harness.config.ts"), CONFIG);
});

afterEach(async () => {
  await rm(paths.root, { recursive: true, force: true });
});

describe("findHarnessConfig", () => {
  it("finds the config in a parent directory", () => {
    expect(findHarnessConfig(join(paths.root, "nested", "deeper"))).toBe(
      join(paths.root, "harness.config.ts"),
    );
  });
});

describe("loadHarness", () => {
  it("loads the config, resolves paths against its directory and reads prompts", async () => {
    const harness = await loadHarness({
      startDir: join(paths.root, "nested"),
      env: { TEST_KEY: "key" },
    });

    expect(harness.rootDir).toBe(paths.root);
    expect(harness.pluginsDir).toBe(join(paths.root, "plugins"));
    expect(harness.agent("reply").instructions).toBe("reply prompt.");
    expect(harness.agent("replyTriage").instructions).toBe("reply-triage prompt.");
  });

  it("builds an agent with the effort and the token limit of its config", async () => {
    const harness = await loadHarness({ startDir: paths.root, env: { TEST_KEY: "key" } });
    const reply = harness.agent("reply");

    expect(reply.model.controls?.reasoningEffort?.options).toEqual(["minimal", "low"]);
    expect(reply.controls).toEqual({ reasoningEffort: "minimal" });
    expect(reply.maxTokens).toBe(50);
  });

  it("runs an agent without a configured effort at the default effort of its model", async () => {
    const harness = await loadHarness({ startDir: paths.root, env: { TEST_KEY: "key" } });

    expect(harness.agent("replyTriage").controls).toEqual({ reasoningEffort: "low" });
    expect(harness.agent("replyTriage").maxTokens).toBeUndefined();
    expect(harness.agent("assistant").controls).toBeUndefined();
  });

  it("reports a missing API key when an agent is built", async () => {
    const harness = await loadHarness({ startDir: paths.root, env: {} });

    expect(() => harness.agent("reply")).toThrow("TEST_KEY is not set");
  });

  it("rejects an agent whose model is not configured", async () => {
    await writeFile(
      join(paths.root, "harness.config.ts"),
      CONFIG.replace('reply: { model: "thinker"', 'reply: { model: "missing"'),
    );

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow(
      'The model "missing" of the agent "reply"',
    );
  });

  it("rejects an agent whose reasoning effort its model does not list", async () => {
    await writeFile(
      join(paths.root, "harness.config.ts"),
      CONFIG.replace('reasoning: "minimal"', 'reasoning: "high"'),
    );

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow(
      'The reasoning effort "high" of the agent "reply"',
    );
  });

  it("rejects an eval judge model that is not configured", async () => {
    await writeFile(
      join(paths.root, "harness.config.ts"),
      CONFIG.replace('evalJudgeModel: "thinker"', 'evalJudgeModel: "missing"'),
    );

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow(
      'The eval judge model "missing"',
    );
  });

  it("rejects a prompt file that does not exist", async () => {
    await rm(join(paths.root, "prompts", "reply-judge.md"));

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow("reply-judge.md");
  });

  it("rejects a default reasoning effort the model does not support", async () => {
    await writeFile(
      join(paths.root, "harness.config.ts"),
      CONFIG.replace("reasoningEfforts: []", 'reasoningEfforts: [], defaultReasoningEffort: "low"'),
    );

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow("reasoning effort");
  });

  it("rejects a model that lists reasoning efforts without a default", async () => {
    await writeFile(
      join(paths.root, "harness.config.ts"),
      CONFIG.replace('      defaultReasoningEffort: "low",\n', ""),
    );

    await expect(loadHarness({ startDir: paths.root })).rejects.toThrow(
      '"thinker" lists reasoning efforts but has no default reasoning effort.',
    );
  });
});
