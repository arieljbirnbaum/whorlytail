import type {
  AccountCommand,
  BacklogCommand,
  CommandRequest,
  PlanCommand,
  QueryRequest,
  WorkingData,
} from "./schema.generated.ts";

export type WireRequest = QueryRequest | CommandRequest;

export const LOG_OUT_REQUEST: CommandRequest = { logOut: {} };

export function accountCommandRequest(command: AccountCommand): CommandRequest {
  return { account: command };
}

export function emailChangeRequest(email: string): CommandRequest {
  return { profile: { command: "requestEmailChange", email } };
}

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
