import { z } from "zod";
import {
  type DependencyEdge,
  dependencyEdgeSchema,
} from "./dependencies.ts";
import { type GoalRecord, type GoalState, goalStateSchema } from "./goals.ts";
import { uniqueOn, versionSchema } from "./json.ts";
import { type PlanRecord, planListSchema } from "./plans.ts";

export const clientConfigSchema = z.strictObject({
  apiOrigin: z.string(),
  serverName: z.string().min(1),
});

export type ClientConfig = z.infer<typeof clientConfigSchema>;

export function endpoint(apiOrigin: string, path: "/rpc" | "/query"): string {
  if (apiOrigin.length === 0) return path;
  const base = apiOrigin.endsWith("/") ? apiOrigin.slice(0, -1) : apiOrigin;
  return base + path;
}

export const wireGoalSchema = z.strictObject({
  goal: z.string(),
  state: goalStateSchema,
  title: z.string(),
  description: z.string(),
});

export type WireGoal = z.infer<typeof wireGoalSchema>;

export const wireGoalListSchema = z
  .array(wireGoalSchema)
  .refine(uniqueOn<WireGoal, "goal">("goal"));

export const profileSchema = z.strictObject({
  username: z.string(),
  timeZone: z.string(),
});

export type Profile = z.infer<typeof profileSchema>;

const versionedReadSchema = z.union([
  z.strictObject({ version: versionSchema }),
  z.strictObject({ version: versionSchema, result: z.unknown() }),
]);

const acceptedSchema = z.union([
  z.strictObject({ accepted: z.null() }),
  z.strictObject({ accepted: z.null(), version: versionSchema }),
]);

const emptyErrorSchema = z.strictObject({});
const retryAfterSchema = z.strictObject({ retryAfterSeconds: versionSchema });
const versionMismatchSchema = z.strictObject({ version: versionSchema });

const errorBodySchema = z.strictObject({
  error: z.union([
    z.strictObject({ sessionExpired: emptyErrorSchema }),
    z.strictObject({ unauthorized: emptyErrorSchema }),
    z.strictObject({ originNotAllowed: emptyErrorSchema }),
    z.strictObject({ planNotFound: z.string() }),
    z.strictObject({ versionMismatch: versionMismatchSchema }),
    z.strictObject({ rateLimited: retryAfterSchema }),
    z.strictObject({ serverBusy: retryAfterSchema }),
  ]),
});

const rejectionSchema = z.union([
  z.string().min(1),
  z.strictObject({ goalNotFound: z.string() }),
]);

const refusedBodySchema = z.union([
  z.strictObject({ rejected: rejectionSchema }),
  z.strictObject({ rejected: rejectionSchema, version: versionSchema }),
]);

export function parseGoalList(value: unknown): readonly WireGoal[] {
  return wireGoalListSchema.parse(value);
}

export function recordsFromWire(
  goals: readonly WireGoal[],
): Map<string, GoalRecord> {
  const records = new Map<string, GoalRecord>();
  for (const goal of goals) {
    records.set(goal.goal, {
      id: goal.goal,
      state: goal.state,
      title: goal.title,
      description: goal.description,
    });
  }
  return records;
}

export function parsePlanList(value: unknown): readonly PlanRecord[] {
  return planListSchema.parse(value);
}

export function parseProfile(value: unknown): Profile {
  return profileSchema.parse(value);
}

export function parseGoalsRead(body: unknown): {
  readonly version: number;
  readonly goals: readonly WireGoal[] | null;
} {
  const read = parseVersioned(body);
  if (read.result === undefined) return { version: read.version, goals: null };
  return { version: read.version, goals: parseGoalList(read.result) };
}

export function parsePlansRead(body: unknown): {
  readonly version: number;
  readonly plans: readonly PlanRecord[] | null;
} {
  const read = parseVersioned(body);
  if (read.result === undefined) return { version: read.version, plans: null };
  return { version: read.version, plans: parsePlanList(read.result) };
}

export function parseProfileRead(body: unknown): {
  readonly version: number;
  readonly profile: Profile | null;
} {
  const read = parseVersioned(body);
  if (read.result === undefined)
    return { version: read.version, profile: null };
  return { version: read.version, profile: parseProfile(read.result) };
}

export function parseAccepted(body: unknown): {
  readonly version: number | null;
} {
  const accepted = acceptedSchema.parse(body);
  return { version: "version" in accepted ? accepted.version : null };
}

export type Failure =
  | { readonly kind: "network" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "sessionExpired" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "originNotAllowed" }
  | { readonly kind: "rateLimited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "serverBusy"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "versionMismatch"; readonly version: number }
  | { readonly kind: "planNotFound" }
  | {
      readonly kind: "refused";
      readonly rejection: Rejection;
      readonly version: number | null;
    }
  | { readonly kind: "http"; readonly status: number };

export type Rejection =
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "goalNotFound"; readonly goal: string };

export function classifyFailure(
  status: number,
  body: unknown,
  retryAfter: number | null,
): Failure {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("failure body is not an object");
  }
  const record = body as Record<string, unknown>;
  if (Object.hasOwn(record, "error"))
    return classifyErrorBody(record, retryAfter);
  if (Object.hasOwn(record, "rejected")) return classifyRefusal(record);
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "originNotAllowed" };
  if (status === 429)
    return { kind: "rateLimited", retryAfterSeconds: retryAfter };
  if (status === 503)
    return { kind: "serverBusy", retryAfterSeconds: retryAfter };
  return { kind: "http", status };
}

export function signUpBody(input: {
  readonly invite: string;
  readonly username: string;
  readonly password: string;
  readonly timeZone: string;
}): unknown {
  return {
    account: {
      command: "signUp",
      invite: input.invite,
      username: input.username,
      password: input.password,
      timeZone: input.timeZone,
      deliverSessionAs: "cookie",
    },
  };
}

export function logInBody(username: string, password: string): unknown {
  return {
    account: {
      command: "logIn",
      username,
      password,
      deliverSessionAs: "cookie",
    },
  };
}

export function logOutBody(): unknown {
  return { logOut: {} };
}

export function changePasswordBody(
  currentPassword: string,
  newPassword: string,
): unknown {
  return {
    profile: { command: "changePassword", currentPassword, newPassword },
  };
}

export function profileQuery(): unknown {
  return { profile: { query: "account" } };
}

export function listPlansQuery(version: number | null): unknown {
  const plans: Record<string, unknown> = { query: "listPlans" };
  if (version !== null) plans.version = version;
  return { plans };
}

export function createPlanBody(input: {
  readonly plan: string;
  readonly name: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plans: {
      command: "createPlan",
      plan: input.plan,
      name: input.name,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function goalsQuery(plan: string, version: number | null): unknown {
  const backlog: Record<string, unknown> = { plan, query: "goals" };
  if (version !== null) backlog.version = version;
  return { backlog };
}

export function setGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly title: string;
  readonly description: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    backlog: {
      plan: input.plan,
      command: "setGoal",
      goal: input.goal,
      title: input.title,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setStateBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly state: GoalState;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    backlog: {
      plan: input.plan,
      command: "setState",
      goal: input.goal,
      state: input.state,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    backlog: {
      plan: input.plan,
      command: "removeGoal",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function addDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    backlog: {
      plan: input.plan,
      command: "addDependencyEdge",
      edge: dependencyEdgeSchema.parse(input.edge),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    backlog: {
      plan: input.plan,
      command: "removeDependencyEdge",
      edge: dependencyEdgeSchema.parse(input.edge),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

function parseVersioned(body: unknown): {
  readonly version: number;
  readonly result?: unknown;
} {
  return versionedReadSchema.parse(body);
}

function classifyErrorBody(
  body: Record<string, unknown>,
  retryAfter: number | null,
): Failure {
  const parsed = errorBodySchema.parse(body);
  const error = parsed.error;
  if ("sessionExpired" in error) return { kind: "sessionExpired" };
  if ("unauthorized" in error) return { kind: "unauthorized" };
  if ("originNotAllowed" in error) return { kind: "originNotAllowed" };
  if ("planNotFound" in error) return { kind: "planNotFound" };
  if ("versionMismatch" in error)
    return { kind: "versionMismatch", version: error.versionMismatch.version };
  if ("rateLimited" in error) {
    return {
      kind: "rateLimited",
      retryAfterSeconds: retryAfter ?? error.rateLimited.retryAfterSeconds,
    };
  }
  return {
    kind: "serverBusy",
    retryAfterSeconds: retryAfter ?? error.serverBusy.retryAfterSeconds,
  };
}

function classifyRefusal(body: Record<string, unknown>): Failure {
  const parsed = refusedBodySchema.parse(body);
  return {
    kind: "refused",
    rejection: rejectionFrom(parsed.rejected),
    version: "version" in parsed ? parsed.version : null,
  };
}

function rejectionFrom(value: z.infer<typeof rejectionSchema>): Rejection {
  if (typeof value === "string") return { kind: "code", code: value };
  return { kind: "goalNotFound", goal: value.goalNotFound };
}
