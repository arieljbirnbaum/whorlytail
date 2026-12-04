import { isRecord } from "./json.ts";
import type { Failure } from "./protocol.ts";

export function messageFor(failure: Failure): string {
  if (failure.kind === "network") return "Could not reach the server.";
  if (failure.kind === "unreadable") return "The server sent a response this page could not read.";
  if (failure.kind === "sessionExpired") return "Your session has ended. Sign in again.";
  if (failure.kind === "unauthorized") return "Sign in to continue.";
  if (failure.kind === "originNotAllowed") return "This page is not allowed to call the server from here.";
  if (failure.kind === "rateLimited") return waitMessage("Too many attempts.", failure.retryAfterSeconds);
  if (failure.kind === "serverBusy") return waitMessage("The server is busy.", failure.retryAfterSeconds);
  if (failure.kind === "versionMismatch") return "The plan changed on the server. Refreshing it.";
  if (failure.kind === "planNotFound") return "That plan is not on this account.";
  if (failure.kind === "refused") return refusalMessage(failure.rejected);
  return "The server could not accept that request.";
}

export function refusalMessage(rejected: unknown): string {
  if (rejected === "invalidCredentials") return "That username and password did not match.";
  if (rejected === "inviteInvalid") return "That invite code is not valid.";
  if (rejected === "usernameTaken") return "That username is taken.";
  if (rejected === "usernameInvalid") {
    return "Usernames use 1 to 64 characters: a–z, digits, dot, underscore, or hyphen.";
  }
  if (rejected === "timeZoneInvalid") return "That time zone is not in the time zone database.";
  if (rejected === "passwordTooShort") return "Use at least 8 characters.";
  if (rejected === "passwordTooLong") return "Use at most 255 characters.";
  if (rejected === "planIdTaken") return "That plan id is already in use.";
  if (rejected === "currentPasswordWrong") return "The current password does not match.";
  if (isRecord(rejected) && typeof rejected.goalNotFound === "string") {
    return "That goal is no longer in the plan. The change was dropped.";
  }
  return "The server refused that change. The local edit was dropped.";
}

function waitMessage(lead: string, seconds: number | null): string {
  if (seconds === null) return `${lead} Try again later.`;
  if (seconds === 1) return `${lead} Try again in 1 second.`;
  return `${lead} Try again in ${String(seconds)} seconds.`;
}
