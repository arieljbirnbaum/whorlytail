const prefix = "whorlytail.focusOpen.";

export type FocusStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/** Browser localStorage when available; null in private mode or non-DOM hosts. */
export function browserFocusStorage(): FocusStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/**
 * Last-used Focus state per plan.
 * Unset → Focus closed (Plan calendar / tray first on a fresh plan).
 */
export function loadFocusOpen(
  plan: string,
  storage: FocusStorage | null,
): boolean {
  if (storage === null) return false;
  try {
    const raw = storage.getItem(prefix + plan);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    /* private mode */
  }
  return false;
}

export function saveFocusOpen(
  plan: string,
  open: boolean,
  storage: FocusStorage | null,
): void {
  if (storage === null) return;
  try {
    storage.setItem(prefix + plan, open ? "1" : "0");
  } catch {
    /* private mode */
  }
}
