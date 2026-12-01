import { randomUUID } from "node:crypto";

import type { ResumableStreamStore } from "@anvia/server";
import { describe, expect, it } from "vitest";

import type { ChatRun, ChatRunRegistry } from "./types";

function createRun(overrides: Partial<ChatRun> = {}): ChatRun {
  return {
    id: randomUUID(),
    userId: randomUUID(),
    sessionId: randomUUID(),
    title: "Greeting",
    prompt: "Hi",
    startedAt: new Date().toISOString(),
    storedCount: 0,
    ...overrides,
  };
}

/** The behaviour that every run registry must have, so the in-memory and Redis ones agree. */
export function describeChatRunRegistryContract(name: string, create: () => ChatRunRegistry) {
  describe(`${name} chat run registry`, () => {
    it("registers one run per conversation and lists a user's runs", async () => {
      const registry = create();
      const run = createRun();
      const other = createRun({ userId: run.userId });

      expect(await registry.start(run)).toBe(true);
      expect(await registry.start(createRun({ ...run, id: randomUUID() }))).toBe(false);
      expect(await registry.start(other)).toBe(true);

      expect(await registry.get(run.userId, run.sessionId)).toEqual(run);
      expect((await registry.list(run.userId)).map((item) => item.id).toSorted()).toEqual(
        [run.id, other.id].toSorted(),
      );
      expect(await registry.list(randomUUID())).toEqual([]);
      await registry.close();
    });

    it("finishes only the registered run of a conversation", async () => {
      const registry = create();
      const run = createRun();

      await registry.start(run);
      await registry.finish({ ...run, id: randomUUID() });

      expect(await registry.get(run.userId, run.sessionId)).toEqual(run);

      await registry.finish(run);

      expect(await registry.get(run.userId, run.sessionId)).toBeUndefined();
      expect(await registry.list(run.userId)).toEqual([]);
      await registry.close();
    });

    it("asks the owner to stop a run and settles once the owner finishes it", async () => {
      const registry = create();
      const run = createRun();

      await registry.start(run);

      const unwatch = registry.watchStop(run.id, () => void registry.finish(run));

      expect(await registry.stop(run, 5000)).toBe("finished");
      unwatch();

      expect(await registry.get(run.userId, run.sessionId)).toBeUndefined();
      await registry.close();
    });

    it("delivers a stop that was requested before the owner watched the run", async () => {
      const registry = create();
      const run = createRun();

      await registry.start(run);

      const stopping = registry.stop(run, 5000);

      await new Promise((resolve) => setTimeout(resolve, 20));

      const unwatch = registry.watchStop(run.id, () => void registry.finish(run));

      expect(await stopping).toBe("finished");
      unwatch();
      await registry.close();
    });

    it("keeps a run that is still refreshed when its owner does not stop it in time", async () => {
      const registry = create();
      const run = createRun();

      await registry.start(run);

      expect(await registry.stop(run, 50)).toBe("running");
      expect(await registry.get(run.userId, run.sessionId)).toEqual(run);
      await registry.close();
    });

    it("stores a refreshed run only while it is the registered one", async () => {
      const registry = create();
      const run = createRun();

      await registry.start(run);
      await registry.refresh({ ...run, storedCount: 4 });
      await registry.refresh({ ...run, id: randomUUID(), storedCount: 9 });

      expect((await registry.get(run.userId, run.sessionId))?.storedCount).toBe(4);
      await registry.close();
    });
  });
}

type Event = { text: string };

/** Reads every record of a stream after `after` until the store ends the subscription. */
async function read(store: ResumableStreamStore<Event>, streamId: string, after = 0) {
  const records = [];

  for await (const record of store.subscribe({ streamId, after })) {
    records.push({ eventId: record.eventId, event: record.event });
  }

  return records;
}

/** The behaviour that every resumable stream store must have, as Anvia's memory store defines it. */
export function describeResumableStreamStoreContract(
  name: string,
  create: () => ResumableStreamStore<Event>,
) {
  describe(`${name} resumable stream store`, () => {
    it("replays the events after a cursor of an ended stream", async () => {
      const store = create();
      const streamId = randomUUID();

      await store.open({ streamId });
      await store.append({ streamId, event: { text: "a" } });
      await store.append({ streamId, event: { text: "b" } });

      expect(await store.close({ streamId, status: "completed" })).toEqual({
        status: "completed",
        lastEventId: 2,
      });
      expect(await read(store, streamId, 1)).toEqual([{ eventId: 2, event: { text: "b" } }]);
      expect(await store.status({ streamId })).toEqual({ status: "completed", lastEventId: 2 });
    });

    it("delivers events to a reader until the stream ends", async () => {
      const store = create();
      const streamId = randomUUID();

      await store.open({ streamId });
      await store.append({ streamId, event: { text: "a" } });

      const reading = read(store, streamId);

      await store.append({ streamId, event: { text: "b" } });
      await store.close({ streamId, status: "completed" });

      expect(await reading).toEqual([
        { eventId: 1, event: { text: "a" } },
        { eventId: 2, event: { text: "b" } },
      ]);
    });

    it("reports a stream it does not know as missing and refuses to open a running one twice", async () => {
      const store = create();
      const streamId = randomUUID();

      expect(await store.status({ streamId })).toEqual({ status: "missing", lastEventId: 0 });
      expect(await read(store, streamId)).toEqual([]);

      await store.open({ streamId });

      await expect(store.open({ streamId })).rejects.toThrow();
    });
  });
}
