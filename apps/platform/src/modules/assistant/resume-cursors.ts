/** The key under which `useChat` keeps the resume cursor of the chat `sessionId`. */
export function resumeKeyOf(sessionId: string): string {
  return `leren:chat:${sessionId}`;
}

/**
 * The browser's local storage, or null when the browser blocks it, in which case chats do not
 * resume.
 */
export function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Removes the saved resume cursors of the chat `sessionId`, or of every chat. A cursor holds the
 * chat's messages, so it is removed once nothing needs to resume. `useChat` prefixes the keys, so
 * they are matched by their end.
 */
export function clearResumeCursors(sessionId?: string): void {
  const storage = localStorageOrNull();

  if (!storage) {
    return;
  }

  const matches = (key: string) =>
    sessionId === undefined ? key.includes("leren:chat:") : key.endsWith(resumeKeyOf(sessionId));

  for (const key of Object.keys(storage).filter(matches)) {
    storage.removeItem(key);
  }
}
