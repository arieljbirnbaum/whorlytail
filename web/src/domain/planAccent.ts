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

export function planAccentBgVar(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-bg)`;
}

export function planAccentFgVar(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-fg)`;
}

export function planAccentVaporVar(id: PlanAccentId): string {
  return `--wt-plan-${id}-vapor`;
}
