const prefix = "whorlytail.focusOpen.";

type FocusStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function defaultStorage(): FocusStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/** Last-used Focus state per plan. Missing → Focus open (Do). */
export function loadFocusOpen(
  plan: string,
  storage: FocusStorage | null = defaultStorage(),
): boolean {
  if (storage === null) return true;
  try {
    const raw = storage.getItem(prefix + plan);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    /* private mode */
  }
  return true;
}

export function saveFocusOpen(
  plan: string,
  open: boolean,
  storage: FocusStorage | null = defaultStorage(),
): void {
  if (storage === null) return;
  try {
    storage.setItem(prefix + plan, open ? "1" : "0");
  } catch {
    /* private mode */
  }
}
