import type {
  AccountCommand,
  BacklogCommand,
  BacklogQueryEnvelope,
  PlanCommand,
  PlanQueryEnvelope,
  PlanRouting,
  ProfileCommand,
  ProfileQueryEnvelope,
  WorkingData,
} from "./schema.generated.ts";

/** Every request body is an object with exactly one kind key. */
export type QueryRequest =
  | { readonly profile: ProfileQueryEnvelope }
  | { readonly plans: PlanQueryEnvelope }
  | { readonly plan: BacklogQueryEnvelope };

export type CommandRequest =
  | { readonly account: AccountCommand }
  | { readonly profile: ProfileCommand }
  | { readonly plans: PlanCommand & WorkingData }
  | { readonly plan: BacklogCommand & PlanRouting & WorkingData }
  | { readonly logOut: Record<string, never> };

export type WireRequest = QueryRequest | CommandRequest;

/** A null version asks for the full result, never for `unmodified`. */
export function profileQueryRequest(version: number | null): QueryRequest {
  return {
    profile:
      version === null ? { query: "account" } : { query: "account", version },
  };
}

export function planListQueryRequest(version: number | null): QueryRequest {
  return {
    plans:
      version === null
        ? { query: "listPlans" }
        : { query: "listPlans", version },
  };
}

export function snapshotQueryRequest(
  plan: string,
  version: number | null,
): QueryRequest {
  return {
    plan:
      version === null
        ? { plan, query: "snapshot" }
        : { plan, query: "snapshot", version },
  };
}

export function accountCommandRequest(command: AccountCommand): CommandRequest {
  return { account: command };
}

export function profileCommandRequest(command: ProfileCommand): CommandRequest {
  return { profile: command };
}

export function logOutRequest(): CommandRequest {
  return { logOut: {} };
}

export function planCommandRequest(
  command: PlanCommand,
  workingData: WorkingData,
): CommandRequest {
  return { plans: { ...command, ...workingData } };
}

export function backlogCommandRequest(
  plan: string,
  command: BacklogCommand,
  workingData: WorkingData,
): CommandRequest {
  return { plan: { ...command, plan, ...workingData } };
}
