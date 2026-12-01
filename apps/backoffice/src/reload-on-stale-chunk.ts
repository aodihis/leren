const RELOADED_AT_KEY = "leren:backoffice:reloaded-for-chunk-at";

/** A second reload within this time means the chunk is missing from the new build too. */
const RELOAD_WINDOW_MS = 60 * 1000;

function lastReload(): number {
  try {
    return Number(window.sessionStorage.getItem(RELOADED_AT_KEY) ?? 0);
  } catch {
    return Date.now();
  }
}

/**
 * Reloads the page when a chunk of the build it loaded is gone, which happens after a deploy
 * replaces the backoffice image, so the page picks up the new build. It reloads at most once a
 * minute, and otherwise lets the error surface.
 */
export function reloadOnStaleChunk(
  reload: () => void = () => window.location.reload(),
): () => void {
  const onPreloadError = (event: Event) => {
    if (Date.now() - lastReload() < RELOAD_WINDOW_MS) {
      return;
    }

    event.preventDefault();

    try {
      window.sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
    } catch {
      return;
    }

    reload();
  };

  window.addEventListener("vite:preloadError", onPreloadError);

  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}
