export type PlanAccentId =
  | "teal"
  | "emerald"
  | "cobalt"
  | "plum"
  | "berry"
  | "amber"
  | "terracotta"
  | "slate";

export type PlanAccent = {
  readonly id: PlanAccentId;
  readonly solid: string;
  readonly bg: string;
  readonly fg: string;
};

export const PLAN_ACCENTS: Readonly<Record<PlanAccentId, PlanAccent>> = {
  teal: { id: "teal", solid: "#0F8E91", bg: "#DDF3F3", fg: "#0A6466" },
  emerald: { id: "emerald", solid: "#1E9E6A", bg: "#E1F5EC", fg: "#13754D" },
  cobalt: { id: "cobalt", solid: "#2D6FF0", bg: "#E3EDFF", fg: "#1C4DB5" },
  plum: { id: "plum", solid: "#7C3AED", bg: "#F3E8FF", fg: "#5B21B6" },
  berry: { id: "berry", solid: "#C0267D", bg: "#FCE8F3", fg: "#8E1A5C" },
  amber: { id: "amber", solid: "#D98A16", bg: "#FEF3D9", fg: "#8A5200" },
  terracotta: {
    id: "terracotta",
    solid: "#D45D3A",
    bg: "#FDECE6",
    fg: "#9A3B20",
  },
  slate: { id: "slate", solid: "#5A6B73", bg: "#EAEFF1", fg: "#3A484F" },
};

export function planAccent(id: PlanAccentId): PlanAccent {
  return PLAN_ACCENTS[id];
}
