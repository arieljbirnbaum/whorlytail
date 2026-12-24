import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_THEME, THEMES } from "../../src/design/tokens.ts";
import {
  isThemeId,
  loadTheme,
  saveTheme,
  type ThemeStorage,
} from "../../src/persist/theme.ts";

function memoryStorage(): ThemeStorage {
  const values = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      const value = values.get(key);
      return value === undefined ? null : value;
    },
    setItem(key: string, value: string): void {
      values.set(key, value);
    },
  };
}

test("isThemeId accepts every THEMES id and rejects unknown values", () => {
  for (const entry of THEMES) {
    assert.equal(isThemeId(entry.id), true);
  }
  assert.equal(isThemeId("sepia"), false);
  assert.equal(isThemeId(""), false);
});

test("theme persist round-trips and falls back to the default", () => {
  const storage = memoryStorage();
  assert.equal(loadTheme(storage), DEFAULT_THEME);
  saveTheme("bamboo", storage);
  assert.equal(loadTheme(storage), "bamboo");
  saveTheme("cobalt", storage);
  assert.equal(loadTheme(storage), "cobalt");
  storage.setItem("whorlytail.theme", "sepia");
  assert.equal(loadTheme(storage), DEFAULT_THEME);
  assert.equal(loadTheme(null), DEFAULT_THEME);
});
