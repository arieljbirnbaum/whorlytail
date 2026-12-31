import { applyBacklogCommand } from "../domain/applyBacklogCommand.ts";
import {
  applyPlanCommand,
  listedContents,
} from "../domain/applyPlanCommand.ts";
import { EMPTY_PLAN_TABLES, type PlanTables } from "../domain/planTables.ts";
import type { Rows } from "../domain/rows.ts";
import type { PlanListing } from "../domain/types.ts";
import type { Rejection } from "../protocol/client.ts";
import type { OutboxEntry, Replica, WorkspaceChange } from "./replica.ts";

/** The plan list and every plan's contents, as one value to apply changes to. */
export type Contents = {
  readonly accountTimeZone: string;
  readonly plans: Rows<PlanListing>;
  readonly tables: Rows<PlanTables>;
};

export type ContentsApplied =
  | { readonly kind: "applied"; readonly contents: Contents }
  | { readonly kind: "rejected"; readonly rejection: Rejection };

export function tablesOf(contents: Contents, plan: string): PlanTables {
  return contents.tables[plan] ?? EMPTY_PLAN_TABLES;
}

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
            tables: listedContents(result.plans, contents.tables),
          },
        };
  }
  if (contents.plans[change.plan] === undefined) {
    return { kind: "rejected", rejection: "unknownPlan" };
  }
  const result = applyBacklogCommand(
    tablesOf(contents, change.plan),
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
export function withPendingEdits(
  contents: Contents,
  edits: readonly OutboxEntry[],
): Contents {
  return edits.reduce((current, { change, enqueuedAtMs }) => {
    const result = applyChange(current, change, enqueuedAtMs);
    return result.kind === "applied" ? result.contents : current;
  }, contents);
}

export function optimisticContents(replica: Replica): Contents {
  return withPendingEdits(confirmedContents(replica), replica.outbox);
}
