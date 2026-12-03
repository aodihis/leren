import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createRedisSessionStorage } from "./redis";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";

describe("Redis session storage", () => {
  const prefix = `test-sessions-${randomUUID()}`;
  const storage = createRedisSessionStorage({ url: REDIS_URL, prefix });

  beforeAll(() => storage.ping());

  afterAll(() => storage.close());

  it("returns a stored value until it is deleted", async () => {
    await storage.set("token", "value", 60);

    expect(await storage.get("token")).toBe("value");

    await storage.delete("token");

    expect(await storage.get("token")).toBeNull();
  });

  it("expires a value after its lifetime", async () => {
    await storage.set("short", "value", 1);
    await new Promise((resolve) => setTimeout(resolve, 1200));

    expect(await storage.get("short")).toBeNull();
  });

  it("returns and removes a value in one step", async () => {
    await storage.set("once", "value", 60);

    expect(await storage.getAndDelete("once")).toBe("value");
    expect(await storage.getAndDelete("once")).toBeNull();
  });

  it("counts within a window that starts at the first increment", async () => {
    expect(await storage.increment("counter", 60)).toBe(1);
    expect(await storage.increment("counter", 60)).toBe(2);
  });

  it("answers a ping while Redis is reachable", async () => {
    await expect(storage.ping()).resolves.toBeUndefined();
  });

  it("never stores verification codes", async () => {
    await storage.set("verification:code", "123456", 60);

    expect(await storage.get("verification:code")).toBeNull();
  });

  it("treats a read from an unreachable Redis as a miss and drops a write", async () => {
    const onError = vi.fn();
    const unreachable = createRedisSessionStorage({ url: "redis://localhost:1", onError });

    expect(await unreachable.get("token")).toBeNull();
    await unreachable.set("token", "value", 60);
    expect(onError).toHaveBeenCalledTimes(2);
    await expect(unreachable.delete("token")).rejects.toThrow();
    await expect(unreachable.ping()).rejects.toThrow();

    unreachable.close().catch(() => undefined);
  });
});
