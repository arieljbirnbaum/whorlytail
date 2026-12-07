import { z } from "zod";
import { versionSchema } from "../json.ts";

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

export function parseVersioned(body: unknown): {
  readonly version: number;
  readonly result?: unknown;
} {
  return versionedReadSchema.parse(body);
}

export function parseAccepted(body: unknown): {
  readonly version: number | null;
} {
  const accepted = acceptedSchema.parse(body);
  return { version: "version" in accepted ? accepted.version : null };
}

export function parseProfile(value: unknown): Profile {
  return profileSchema.parse(value);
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
