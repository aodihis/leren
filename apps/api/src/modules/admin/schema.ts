import { z } from "zod";

const MAX_PAGE_SIZE = 100;

/** A page of a list. `page` counts from 1. */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

/** The search and the page of the users list. */
export const listUsersQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(320).optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const userParamsSchema = z.object({ id: z.uuid() });

export const banBodySchema = z.object({
  reason: z.string().trim().min(1, "Enter a reason").max(500),
});

/** The email address of the user, typed again by the admin to confirm the deletion. */
export const deleteBodySchema = z.object({
  confirmEmail: z.string().trim().toLowerCase().min(1, "Type the email address to confirm"),
});
