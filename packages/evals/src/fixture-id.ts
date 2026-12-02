import { createHash } from "node:crypto";

/**
 * Returns a valid version 4 UUID that is derived from a readable label, so a fixture can be named
 * by its purpose and still pass the UUID validation of the real tools. The same label always gives
 * the same UUID, and different labels give different ones.
 */
export function fixtureId(label: string): string {
  const bytes = createHash("sha256").update(label).digest().subarray(0, 16);

  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = bytes.toString("hex");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
