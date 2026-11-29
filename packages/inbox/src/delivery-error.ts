/** A delivery error as its code, such as `delivery_unavailable`, and the provider's detail. */
export type DeliveryError = { code: string; detail: string | null };

const SEPARATOR = ": ";

/**
 * Writes a delivery error as it is stored: the code alone, or the code, `: ` and the detail. It is
 * the only writer of the format that `parseDeliveryError` reads.
 */
export function formatDeliveryError(code: string, detail: string = code): string {
  return detail === code ? code : `${code}${SEPARATOR}${detail}`;
}

/** Reads a stored delivery error back into its code and detail. */
export function parseDeliveryError(stored: string): DeliveryError {
  const at = stored.indexOf(SEPARATOR);

  return at === -1
    ? { code: stored, detail: null }
    : { code: stored.slice(0, at), detail: stored.slice(at + SEPARATOR.length) };
}
