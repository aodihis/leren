import { afterEach, describe, expect, it, vi } from "vitest";

import { reloadOnStaleChunk } from "./reload-on-stale-chunk";

function failChunk(): Event {
  const event = new Event("vite:preloadError", { cancelable: true });

  window.dispatchEvent(event);

  return event;
}

describe("reloading on a stale chunk", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) {
      cleanup();
    }

    window.sessionStorage.clear();
    vi.useRealTimers();
  });

  it("reloads once when a chunk is missing, and lets a second failure surface", () => {
    const reload = vi.fn();

    cleanups.push(reloadOnStaleChunk(reload));

    expect(failChunk().defaultPrevented).toBe(true);
    expect(failChunk().defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("reloads again for a later deploy", () => {
    vi.useFakeTimers();

    const reload = vi.fn();

    cleanups.push(reloadOnStaleChunk(reload));
    failChunk();
    vi.advanceTimersByTime(61 * 1000);
    failChunk();

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("lets the error surface when the reload time cannot be stored", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    const reload = vi.fn();

    cleanups.push(reloadOnStaleChunk(reload));

    expect(failChunk().defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
