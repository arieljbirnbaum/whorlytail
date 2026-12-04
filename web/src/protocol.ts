import { isGoalState, type GoalRecord, type GoalState } from "./goals.ts";
import { exactKeys, isRecord, readString, readVersion } from "./json.ts";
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
  if (!isRecord(value) || !exactKeys(value, ["apiOrigin", "serverName"])) return false;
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
  if (!isRecord(value) || !exactKeys(value, ["username", "timeZone"])) return null;
  const username = readString(value, "username");
  const timeZone = readString(value, "timeZone");
  if (username === null || timeZone === null) return null;
  return { username, timeZone };
}

export function parseGoalsRead(body: unknown): { readonly version: number; readonly goals: readonly WireGoal[] | null } | null {
  const read = parseVersioned(body);
  if (read === null) return null;
  if (read.result === null) return { version: read.version, goals: null };
  const goals = parseGoalList(read.result);
  if (goals === null) return null;
  return { version: read.version, goals };
}

export function parsePlansRead(body: unknown): { readonly version: number; readonly plans: readonly PlanRecord[] | null } | null {
  const read = parseVersioned(body);
  if (read === null) return null;
  if (read.result === null) return { version: read.version, plans: null };
  const plans = parsePlanList(read.result);
  if (plans === null) return null;
  return { version: read.version, plans };
}

export function parseProfileRead(
  body: unknown,
): { readonly version: number; readonly profile: { readonly username: string; readonly timeZone: string } | null } | null {
  const read = parseVersioned(body);
  if (read === null) return null;
  if (read.result === null) return { version: read.version, profile: null };
  const profile = parseProfile(read.result);
  if (profile === null) return null;
  return { version: read.version, profile };
}

export function parseAccepted(body: unknown): { readonly version: number | null } | null {
  if (!isRecord(body) || body.accepted !== null) return null;
  if (Object.hasOwn(body, "version")) {
    if (!exactKeys(body, ["accepted", "version"])) return null;
    const version = readVersion(body.version);
    if (version === null) return null;
    return { version };
  }
  if (!exactKeys(body, ["accepted"])) return null;
  return { version: null };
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
  | { readonly kind: "refused"; readonly rejection: Rejection; readonly version: number | null }
  | { readonly kind: "http"; readonly status: number };

export type Rejection =
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "goalNotFound"; readonly goal: string };

export function classifyFailure(status: number, body: unknown, retryAfter: number | null): Failure {
  if (!isRecord(body)) return { kind: "unreadable" };
  if (Object.hasOwn(body, "error")) return classifyErrorBody(body, status, retryAfter);
  if (Object.hasOwn(body, "rejected")) return classifyRefusal(body);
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

function parseVersioned(body: unknown): { readonly version: number; readonly result: unknown | null } | null {
  if (!isRecord(body)) return null;
  const version = readVersion(body.version);
  if (version === null) return null;
  if (Object.hasOwn(body, "result")) {
    if (!exactKeys(body, ["version", "result"])) return null;
    return { version, result: body.result };
  }
  if (!exactKeys(body, ["version"])) return null;
  return { version, result: null };
}

function parseWireGoal(value: unknown): WireGoal | null {
  if (!isRecord(value) || !exactKeys(value, ["goal", "state", "title", "description"])) return null;
  const goal = readString(value, "goal");
  const title = readString(value, "title");
  const description = readString(value, "description");
  if (goal === null || title === null || description === null) return null;
  if (!isGoalState(value.state)) return null;
  return { goal, state: value.state, title, description };
}

function parsePlan(value: unknown): PlanRecord | null {
  if (!isRecord(value) || !exactKeys(value, ["plan", "name", "createdAt", "timeZone", "effectiveTimeZone"])) return null;
  const plan = readString(value, "plan");
  const name = readString(value, "name");
  const createdAt = readString(value, "createdAt");
  const effectiveTimeZone = readString(value, "effectiveTimeZone");
  if (plan === null || name === null || createdAt === null || effectiveTimeZone === null) return null;
  if (value.timeZone !== null && typeof value.timeZone !== "string") return null;
  return { plan, name, createdAt, timeZone: value.timeZone, effectiveTimeZone };
}

function classifyErrorBody(body: Record<string, unknown>, status: number, retryAfter: number | null): Failure {
  if (!exactKeys(body, ["error"]) || !isRecord(body.error)) return { kind: "unreadable" };
  const keys = Object.keys(body.error);
  if (keys.length !== 1) return { kind: "unreadable" };
  const tag = keys[0];
  if (tag === undefined) return { kind: "unreadable" };
  const value = body.error[tag];
  if (tag === "sessionExpired") return emptyError(value, { kind: "sessionExpired" });
  if (tag === "unauthorized") return emptyError(value, { kind: "unauthorized" });
  if (tag === "originNotAllowed") return emptyError(value, { kind: "originNotAllowed" });
  if (tag === "planNotFound") {
    if (typeof value !== "string") return { kind: "unreadable" };
    return { kind: "planNotFound" };
  }
  if (tag === "versionMismatch") {
    if (!isRecord(value) || !exactKeys(value, ["version"])) return { kind: "unreadable" };
    const version = readVersion(value.version);
    if (version === null) return { kind: "unreadable" };
    return { kind: "versionMismatch", version };
  }
  if (tag === "rateLimited") return retryError(value, retryAfter, "rateLimited");
  if (tag === "serverBusy") return retryError(value, retryAfter, "serverBusy");
  return { kind: "http", status };
}

function emptyError(value: unknown, failure: Failure): Failure {
  if (!isRecord(value) || !exactKeys(value, [])) return { kind: "unreadable" };
  return failure;
}

function retryError(value: unknown, header: number | null, kind: "rateLimited" | "serverBusy"): Failure {
  if (!isRecord(value) || !exactKeys(value, ["retryAfterSeconds"])) return { kind: "unreadable" };
  const seconds = readVersion(value.retryAfterSeconds);
  if (seconds === null) return { kind: "unreadable" };
  const retryAfterSeconds = header !== null ? header : seconds;
  if (kind === "rateLimited") return { kind: "rateLimited", retryAfterSeconds };
  return { kind: "serverBusy", retryAfterSeconds };
}

function classifyRefusal(body: Record<string, unknown>): Failure {
  let version: number | null;
  if (Object.hasOwn(body, "version")) {
    if (!exactKeys(body, ["rejected", "version"])) return { kind: "unreadable" };
    const parsed = readVersion(body.version);
    if (parsed === null) return { kind: "unreadable" };
    version = parsed;
  } else if (!exactKeys(body, ["rejected"])) return { kind: "unreadable" };
  else version = null;
  const rejection = parseRejection(body.rejected);
  if (rejection === null) return { kind: "unreadable" };
  return { kind: "refused", rejection, version };
}

function parseRejection(value: unknown): Rejection | null {
  if (typeof value === "string") {
    if (value.length === 0) return null;
    return { kind: "code", code: value };
  }
  if (!isRecord(value) || !exactKeys(value, ["goalNotFound"])) return null;
  const goal = readString(value, "goalNotFound");
  if (goal === null) return null;
  return { kind: "goalNotFound", goal };
}
