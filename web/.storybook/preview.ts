import type { Preview } from "@storybook/vue3-vite";
import iconsSprite from "../src/design/icons.svg?raw";
import { applyTheme, DEFAULT_THEME, type ThemeId } from "../src/design/tokens";
import "../src/design/ui/primitives.css";
import "./preview.css";

function mountIconSprite(): void {
  if (document.getElementById("wt-icon-sprite") !== null) {
    return;
  }
  const host = document.createElement("div");
  host.id = "wt-icon-sprite";
  host.hidden = true;
  host.innerHTML = iconsSprite;
  document.body.append(host);
}

function readTheme(value: unknown): ThemeId {
  if (value === "bamboo" || value === "cobalt" || value === "peacock") {
    return value;
  }
  return DEFAULT_THEME;
}

function readReducedMotion(value: unknown): "reduce" | "no-preference" {
  if (value === "reduce") {
    return "reduce";
  }
  return "no-preference";
}

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        desktop: {
          name: "Desktop 1440×900",
          styles: { width: "1440px", height: "900px" },
          type: "desktop",
        },
        tablet: {
          name: "Tablet 1024×768",
          styles: { width: "1024px", height: "768px" },
          type: "tablet",
        },
        mobile: {
          name: "Mobile 375×812",
          styles: { width: "375px", height: "812px" },
          type: "mobile",
        },
      },
    },
  },
  globalTypes: {
    theme: {
      description: "Semantic theme",
      toolbar: {
        title: "Theme",
        icon: "paintbrush",
        items: [
          { value: "peacock", title: "Peacock Teal Studio" },
          { value: "bamboo", title: "Bamboo Canopy" },
          { value: "cobalt", title: "Cobalt & Sunburst" },
        ],
        dynamicTitle: true,
      },
    },
    reducedMotion: {
      description: "prefers-reduced-motion",
      toolbar: {
        title: "Motion",
        icon: "timer",
        items: [
          { value: "no-preference", title: "Motion" },
          { value: "reduce", title: "Reduced motion" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: DEFAULT_THEME,
    reducedMotion: "no-preference",
    viewport: { value: "desktop", isRotated: false },
  },
  decorators: [
    (Story, context) => {
      const theme = readTheme(context.globals.theme);
      const reducedMotion = readReducedMotion(context.globals.reducedMotion);
      const root = document.documentElement;
      applyTheme(root, theme);
      root.setAttribute("data-reduced-motion", reducedMotion);
      mountIconSprite();
      return Story();
    },
  ],
};

export default preview;
