import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { api } from "../api/api-client";

const POLL_INTERVAL_MS = 2000;

/**
 * While the conversations in `runningIds` run on the server, checks the history every two seconds
 * and reloads the route data once when one of them has ended, so the page shows its answer. A
 * reload that fails is retried on the next check.
 */
export function useRefreshWhenRunsEnd(runningIds: readonly string[]) {
  const router = useRouter();
  const watched = runningIds.join(",");

  useEffect(() => {
    if (!watched) {
      return;
    }

    const state = { stopped: false, checking: false };

    async function check() {
      if (state.checking) {
        return;
      }

      state.checking = true;

      try {
        const response = await api.api.assistant.$get();

        if (state.stopped || !response.ok) {
          return;
        }

        const { conversations } = await response.json();
        const stillRunning = new Set(conversations.flatMap((c) => (c.running ? [c.id] : [])));

        if (!state.stopped && watched.split(",").some((id) => !stillRunning.has(id))) {
          await router.invalidate();
          state.stopped = true;
        }
      } catch {
        return;
      } finally {
        state.checking = false;
      }
    }

    const timer = setInterval(() => void check(), POLL_INTERVAL_MS);

    return () => {
      state.stopped = true;
      clearInterval(timer);
    };
  }, [watched, router]);
}
