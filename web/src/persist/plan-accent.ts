import { PLAN_ACCENTS, type PlanAccentId } from "../design/tokens.ts";
import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

export type PlanAccentStorage = KeyValueStorage;

const prefix = "whorlytail.planAccent.";
const overrides = new Map<string, PlanAccentId>();

export function browserPlanAccentStorage(): PlanAccentStorage | null {
  return browserKeyValueStorage();
}

export function isPlanAccentId(value: string): value is PlanAccentId {
  return value in PLAN_ACCENTS;
}

export function hydratePlanAccent(
  plan: string,
  storage: PlanAccentStorage | null,
): void {
  const raw = readStoredValue(storage, prefix + plan);
  if (raw !== null && isPlanAccentId(raw)) {
    overrides.set(plan, raw);
    return;
  }
  overrides.delete(plan);
}

export function savePlanAccent(
  plan: string,
  accent: PlanAccentId,
  storage: PlanAccentStorage | null,
): void {
  overrides.set(plan, accent);
  writeStoredValue(storage, prefix + plan, accent);
}

export function storedPlanAccent(plan: string): PlanAccentId | null {
  const found = overrides.get(plan);
  return found === undefined ? null : found;
}
