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

export function planAccentId(
  planId: string,
  override: PlanAccentId | null,
): PlanAccentId {
  if (override !== null) return override;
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

export function planAccentOverride(
  planId: string,
  overrides: ReadonlyMap<string, PlanAccentId>,
): PlanAccentId | null {
  const found = overrides.get(planId);
  return found === undefined ? null : found;
}

export function planAccentSolidCssVar(
  planId: string,
  override: PlanAccentId | null,
): string {
  return `--wt-plan-${planAccentId(planId, override)}-solid`;
}

export function planAccentSolidVar(
  planId: string,
  override: PlanAccentId | null,
): string {
  return `var(${planAccentSolidCssVar(planId, override)})`;
}
