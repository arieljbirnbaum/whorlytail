import { useSyncExternalStore } from "react";
import { z } from "zod";
import {
  createPreferenceStore,
  type PreferenceStore,
} from "./preferenceStore.ts";

export const THEME_KEY = "whorlytail:theme";
const DEFAULT_THEME = "peacock";

const themeSchema = z.enum(["peacock", "bamboo", "cobalt"]);
export type Theme = z.infer<typeof themeSchema>;

export const THEMES: readonly {
  readonly id: Theme;
  readonly label: string;
}[] = [
  { id: "peacock", label: "Peacock" },
  { id: "bamboo", label: "Bamboo" },
  { id: "cobalt", label: "Cobalt" },
];

let themeStore: PreferenceStore<Theme> | null = null;

function requireThemeStore(): PreferenceStore<Theme> {
  if (themeStore === null) {
    throw new Error("Theme is not initialized");
  }
  return themeStore;
}

export function initializeTheme(): void {
  if (themeStore !== null) {
    return;
  }
  const store = createPreferenceStore(THEME_KEY, themeSchema, DEFAULT_THEME);
  const apply = () => {
    document.documentElement.dataset.theme = store.get();
  };
  apply();
  store.subscribe(apply);
  themeStore = store;
}

export function setTheme(theme: Theme): void {
  requireThemeStore().set(() => theme);
}

export function subscribeToTheme(listener: () => void): () => void {
  return requireThemeStore().subscribe(listener);
}

function currentTheme(): Theme {
  return requireThemeStore().get();
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeToTheme, currentTheme);
}
