import { z } from "zod";

export const versionSchema = z.number().safe().nonnegative();

/** Rejects arrays that repeat the same string field. */
export function uniqueOn<Item extends Record<Key, string>, Key extends string>(
  key: Key,
): (items: Item[]) => boolean {
  return (items) => {
    const seen = new Set<string>();
    for (const item of items) {
      const value = item[key];
      if (seen.has(value)) return false;
      seen.add(value);
    }
    return true;
  };
}
