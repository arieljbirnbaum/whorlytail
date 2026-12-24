import { DEFAULT_THEME, THEMES, type ThemeId } from "../design/tokens.ts";
import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

const storageKey = "whorlytail.theme";

export type ThemeStorage = KeyValueStorage;

export function browserThemeStorage(): ThemeStorage | null {
  return browserKeyValueStorage();
}

export function isThemeId(value: string): value is ThemeId {
  return THEMES.some((entry) => entry.id === value);
}

export function loadTheme(storage: ThemeStorage | null): ThemeId {
  const raw = readStoredValue(storage, storageKey);
  if (raw !== null && isThemeId(raw)) return raw;
  return DEFAULT_THEME;
}

export function saveTheme(theme: ThemeId, storage: ThemeStorage | null): void {
  writeStoredValue(storage, storageKey, theme);
}
