import { z } from "zod";

export const emailDeliverMessageSchema = z.object({ messageId: z.uuid() });

export type EmailDeliverMessage = z.infer<typeof emailDeliverMessageSchema>;
