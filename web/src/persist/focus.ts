import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

const prefix = "whorlytail.focusOpen.";

export type FocusStorage = KeyValueStorage;

/** Browser localStorage when available; null in private mode or non-DOM hosts. */
export function browserFocusStorage(): FocusStorage | null {
  return browserKeyValueStorage();
}

/**
 * Last-used Focus state per plan.
 * Unset → Focus closed (Plan calendar / tray first on a fresh plan).
 */
export function loadFocusOpen(
  plan: string,
  storage: FocusStorage | null,
): boolean {
  const raw = readStoredValue(storage, prefix + plan);
  if (raw === "0") return false;
  if (raw === "1") return true;
  return false;
}

export function saveFocusOpen(
  plan: string,
  open: boolean,
  storage: FocusStorage | null,
): void {
  writeStoredValue(storage, prefix + plan, open ? "1" : "0");
}
