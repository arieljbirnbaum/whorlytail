import { storedPlanAccent } from "../persist/plan-accent.ts";
import type { PlanAccentId } from "./tokens.ts";

export const PLAN_ACCENT_IDS: readonly PlanAccentId[] = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

export function planAccentId(planId: string): PlanAccentId {
  const stored = storedPlanAccent(planId);
  if (stored !== null) return stored;
  let hash = 2166136261;
  for (let index = 0; index < planId.length; index += 1) {
    hash ^= planId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const slot = (hash >>> 0) % PLAN_ACCENT_IDS.length;
  const accent = PLAN_ACCENT_IDS[slot];
  if (accent === undefined) return "teal";
  return accent;
}

export function planAccentSolidCssVar(planId: string): string {
  return `--wt-plan-${planAccentId(planId)}-solid`;
}

export function planAccentSolidVar(planId: string): string {
  return `var(${planAccentSolidCssVar(planId)})`;
}
