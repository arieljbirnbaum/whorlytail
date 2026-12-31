import type { PlanAccent } from "../protocol/schema.generated.ts";

export type { PlanAccent };

/** Assigned in this order as plans are created. */
export const PLAN_ACCENTS: readonly [PlanAccent, ...PlanAccent[]] = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

export function assignedAccent(index: number): PlanAccent {
  return PLAN_ACCENTS[index % PLAN_ACCENTS.length] ?? PLAN_ACCENTS[0];
}

export function planAccentSolidVar(id: PlanAccent): string {
  return `var(--wt-plan-${id}-solid)`;
}

export function planAccentInkVar(id: PlanAccent): string {
  return `var(--wt-plan-${id}-fg)`;
}

export function planAccentOnFillVar(id: PlanAccent): string {
  return id === "amber"
    ? "var(--wt-spark-on-fill)"
    : "var(--wt-primary-on-fill)";
}

export function planAccentWash(id: PlanAccent): string {
  return `color-mix(in srgb, ${planAccentSolidVar(id)} 15%, transparent)`;
}
