export type PlanVisibility = "show" | "dim" | "hide";

const prefix = "whorlytail.planVisibility.";

export type PlanVisibilityStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function browserPlanVisibilityStorage(): PlanVisibilityStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function isPlanVisibility(value: string): value is PlanVisibility {
  return value === "show" || value === "dim" || value === "hide";
}

export function loadPlanVisibility(
  plan: string,
  storage: PlanVisibilityStorage | null,
): PlanVisibility {
  if (storage === null) return "show";
  try {
    const raw = storage.getItem(prefix + plan);
    if (raw !== null && isPlanVisibility(raw)) return raw;
  } catch {
    return "show";
  }
  return "show";
}

export function savePlanVisibility(
  plan: string,
  visibility: PlanVisibility,
  storage: PlanVisibilityStorage | null,
): void {
  if (storage === null) return;
  try {
    storage.setItem(prefix + plan, visibility);
  } catch {
    return;
  }
}
