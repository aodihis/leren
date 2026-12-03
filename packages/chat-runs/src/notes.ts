export const STOPPED_NOTE = "You stopped this answer.";

export const INTERRUPTED_NOTE = "This answer was interrupted.";

export const FAILED_NOTE = "This answer failed.";

/** Whether `text` is one of the notes that end the history of an unfinished answer. */
export function isEndNote(text: string): boolean {
  return text === STOPPED_NOTE || text === INTERRUPTED_NOTE || text === FAILED_NOTE;
}
