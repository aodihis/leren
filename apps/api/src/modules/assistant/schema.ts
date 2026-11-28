import { z } from "zod";

/** The longest message that the assistant accepts, in characters. */
export const MAX_MESSAGE_LENGTH = 4000;

export const MAX_TITLE_LENGTH = 80;

export const sessionParamsSchema = z.object({ sessionId: z.uuid() });

export const chatQuerySchema = z.object({ sessionId: z.uuid() });

/** Whether a text is an IANA timezone name that this runtime knows. */
function isTimezone(value: string): boolean {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
}

/**
 * The metadata of the newest message of a chat request. The client sends the conversation's title
 * and the browser's timezone with every message, and they are stored with the history. A timezone
 * that is not a known IANA name is dropped, so the message is still accepted.
 */
export const chatMetadataSchema = z.object({
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
  timezone: z.string().max(64).refine(isTimezone).optional().catch(undefined),
});
