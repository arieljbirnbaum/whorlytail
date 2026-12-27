export type PlanAccentId =
  | "teal"
  | "emerald"
  | "cobalt"
  | "plum"
  | "berry"
  | "amber"
  | "terracotta"
  | "slate";

export function planAccentSolidVar(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-solid)`;
}
