import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { api } from "../api/api-client";

const POLL_INTERVAL_MS = 2000;

/**
 * While the conversations in `runningIds` are running on the server, checks the history every two
 * seconds. When one of them is no longer running, it reloads the route data once, so the sidebar and
 * an open chat show the finished answer. A run that starts meanwhile causes no reload.
 */
export function useRefreshWhenRunsEnd(runningIds: readonly string[]) {
  const router = useRouter();
  const watched = runningIds.join(",");

  useEffect(() => {
    if (!watched) {
      return;
    }

    let stopped = false;

    async function check() {
      try {
        const response = await api.api.assistant.$get();

        if (stopped || !response.ok) {
          return;
        }

        const { conversations } = await response.json();
        const stillRunning = new Set(conversations.flatMap((c) => (c.running ? [c.id] : [])));

        if (!stopped && watched.split(",").some((id) => !stillRunning.has(id))) {
          stopped = true;
          await router.invalidate();
        }
      } catch {
        return;
      }
    }

    const timer = setInterval(() => void check(), POLL_INTERVAL_MS);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [watched, router]);
}
