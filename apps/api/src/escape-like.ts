/** Escapes the characters that `LIKE` treats as wildcards, so that a value matches only itself. */
export function escapeLike(value: string): string {
  return value.replaceAll(/[\\%_]/g, (character) => `\\${character}`);
}
