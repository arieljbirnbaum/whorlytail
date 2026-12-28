export type PlanAccentId =
  | "teal"
  | "emerald"
  | "cobalt"
  | "plum"
  | "berry"
  | "amber"
  | "terracotta"
  | "slate";

/** Assigned in this order as plans are created. */
export const PLAN_ACCENTS: readonly PlanAccentId[] = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

export function planAccentSolidVar(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-solid)`;
}

export function planAccentInkVar(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-fg)`;
}

export function planAccentOnFillVar(id: PlanAccentId): string {
  return id === "amber"
    ? "var(--wt-spark-on-fill)"
    : "var(--wt-primary-on-fill)";
}

export function planAccentWash(id: PlanAccentId): string {
  return `color-mix(in srgb, ${planAccentSolidVar(id)} 15%, transparent)`;
}
