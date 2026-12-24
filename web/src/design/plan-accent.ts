import { PLAN_ACCENTS, type PlanAccentId } from "./tokens.ts";

const ACCENT_IDS: readonly PlanAccentId[] = [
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
  let hash = 2166136261;
  for (let index = 0; index < planId.length; index += 1) {
    hash ^= planId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const slot = (hash >>> 0) % ACCENT_IDS.length;
  const accent = ACCENT_IDS[slot];
  if (accent === undefined) return "teal";
  return accent;
}

export function planAccentSolidVar(planId: string): string {
  return `var(--wt-plan-${planAccentId(planId)}-solid)`;
}

export function planAccentLabel(planId: string): string {
  return PLAN_ACCENTS[planAccentId(planId)].label;
}
