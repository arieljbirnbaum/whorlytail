import type { DependencyEdge } from "../domain/dependencies.ts";
import type { Failure, Rejection } from "../protocol/index.ts";

export function messageFor(failure: Failure): string {
  if (failure.kind === "network") return "Could not reach the server.";
  if (failure.kind === "unreadable")
    return "The server sent a response this page could not read.";
  if (failure.kind === "sessionExpired")
    return "Your session has ended. Sign in again.";
  if (failure.kind === "unauthorized") return "Sign in to continue.";
  if (failure.kind === "originNotAllowed")
    return "This page is not allowed to call the server from here.";
  if (failure.kind === "rateLimited")
    return waitMessage("Too many attempts.", failure.retryAfterSeconds);
  if (failure.kind === "serverBusy")
    return waitMessage("The server is busy.", failure.retryAfterSeconds);
  if (failure.kind === "versionMismatch")
    return "The plan changed on the server. Refreshing it.";
  if (failure.kind === "planNotFound")
    return "That plan is not on this account.";
  if (failure.kind === "refused") return refusalMessage(failure.rejection);
  return "The server could not accept that request.";
}

export function refusalMessage(rejection: Rejection): string {
  if (rejection.kind === "goalNotFound")
    return "That goal is no longer in the plan. The change was dropped.";
  if (rejection.kind === "unknownGoal")
    return `That dependency names a goal that is not in the plan: ${rejection.goal}. The change was dropped.`;
  if (rejection.kind === "dependencyCycle")
    return cycleMessage(rejection.edges);
  if (rejection.code === "invalidCredentials")
    return "That username and password did not match.";
  if (rejection.code === "inviteInvalid")
    return "That invite code is not valid.";
  if (rejection.code === "usernameTaken") return "That username is taken.";
  if (rejection.code === "usernameInvalid") {
    return "Usernames use 1 to 64 characters: a–z, digits, dot, underscore, or hyphen.";
  }
  if (rejection.code === "timeZoneInvalid")
    return "That time zone is not in the time zone database.";
  if (rejection.code === "passwordTooShort")
    return "Use at least 8 characters.";
  if (rejection.code === "passwordTooLong")
    return "Use at most 255 characters.";
  if (rejection.code === "planIdTaken")
    return "That plan id is already in use.";
  if (rejection.code === "currentPasswordWrong")
    return "The current password does not match.";
  return "The server refused that change. The local edit was dropped.";
}

function cycleMessage(edges: readonly DependencyEdge[]): string {
  const steps = edges
    .map((item) => `${item.blocked} requires ${item.blocker}`)
    .join("; ");
  return `That dependency would form a cycle: ${steps}. The change was dropped.`;
}

function waitMessage(lead: string, seconds: number | null): string {
  if (seconds === null) return `${lead} Try again later.`;
  if (seconds === 1) return `${lead} Try again in 1 second.`;
  return `${lead} Try again in ${String(seconds)} seconds.`;
}
