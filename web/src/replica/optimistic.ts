import { applyBacklogCommand } from "../domain/applyBacklogCommand.ts";
import { applyPlanCommand } from "../domain/applyPlanCommand.ts";
import { EMPTY_PLAN_TABLES, type PlanTables } from "../domain/planTables.ts";
import { type Rows, withoutRow } from "../domain/rows.ts";
import type { PlanListing } from "../domain/types.ts";
import type { Rejection } from "../protocol/client.ts";
import type { Replica, WorkspaceChange } from "./replica.ts";

/** The plan list and every plan's contents, as one value to apply changes to. */
export type Contents = {
  readonly accountTimeZone: string;
  readonly plans: Rows<PlanListing>;
  readonly tables: Rows<PlanTables>;
};

export type ContentsApplied =
  | { readonly kind: "applied"; readonly contents: Contents }
  | { readonly kind: "rejected"; readonly rejection: Rejection };

const UNKNOWN_ACCOUNT_ZONE = "UTC";

export function confirmedContents(replica: Replica): Contents {
  return {
    accountTimeZone: replica.account?.timeZone ?? UNKNOWN_ACCOUNT_ZONE,
    plans: replica.account?.planList?.plans ?? {},
    tables: Object.fromEntries(
      Object.values(replica.plans).map(({ plan, tables }) => [plan, tables]),
    ),
  };
}

export function applyChange(
  contents: Contents,
  change: WorkspaceChange,
  nowMs: number,
): ContentsApplied {
  if (change.scope === "plans") {
    const result = applyPlanCommand(contents.plans, change.command, {
      nowMs,
      accountTimeZone: contents.accountTimeZone,
    });
    return result.kind === "rejected"
      ? result
      : {
          kind: "applied",
          contents: {
            ...contents,
            plans: result.plans,
            tables:
              change.command.command === "deletePlan"
                ? withoutRow(contents.tables, change.command.plan)
                : contents.tables,
          },
        };
  }
  if (contents.plans[change.plan] === undefined) {
    return { kind: "rejected", rejection: "unknownPlan" };
  }
  const result = applyBacklogCommand(
    contents.tables[change.plan] ?? EMPTY_PLAN_TABLES,
    change.command,
  );
  return result.kind === "rejected"
    ? result
    : {
        kind: "applied",
        contents: {
          ...contents,
          tables: { ...contents.tables, [change.plan]: result.tables },
        },
      };
}

/** A pending edit that no longer applies is skipped; the server decides on it. */
export function optimisticContents(replica: Replica): Contents {
  return replica.outbox.reduce((contents, { change, enqueuedAtMs }) => {
    const result = applyChange(contents, change, enqueuedAtMs);
    return result.kind === "applied" ? result.contents : contents;
  }, confirmedContents(replica));
}
