import { z } from "zod";
import { versionSchema } from "../json.ts";
import { postJson } from "../transport.ts";
import type { Failure } from "./failure.ts";
import { asFailure, type CallResult, decodeTransport } from "./result.ts";

export const profileSchema = z.strictObject({
  username: z.string(),
  timeZone: z.string(),
});

export type Profile = z.infer<typeof profileSchema>;

export type ProfileRead = {
  readonly version: number;
  readonly profile: Profile | null;
};

export type ProfileQueryFailure = Failure;
export type ProfileQueryResult = CallResult<ProfileRead, ProfileQueryFailure>;

export type SessionAccepted = { readonly version: number | null };
export type SessionRpcFailure = Failure;
export type SessionRpcResult = CallResult<SessionAccepted, SessionRpcFailure>;

export type WriteAccepted = { readonly version: number };
export type WriteRpcFailure = Failure;
export type WriteRpcResult = CallResult<WriteAccepted, WriteRpcFailure>;

const versionedReadSchema = z.union([
  z.strictObject({ version: versionSchema }),
  z.strictObject({ version: versionSchema, result: z.unknown() }),
]);

const acceptedSchema = z.union([
  z.strictObject({ accepted: z.null() }),
  z.strictObject({ accepted: z.null(), version: versionSchema }),
]);

export function parseVersioned(body: unknown): {
  readonly version: number;
  readonly result?: unknown;
} {
  return versionedReadSchema.parse(body);
}

export function parseAccepted(body: unknown): SessionAccepted {
  const accepted = acceptedSchema.parse(body);
  return { version: "version" in accepted ? accepted.version : null };
}

export function parseWriteAccepted(body: unknown): WriteAccepted {
  const accepted = parseAccepted(body);
  if (accepted.version === null)
    throw new Error("accepted write missing version");
  return { version: accepted.version };
}

export function parseProfile(value: unknown): Profile {
  return profileSchema.parse(value);
}

export function parseProfileRead(body: unknown): ProfileRead {
  const read = parseVersioned(body);
  if (read.result === undefined)
    return { version: read.version, profile: null };
  return { version: read.version, profile: parseProfile(read.result) };
}

export async function queryProfile(
  apiOrigin: string,
): Promise<ProfileQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", profileQuery()),
    parseProfileRead,
    asFailure,
  );
}

export async function postSessionRpc(
  apiOrigin: string,
  body: unknown,
): Promise<SessionRpcResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/rpc", body),
    parseAccepted,
    asFailure,
  );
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
