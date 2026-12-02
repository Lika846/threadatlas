/** Hashes and display ids for the atlas (`atlas.ts`, `section-atlas.ts`). Pure. */

/** FNV-1a style hash of a string, two 32-bit halves in base 36. */
export function hash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/** Unique ids from each group's most typical member (a conversation id or a section key). */
export function stableIds(prefix: string, typicalIds: readonly string[]): string[] {
  const seen = new Set<string>();
  return typicalIds.map((id) => {
    let out = `${prefix}${hash(id).slice(0, 8)}`;
    for (let k = 2; seen.has(out); k++) out = `${prefix}${hash(id).slice(0, 8)}-${k}`;
    seen.add(out);
    return out;
  });
}
