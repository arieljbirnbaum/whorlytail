export type WeekStart = "monday" | "sunday";

const storageKey = "whorlytail.weekStart";

export type WeekStartStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function browserWeekStartStorage(): WeekStartStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function isWeekStart(value: string): value is WeekStart {
  return value === "monday" || value === "sunday";
}

export function loadWeekStart(storage: WeekStartStorage | null): WeekStart {
  if (storage === null) return "monday";
  try {
    const raw = storage.getItem(storageKey);
    if (raw !== null && isWeekStart(raw)) return raw;
  } catch {
    return "monday";
  }
  return "monday";
}

export function saveWeekStart(
  weekStart: WeekStart,
  storage: WeekStartStorage | null,
): void {
  if (storage === null) return;
  try {
    storage.setItem(storageKey, weekStart);
  } catch {
    return;
  }
}
