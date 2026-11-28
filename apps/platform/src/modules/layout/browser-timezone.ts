/**
 * Returns the IANA timezone that the browser is set to.
 */
export function getBrowserTimezone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
