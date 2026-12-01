import { and, eq, gt, isNull, lte, or } from "drizzle-orm";

import { users } from "./schema";

/** The status reason of a message that Leren stopped handling because its user is banned. */
export const USER_BANNED = "user_banned";

/**
 * Returns whether a ban is in force: the user is banned and the ban has not expired. A banned user
 * cannot sign in, and Leren neither reads nor answers their mail (product decision 0013).
 */
export function isBanInForce(
  user: { banned?: boolean | null; banExpires?: Date | null },
  now = new Date(),
): boolean {
  return user.banned === true && (!user.banExpires || user.banExpires > now);
}

/** Matches the users whose ban is in force, by the same rule as `isBanInForce`. */
export function hasBanInForce(now = new Date()) {
  return and(eq(users.banned, true), or(isNull(users.banExpires), gt(users.banExpires, now)));
}

/** Matches the users whose ban is not in force, by the same rule as `isBanInForce`. */
export function hasNoBanInForce(now = new Date()) {
  return or(eq(users.banned, false), lte(users.banExpires, now));
}
