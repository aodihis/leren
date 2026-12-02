import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadHarness: vi.fn(), createModel: vi.fn() }));

vi.mock("@leren/agents", () => ({
  loadHarness: mocks.loadHarness,
  createModel: mocks.createModel,
}));

const { getJudgeModel } = await import("./judge");

const model = (modelId: string, apiKeyEnv: string) => ({
  provider: "openai",
  modelId,
  apiKeyEnv,
  baseUrl: "https://gateway.test/v1",
  api: "chat",
});

/** A config whose eval judge model is `judge` and whose reply agent runs on `replyModel`. */
const configFor = (judge: string, replyModel: string) => ({
  evalJudgeModel: judge,
  agents: { reply: { model: replyModel } },
  models: {
    deepseek: model("deepseek-chat", "DEEPSEEK_KEY"),
    glm: model("glm-5.3", "GATEWAY_KEY"),
  },
});

describe("getJudgeModel", () => {
  const completion = vi.fn(async () => ({ text: "ok" }));

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("GATEWAY_KEY", "g");
    mocks.loadHarness.mockResolvedValue({ config: configFor("glm", "deepseek") });
    mocks.createModel.mockReturnValue({ provider: "openai", modelId: "judge", completion });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds the eval judge model of the config", async () => {
    await getJudgeModel({ agents: ["reply"] });

    expect(mocks.createModel).toHaveBeenCalledExactlyOnceWith({
      apiKey: "g",
      modelId: "glm-5.3",
      baseUrl: "https://gateway.test/v1",
      api: "chat",
    });
  });

  it("never sends a temperature to the judge", async () => {
    const judge = await getJudgeModel({ agents: ["reply"] });

    await judge.completion({ prompt: "Grade", temperature: 0 } as never, {} as never);

    expect(completion).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "Grade", temperature: undefined }),
      {},
    );
  });

  it("refuses to grade with a model under evaluation", async () => {
    mocks.loadHarness.mockResolvedValue({ config: configFor("deepseek", "deepseek") });

    await expect(getJudgeModel({ agents: ["reply"] })).rejects.toThrow(
      'The judge model "deepseek" is also a model under evaluation',
    );
  });

  it("names the variable that the judge model needs", async () => {
    vi.stubEnv("GATEWAY_KEY", "");

    await expect(getJudgeModel({ agents: ["reply"] })).rejects.toThrow(
      'The judge model "glm" needs GATEWAY_KEY to be set.',
    );
  });

  it("rejects a judge model that is not in the models list", async () => {
    mocks.loadHarness.mockResolvedValue({ config: configFor("missing", "deepseek") });

    await expect(getJudgeModel({ agents: ["reply"] })).rejects.toThrow('"missing"');
  });
});
