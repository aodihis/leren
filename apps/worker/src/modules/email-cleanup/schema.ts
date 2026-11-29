import { z } from "zod";

/** The payload of `email.cleanup`. A run takes no input, because it reads the clock. */
export const emailCleanupPayloadSchema = z.object({});
