import { DEFAULT_THEME, type ThemeId } from "../design/tokens.ts";

const storageKey = "whorlytail.theme";

export type ThemeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function browserThemeStorage(): ThemeStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function isThemeId(value: string): value is ThemeId {
  return value === "peacock" || value === "bamboo" || value === "cobalt";
}

export function loadTheme(storage: ThemeStorage | null): ThemeId {
  if (storage === null) return DEFAULT_THEME;
  try {
    const raw = storage.getItem(storageKey);
    if (raw !== null && isThemeId(raw)) return raw;
  } catch {
    return DEFAULT_THEME;
  }
  return DEFAULT_THEME;
}

export function saveTheme(theme: ThemeId, storage: ThemeStorage | null): void {
  if (storage === null) return;
  try {
    storage.setItem(storageKey, theme);
  } catch {
    return;
  }
}
