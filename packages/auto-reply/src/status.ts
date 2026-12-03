/** The derived period state of a playbook. */
export type AutoReplyStatus = "scheduled" | "active" | "expired";

/** The fields of a playbook that determine its period status. */
export interface AutoReplyWindow {
  startsAt: Date | null;
  endsAt: Date | null;
}

/**
 * Computes the period status of a playbook at `now`. A playbook is active from `startsAt` to
 * `endsAt`, and both bounds are inclusive. Whether the playbook is enabled is separate and is not considered.
 * `isActivePlaybook` in `@leren/db` is the same rule in SQL, together with being enabled.
 */
export function getAutoReplyStatus(period: AutoReplyWindow, now: Date): AutoReplyStatus {
  if (period.startsAt && now < period.startsAt) {
    return "scheduled";
  }

  if (period.endsAt && now > period.endsAt) {
    return "expired";
  }

  return "active";
}
