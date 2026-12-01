import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { describeChatRunRegistryContract, describeResumableStreamStoreContract } from "./contract";
import { createRedisChatRunRegistry } from "./redis-registry";
import { createRedisResumableStreamStore } from "./redis-stream-store";
import type { ChatRun } from "./types";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";

function createTestRun(): ChatRun {
  return {
    id: randomUUID(),
    userId: randomUUID(),
    sessionId: randomUUID(),
    title: "Greeting",
    prompt: "Hi",
    startedAt: new Date().toISOString(),
    storedCount: 0,
  };
}

describeChatRunRegistryContract("Redis", () =>
  createRedisChatRunRegistry({ url: REDIS_URL, prefix: "test-chat-runs" }),
);

describeResumableStreamStoreContract("Redis", () =>
  createRedisResumableStreamStore({ url: REDIS_URL, prefix: "test-chat-streams" }),
);

describe("Redis chat run registry across processes", () => {
  it("delivers a stop from one registry to the owner of the run in another", async () => {
    const owner = createRedisChatRunRegistry({ url: REDIS_URL, prefix: "test-chat-runs" });
    const other = createRedisChatRunRegistry({ url: REDIS_URL, prefix: "test-chat-runs" });
    const run = createTestRun();

    await owner.start(run);
    owner.watchStop(run.id, () => void owner.finish(run));

    expect((await other.get(run.userId, run.sessionId))?.id).toBe(run.id);

    await other.stop(run, 5000);

    expect(await other.get(run.userId, run.sessionId)).toBeUndefined();
    await Promise.all([owner.close(), other.close()]);
  });
});

describe("Redis chat run registry with a crashed owner", () => {
  it("removes a run that nobody stops and nobody refreshes", async () => {
    const registry = createRedisChatRunRegistry({
      url: REDIS_URL,
      prefix: "test-chat-runs",
      runTtlMs: 5000,
      staleAfterMs: 100,
    });

    const run = createTestRun();

    await registry.start(run);
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(await registry.stop(run, 50)).toBe("removed");
    expect(await registry.get(run.userId, run.sessionId)).toBeUndefined();
    await registry.close();
  });
});

describe("Redis resumable stream store expiry", () => {
  it("keeps a running stream while its owner keeps it alive, and ends it after", async () => {
    const store = createRedisResumableStreamStore<{ text: string }>({
      url: REDIS_URL,
      prefix: "test-chat-streams",
      runningTtlMs: 100,
    });

    const streamId = randomUUID();

    await store.open({ streamId });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await store.keepAlive({ streamId });
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect((await store.status({ streamId })).status).toBe("running");

    await new Promise((resolve) => setTimeout(resolve, 150));

    expect((await store.status({ streamId })).status).toBe("missing");
    await store.quit();
  });
});

describe("Redis chat run registry expiry", () => {
  it("forgets a run that is not refreshed within the expiry", async () => {
    const registry = createRedisChatRunRegistry({
      url: REDIS_URL,
      prefix: "test-chat-runs",
      runTtlMs: 100,
    });

    const run = createTestRun();

    await registry.start(run);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await registry.refresh(run);
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(await registry.get(run.userId, run.sessionId)).toEqual(run);

    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(await registry.get(run.userId, run.sessionId)).toBeUndefined();
    expect(await registry.list(run.userId)).toEqual([]);
    await registry.close();
  });
});
