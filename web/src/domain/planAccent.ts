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
