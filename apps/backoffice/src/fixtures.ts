/** An overview as the API returns it, for tests that render the overview page. */
export const OVERVIEW = {
  users: { total: 12, newLast7Days: 3, newLast30Days: 7, banned: 1 },
  mailboxes: [
    { provider: "google", status: "active", total: 9 },
    { provider: "microsoft", status: "revoked", total: 2 },
  ],
  emails: {
    stuck: 1,
    byStatus: { queued: 4, processing: 2, drafted: 31, sent: 18, failed: 5 },
    byOutcome: { answer: 49, escalate: 11 },
    deliveryFailed: 2,
  },
  playbooks: { total: 20, enabled: 15, active: 13 },
};
