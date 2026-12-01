/**
 * Reads the `page` search parameter of a list. The first page and an invalid value read as
 * `undefined`, so the address of the first page has no `page`.
 */
export function parsePage(value: unknown): number | undefined {
  const page = Number(value);

  return Number.isInteger(page) && page > 1 ? page : undefined;
}
