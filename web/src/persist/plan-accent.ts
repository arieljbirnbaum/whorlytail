import { PLAN_ACCENTS, type PlanAccentId } from "../design/tokens.ts";
import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

export type PlanAccentStorage = KeyValueStorage;

const prefix = "whorlytail.planAccent.";

export function browserPlanAccentStorage(): PlanAccentStorage | null {
  return browserKeyValueStorage();
}

export function isPlanAccentId(value: string): value is PlanAccentId {
  return Object.hasOwn(PLAN_ACCENTS, value);
}

export function loadPlanAccent(
  plan: string,
  storage: PlanAccentStorage | null,
): PlanAccentId | null {
  const raw = readStoredValue(storage, prefix + plan);
  if (raw !== null && isPlanAccentId(raw)) return raw;
  return null;
}

export function savePlanAccent(
  plan: string,
  accent: PlanAccentId,
  storage: PlanAccentStorage | null,
): void {
  writeStoredValue(storage, prefix + plan, accent);
}
