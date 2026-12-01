import { and, eq, gte, isNull, lte, or } from "drizzle-orm";

import { playbooks } from "./schema";

/**
 * Matches the playbooks that are enabled and inside their period at `now` (decision 0036). The
 * period rule is the one of `getAutoReplyStatus` in `@leren/auto-reply`: both bounds are inclusive,
 * and a missing bound is open.
 */
export function isActivePlaybook(now = new Date()) {
  return and(
    eq(playbooks.enabled, true),
    or(isNull(playbooks.startsAt), lte(playbooks.startsAt, now)),
    or(isNull(playbooks.endsAt), gte(playbooks.endsAt, now)),
  );
}
