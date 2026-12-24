import { browserThemeStorage, loadTheme, saveTheme } from "../persist/theme.ts";
import iconsSprite from "./icons.svg?raw";
import { applyTheme, type ThemeId } from "./tokens.ts";

export function mountIconSprite(document: Document): void {
  if (document.getElementById("wt-icon-sprite") !== null) return;
  const host = document.createElement("div");
  host.id = "wt-icon-sprite";
  host.hidden = true;
  host.innerHTML = iconsSprite;
  document.body.append(host);
}

export function bootTheme(document: Document): ThemeId {
  const theme = loadTheme(browserThemeStorage());
  applyTheme(document.documentElement, theme);
  return theme;
}

export function persistAndApplyTheme(document: Document, theme: ThemeId): void {
  applyTheme(document.documentElement, theme);
  saveTheme(theme, browserThemeStorage());
}
