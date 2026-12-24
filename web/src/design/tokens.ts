// Generated from tokens.json — do not hand-edit.
// Whorlytail Design System Tokens (Ailurid Group)

export type ThemeId = "peacock" | "bamboo" | "cobalt";

export const DEFAULT_THEME: ThemeId = "peacock";

export const THEMES: ReadonlyArray<{
  readonly id: ThemeId;
  readonly label: string;
  readonly swatch: string;
}> = [
  { id: "peacock", label: "Peacock Teal Studio", swatch: "#0F8E91" },
  { id: "bamboo", label: "Bamboo Canopy", swatch: "#1E9E6A" },
  { id: "cobalt", label: "Cobalt & Sunburst", swatch: "#2D6FF0" },
];

export type PlanAccentId =
  | "teal"
  | "emerald"
  | "cobalt"
  | "plum"
  | "berry"
  | "amber"
  | "terracotta"
  | "slate";

export const PLAN_ACCENTS: Readonly<
  Record<
    PlanAccentId,
    {
      readonly label: string;
      readonly solid: string;
      readonly bg: string;
      readonly fg: string;
      readonly vapor: string;
    }
  >
> = {
  teal: {
    label: "Peacock Teal",
    solid: "#0F8E91",
    bg: "#DDF3F3",
    fg: "#0A6466",
    vapor: "rgba(15, 142, 145, 0.12)",
  },
  emerald: {
    label: "Bamboo Green",
    solid: "#1E9E6A",
    bg: "#E1F5EC",
    fg: "#13754D",
    vapor: "rgba(30, 158, 106, 0.12)",
  },
  cobalt: {
    label: "Cobalt Blue",
    solid: "#2D6FF0",
    bg: "#E3EDFF",
    fg: "#1C4DB5",
    vapor: "rgba(45, 111, 240, 0.12)",
  },
  plum: {
    label: "Studio Plum",
    solid: "#7C3AED",
    bg: "#F3E8FF",
    fg: "#5B21B6",
    vapor: "rgba(124, 58, 237, 0.12)",
  },
  berry: {
    label: "Mulberry",
    solid: "#C0267D",
    bg: "#FCE8F3",
    fg: "#8E1A5C",
    vapor: "rgba(192, 38, 125, 0.12)",
  },
  amber: {
    label: "Marigold",
    solid: "#D98A16",
    bg: "#FEF3D9",
    fg: "#8A5200",
    vapor: "rgba(217, 138, 22, 0.13)",
  },
  terracotta: {
    label: "Terracotta",
    solid: "#D45D3A",
    bg: "#FDECE6",
    fg: "#9A3B20",
    vapor: "rgba(212, 93, 58, 0.12)",
  },
  slate: {
    label: "Warm Slate",
    solid: "#5A6B73",
    bg: "#EAEFF1",
    fg: "#3A484F",
    vapor: "rgba(90, 107, 115, 0.12)",
  },
};

export const BREAKPOINTS: {
  readonly mobileMax: 767;
  readonly tabletMin: 768;
  readonly tabletMax: 1199;
  readonly desktopMin: 1200;
} = {
  mobileMax: 767,
  tabletMin: 768,
  tabletMax: 1199,
  desktopMin: 1200,
};

export const Z_INDEX: {
  readonly canvas: 10;
  readonly hud: 20;
  readonly drawer: 30;
  readonly modalScrim: 40;
  readonly modal: 50;
  readonly topbar: 60;
  readonly popover: 70;
  readonly toast: 80;
} = {
  canvas: 10,
  hud: 20,
  drawer: 30,
  modalScrim: 40,
  modal: 50,
  topbar: 60,
  popover: 70,
  toast: 80,
};

export const MOTION: {
  readonly durFast: "120ms";
  readonly durBase: "150ms";
  readonly durModal: "200ms";
  readonly durMorph: "280ms";
  readonly durBeacon: "2200ms";
  readonly easeOut: "cubic-bezier(0.22, 1, 0.36, 1)";
  readonly easeSpring: "cubic-bezier(0.34, 1.4, 0.64, 1)";
} = {
  durFast: "120ms",
  durBase: "150ms",
  durModal: "200ms",
  durMorph: "280ms",
  durBeacon: "2200ms",
  easeOut: "cubic-bezier(0.22, 1, 0.36, 1)",
  easeSpring: "cubic-bezier(0.34, 1.4, 0.64, 1)",
};

export function applyTheme(root: HTMLElement, theme: ThemeId): void {
  root.setAttribute("data-theme", theme);
}
