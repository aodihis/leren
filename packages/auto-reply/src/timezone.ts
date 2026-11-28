/**
 * Reports whether `timezone` is an IANA zone name that the runtime knows. A playbook's timezone and
 * the browser timezone that the assistant uses for a new playbook are both checked with it, so they
 * accept the same names.
 */
export function isTimezone(timezone: string): boolean {
  try {
    return (
      new Intl.DateTimeFormat(undefined, { timeZone: timezone }).resolvedOptions().timeZone !== ""
    );
  } catch {
    return false;
  }
}
