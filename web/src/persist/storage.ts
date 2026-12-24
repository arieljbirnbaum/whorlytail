export type KeyValueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function browserKeyValueStorage(): KeyValueStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readStoredValue(
  storage: KeyValueStorage | null,
  key: string,
): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredValue(
  storage: KeyValueStorage | null,
  key: string,
  value: string,
): void {
  if (storage === null) return;
  try {
    storage.setItem(key, value);
  } catch {
    return;
  }
}
