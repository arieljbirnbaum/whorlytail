import {
  browserKeyValueStorage,
  type KeyValueStorage,
  readStoredValue,
  writeStoredValue,
} from "./storage.ts";

export type PlanVisibility = "show" | "dim" | "hide";

const prefix = "whorlytail.planVisibility.";

export type PlanVisibilityStorage = KeyValueStorage;

export function browserPlanVisibilityStorage(): PlanVisibilityStorage | null {
  return browserKeyValueStorage();
}

export function isPlanVisibility(value: string): value is PlanVisibility {
  return value === "show" || value === "dim" || value === "hide";
}

export function loadPlanVisibility(
  plan: string,
  storage: PlanVisibilityStorage | null,
): PlanVisibility {
  const raw = readStoredValue(storage, prefix + plan);
  if (raw !== null && isPlanVisibility(raw)) return raw;
  return "show";
}

export function savePlanVisibility(
  plan: string,
  visibility: PlanVisibility,
  storage: PlanVisibilityStorage | null,
): void {
  writeStoredValue(storage, prefix + plan, visibility);
}
