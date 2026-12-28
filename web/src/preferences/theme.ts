import { useSyncExternalStore } from "react";
import { z } from "zod";
import { readStored, writeStored } from "./storage.ts";

export const THEME_KEY = "whorlytail:theme";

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

const listeners = new Set<() => void>();

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  for (const listener of listeners) {
    listener();
  }
}

export function initializeTheme(): void {
  applyTheme(readStored(THEME_KEY, themeSchema, "peacock"));
  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY || event.key === null) {
      applyTheme(readStored(THEME_KEY, themeSchema, "peacock"));
    }
  });
}

export function setTheme(theme: Theme): void {
  writeStored(THEME_KEY, theme);
  applyTheme(theme);
}

export function subscribeToTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function currentTheme(): Theme {
  const parsed = themeSchema.safeParse(document.documentElement.dataset.theme);
  return parsed.success ? parsed.data : "peacock";
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeToTheme, currentTheme);
}
