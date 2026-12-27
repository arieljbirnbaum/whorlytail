import { z } from "zod";
import { applyBacklogCommand } from "../domain/applyBacklogCommand.ts";
import { applyPlanCommand } from "../domain/applyPlanCommand.ts";
import { EMPTY_PLAN_TABLES, snapshotFromTables } from "../domain/planTables.ts";
import { rowsBy } from "../domain/rows.ts";
import type { BacklogCommand } from "../domain/types.ts";
import type { Rejection } from "../protocol/client.ts";
import type { WireRequest } from "../protocol/requests.ts";
import {
  PlanListing,
  type PlanRouting,
  Profile,
  type WorkingData,
} from "../protocol/schema.generated.ts";
import type { WireReply } from "../protocol/transport.ts";
import { planRecordSchema } from "../replica/replica.ts";
import type { SeededPlan } from "./seed.ts";

export const serverStateSchema = z.strictObject({
  seededAtMs: z.number(),
  profile: Profile,
  /** The plan list and the profile share this version, as on the server. */
  accountVersion: z.int(),
  listings: z.record(z.string(), PlanListing),
  plans: z.record(z.string(), planRecordSchema),
  acceptedVersions: z.record(z.string(), z.int()),
});

export type ServerState = Readonly<z.infer<typeof serverStateSchema>>;

export type SimulatedServer = {
  readonly answer: (request: WireRequest) => WireReply;
  readonly state: () => ServerState;
  /** An edit that another client of the same account sends. */
  readonly editElsewhere: (plan: string, command: BacklogCommand) => void;
};

export function seededServerState(
  nowMs: number,
  profile: Profile,
  plans: readonly SeededPlan[],
): ServerState {
  // Later seeds must not reuse a version that a client may have stored.
  const version = Math.floor(nowMs / 1_000);
  return {
    seededAtMs: nowMs,
    profile,
    accountVersion: version,
    listings: rowsBy(
      plans.map(({ listing }) => listing),
      ({ plan }) => plan,
    ),
    plans: rowsBy(
      plans.map(({ listing, tables }) => ({
        plan: listing.plan,
        version,
        tables,
      })),
      ({ plan }) => plan,
    ),
    acceptedVersions: {},
  };
}

function reply(status: number, body: unknown): WireReply {
  return { kind: "reply", status, body, retryAfterSeconds: null };
}

function versionedRead(
  known: number | undefined,
  version: number,
  result: unknown,
): WireReply {
  return known === version
    ? reply(200, { unmodified: null, version })
    : reply(200, { result, version });
}

function rejected(rejection: Rejection, version: number): WireReply {
  return reply(422, { rejected: rejection, version });
}

function planNotFound(plan: string): WireReply {
  return reply(404, { error: { planNotFound: plan } });
}

/** Holds one account and answers it in the wire types of the real server. */
export function createSimulatedServer(
  initial: ServerState,
  now: () => number,
  persist: (state: ServerState) => void,
): SimulatedServer {
  let state = initial;

  const update = (next: ServerState): void => {
    state = next;
    persist(next);
  };

  /** A repeated key gets its first answer again, before any version check. */
  const once = (
    { idempotencyKey, version }: WorkingData,
    current: number,
    accept: () => WireReply,
  ): WireReply => {
    const accepted = state.acceptedVersions[idempotencyKey];
    if (accepted !== undefined) {
      return reply(200, { accepted: null, version: accepted });
    }
    if (version !== current) {
      return reply(412, { error: { versionMismatch: { version: current } } });
    }
    const answer = accept();
    if (answer.kind === "reply" && answer.status === 200) {
      update({
        ...state,
        acceptedVersions: {
          ...state.acceptedVersions,
          [idempotencyKey]: current + 1,
        },
      });
    }
    return answer;
  };

  const applyToPlan = (plan: string, command: BacklogCommand): WireReply => {
    const record = state.plans[plan];
    if (record === undefined) {
      return planNotFound(plan);
    }
    const result = applyBacklogCommand(record.tables, command);
    if (result.kind === "rejected") {
      return rejected(result.rejection, record.version);
    }
    const version = record.version + 1;
    update({
      ...state,
      plans: {
        ...state.plans,
        [plan]: { plan, version, tables: result.tables },
      },
    });
    return reply(200, { accepted: null, version });
  };

  const answerPlan = (
    message: BacklogCommand & PlanRouting & WorkingData,
  ): WireReply => {
    const { plan, idempotencyKey, version, ...command } = message;
    const record = state.plans[plan];
    return record === undefined
      ? planNotFound(plan)
      : once({ idempotencyKey, version }, record.version, () =>
          applyToPlan(plan, command),
        );
  };

  const answer = (request: WireRequest): WireReply => {
    if ("logOut" in request || "account" in request) {
      return reply(200, { accepted: null });
    }
    if ("profile" in request) {
      return "query" in request.profile
        ? versionedRead(
            request.profile.version,
            state.accountVersion,
            state.profile,
          )
        : reply(200, { accepted: null });
    }
    if ("plans" in request) {
      const message = request.plans;
      if ("query" in message) {
        return versionedRead(
          message.version,
          state.accountVersion,
          Object.values(state.listings),
        );
      }
      const { idempotencyKey, version, ...command } = message;
      return once({ idempotencyKey, version }, state.accountVersion, () => {
        const result = applyPlanCommand(state.listings, command, {
          nowMs: now(),
          accountTimeZone: state.profile.timeZone,
        });
        if (result.kind === "rejected") {
          return rejected(result.rejection, state.accountVersion);
        }
        const accountVersion = state.accountVersion + 1;
        const { plan } = command;
        update({
          ...state,
          accountVersion,
          listings: result.plans,
          plans: {
            ...state.plans,
            [plan]: state.plans[plan] ?? {
              plan,
              version: 0,
              tables: EMPTY_PLAN_TABLES,
            },
          },
        });
        return reply(200, { accepted: null, version: accountVersion });
      });
    }
    if ("query" in request.plan) {
      const { plan, version } = request.plan;
      const record = state.plans[plan];
      return record === undefined
        ? planNotFound(plan)
        : versionedRead(
            version,
            record.version,
            snapshotFromTables(record.tables),
          );
    }
    return answerPlan(request.plan);
  };

  return {
    answer,
    state: () => state,
    editElsewhere: (plan, command) => {
      applyToPlan(plan, command);
    },
  };
}
