import type { z } from "zod";

export function readStored<Value>(
  key: string,
  schema: z.ZodType<Value>,
  fallback: Value,
): Value {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      return fallback;
    }
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

export function writeStored<Value>(key: string, value: Value): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The current page keeps the preference when the browser refuses storage.
  }
}
