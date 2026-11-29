/**
 * The reasons that the gate stores on an email that no playbook handles (decision 0073). They are
 * the only reasons of a `not_applicable` message that has no decision, so they tell an email that
 * the gate ignored apart from one that the pipeline found does not apply.
 */
export const GATE_SKIP_REASONS = [
  "no_active_playbook",
  "account_unavailable",
  "bulk_mail",
  "sender_not_allowed",
  "thread_mode",
  "recipient_role",
  "not_sole_recipient",
] as const;

export type GateSkipReason = (typeof GATE_SKIP_REASONS)[number];

/** Whether a message was ignored by the gate, which keeps it without its body. */
export function isIgnoredByGate(status: string, statusReason: string | null): boolean {
  return status === "not_applicable" && GATE_SKIP_REASONS.some((reason) => reason === statusReason);
}
