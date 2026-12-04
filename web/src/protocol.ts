import { isGoalState, type GoalRecord, type GoalState } from "./goals.ts";
import { isRecord, readString, readVersion } from "./json.ts";
import type { PlanRecord } from "./plans.ts";

export interface ClientConfig {
  readonly apiOrigin: string;
  readonly serverName: string;
}

export function endpoint(apiOrigin: string, path: "/rpc" | "/query"): string {
  if (apiOrigin.length === 0) return path;
  const base = apiOrigin.endsWith("/") ? apiOrigin.slice(0, -1) : apiOrigin;
  return base + path;
}

export function isClientConfig(value: unknown): value is ClientConfig {
  if (!isRecord(value)) return false;
  return typeof value.apiOrigin === "string" && typeof value.serverName === "string" && value.serverName.length > 0;
}

export interface WireGoal {
  readonly goal: string;
  readonly state: GoalState;
  readonly title: string;
  readonly description: string;
}

export function parseGoalList(value: unknown): readonly WireGoal[] | null {
  if (!Array.isArray(value)) return null;
  const goals: WireGoal[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const goal = parseWireGoal(entry);
    if (goal === null) return null;
    if (seen.has(goal.goal)) return null;
    seen.add(goal.goal);
    goals.push(goal);
  }
  return goals;
}

export function recordsFromWire(goals: readonly WireGoal[]): Map<string, GoalRecord> {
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

export function parsePlanList(value: unknown): readonly PlanRecord[] | null {
  if (!Array.isArray(value)) return null;
  const plans: PlanRecord[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const plan = parsePlan(entry);
    if (plan === null) return null;
    if (seen.has(plan.plan)) return null;
    seen.add(plan.plan);
    plans.push(plan);
  }
  return plans;
}

export function parseProfile(value: unknown): { readonly username: string; readonly timeZone: string } | null {
  if (!isRecord(value)) return null;
  const username = readString(value, "username");
  const timeZone = readString(value, "timeZone");
  if (username === null || timeZone === null) return null;
  return { username, timeZone };
}

export interface ReadBody {
  readonly version: number;
  readonly result: unknown | null;
}

export function parseRead(body: unknown): ReadBody | null {
  if (!isRecord(body)) return null;
  const version = readVersion(body.version);
  if (version === null) return null;
  if (!("result" in body)) return { version, result: null };
  return { version, result: body.result };
}

export function parseAccepted(body: unknown): { readonly version: number | null } | null {
  if (!isRecord(body)) return null;
  if (!("accepted" in body) || body.accepted !== null) return null;
  if (!("version" in body)) return { version: null };
  const version = readVersion(body.version);
  if (version === null) return null;
  return { version };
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
  | { readonly kind: "refused"; readonly rejected: unknown; readonly version: number | null }
  | { readonly kind: "http"; readonly status: number };

export function classifyFailure(status: number, body: unknown, retryAfter: number | null): Failure {
  const error = errorTag(body);
  if (error !== null) {
    if (error.tag === "sessionExpired") return { kind: "sessionExpired" };
    if (error.tag === "unauthorized") return { kind: "unauthorized" };
    if (error.tag === "originNotAllowed") return { kind: "originNotAllowed" };
    if (error.tag === "planNotFound") return { kind: "planNotFound" };
    if (error.tag === "versionMismatch") {
      const version = isRecord(error.value) ? readVersion(error.value.version) : null;
      if (version !== null) return { kind: "versionMismatch", version };
    }
    if (error.tag === "rateLimited") {
      return { kind: "rateLimited", retryAfterSeconds: retrySeconds(retryAfter, error.value) };
    }
    if (error.tag === "serverBusy") {
      return { kind: "serverBusy", retryAfterSeconds: retrySeconds(retryAfter, error.value) };
    }
  }
  if (isRecord(body) && "rejected" in body) {
    return { kind: "refused", rejected: body.rejected, version: readVersion(body.version) };
  }
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "originNotAllowed" };
  if (status === 429) return { kind: "rateLimited", retryAfterSeconds: retryAfter };
  if (status === 503) return { kind: "serverBusy", retryAfterSeconds: retryAfter };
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

export function changePasswordBody(currentPassword: string, newPassword: string): unknown {
  return { profile: { command: "changePassword", currentPassword, newPassword } };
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

function parseWireGoal(value: unknown): WireGoal | null {
  if (!isRecord(value)) return null;
  const goal = readString(value, "goal");
  const title = readString(value, "title");
  const description = readString(value, "description");
  if (goal === null || title === null || description === null) return null;
  if (!isGoalState(value.state)) return null;
  return { goal, state: value.state, title, description };
}

function parsePlan(value: unknown): PlanRecord | null {
  if (!isRecord(value)) return null;
  const plan = readString(value, "plan");
  const name = readString(value, "name");
  const createdAt = readString(value, "createdAt");
  const effectiveTimeZone = readString(value, "effectiveTimeZone");
  if (plan === null || name === null || createdAt === null || effectiveTimeZone === null) return null;
  const timeZone = value.timeZone;
  if (timeZone !== null && typeof timeZone !== "string") return null;
  return { plan, name, createdAt, timeZone, effectiveTimeZone };
}

function errorTag(body: unknown): { readonly tag: string; readonly value: unknown } | null {
  if (!isRecord(body)) return null;
  if (!isRecord(body.error)) return null;
  const keys = Object.keys(body.error);
  if (keys.length !== 1) return null;
  const tag = keys[0];
  if (tag === undefined) return null;
  return { tag, value: body.error[tag] };
}

function retrySeconds(header: number | null, value: unknown): number | null {
  if (header !== null) return header;
  if (!isRecord(value)) return null;
  return readVersion(value.retryAfterSeconds);
}
