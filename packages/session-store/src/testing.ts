import type { SessionStorage } from "./redis";

/**
 * Creates a session storage that keeps its entries in memory. While `unreachable` is true it
 * behaves like a Redis that cannot be reached: reads miss, writes are dropped, and deletes and
 * pings reject.
 */
export function createInMemorySessionStorage(): SessionStorage & { unreachable: boolean } {
  const entries = new Map<string, string>();

  const storage = {
    unreachable: false,
    get: (key: string) => Promise.resolve(storage.unreachable ? null : (entries.get(key) ?? null)),
    getAndDelete: (key: string) => {
      const value = entries.get(key) ?? null;

      entries.delete(key);

      return Promise.resolve(value);
    },
    increment: () => Promise.resolve(1),
    set: (key: string, value: string) => {
      if (!storage.unreachable) {
        entries.set(key, value);
      }

      return Promise.resolve();
    },
    delete: (key: string) => {
      if (storage.unreachable) {
        return Promise.reject(new Error("Redis is unreachable"));
      }

      entries.delete(key);

      return Promise.resolve();
    },
    ping: () =>
      storage.unreachable ? Promise.reject(new Error("Redis is unreachable")) : Promise.resolve(),
    close: () => Promise.resolve(),
  };

  return storage;
}
