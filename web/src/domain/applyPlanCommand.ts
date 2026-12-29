import { match } from "ts-pattern";
import type { Rejection } from "../protocol/client.ts";
import { type Rows, withoutRow, withRow } from "./rows.ts";
import { isKnownTimeZone } from "./time.ts";
import type { PlanCommand, PlanListing } from "./types.ts";

export type PlanListApplied =
  | { readonly kind: "applied"; readonly plans: Rows<PlanListing> }
  | { readonly kind: "rejected"; readonly rejection: Rejection };

export type PlanListContext = {
  readonly nowMs: number;
  readonly accountTimeZone: string;
};

function updateListing(
  plans: Rows<PlanListing>,
  plan: string,
  update: (listing: PlanListing) => PlanListing,
): PlanListApplied {
  const listing = plans[plan];
  return listing === undefined
    ? { kind: "rejected", rejection: "unknownPlan" }
    : { kind: "applied", plans: withRow(plans, plan, update(listing)) };
}

/** Mirrors the server's plan commands, which act on the account's plan list. */
export function applyPlanCommand(
  plans: Rows<PlanListing>,
  command: PlanCommand,
  context: PlanListContext,
): PlanListApplied {
  return match(command)
    .returnType<PlanListApplied>()
    .with({ command: "createPlan" }, ({ plan, name }) => {
      const existing = plans[plan];
      if (existing !== undefined) {
        // A creation whose reply was lost comes back in the next plan list.
        return existing.name === name
          ? { kind: "applied", plans }
          : { kind: "rejected", rejection: "planIdTaken" };
      }
      return {
        kind: "applied",
        plans: withRow(plans, plan, {
          plan,
          name,
          createdAt: new Date(context.nowMs).toISOString(),
          timeZone: null,
          effectiveTimeZone: context.accountTimeZone,
          accent: null,
        }),
      };
    })
    .with({ command: "renamePlan" }, ({ plan, name }) =>
      updateListing(plans, plan, (listing) => ({ ...listing, name })),
    )
    .with({ command: "setPlanTimeZone" }, ({ plan, timeZone }) =>
      isKnownTimeZone(timeZone)
        ? updateListing(plans, plan, (listing) => ({
            ...listing,
            timeZone,
            effectiveTimeZone: timeZone,
          }))
        : { kind: "rejected", rejection: "timeZoneInvalid" },
    )
    .with({ command: "clearPlanTimeZone" }, ({ plan }) =>
      updateListing(plans, plan, (listing) => ({
        ...listing,
        timeZone: null,
        effectiveTimeZone: context.accountTimeZone,
      })),
    )
    .with({ command: "setPlanAccent" }, ({ plan, accent }) =>
      updateListing(plans, plan, (listing) => ({ ...listing, accent })),
    )
    .with({ command: "clearPlanAccent" }, ({ plan }) =>
      updateListing(plans, plan, (listing) => ({ ...listing, accent: null })),
    )
    .with({ command: "deletePlan" }, ({ plan }) =>
      plans[plan] === undefined
        ? { kind: "rejected", rejection: "unknownPlan" }
        : { kind: "applied", plans: withoutRow(plans, plan) },
    )
    .exhaustive();
}

/** A plan's contents go with its listing. */
export function listedContents<T>(
  plans: Rows<PlanListing>,
  contents: Rows<T>,
): Rows<T> {
  return Object.keys(contents)
    .filter((plan) => plans[plan] === undefined)
    .reduce((kept, plan) => withoutRow(kept, plan), contents);
}
