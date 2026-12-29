import { match } from "ts-pattern";
import { z } from "zod";
import { applyBacklogCommand } from "../domain/applyBacklogCommand.ts";
import { applyPlanCommand } from "../domain/applyPlanCommand.ts";
import { EMPTY_PLAN_TABLES, snapshotFromTables } from "../domain/planTables.ts";
import { rowsBy, withoutRow, withRow } from "../domain/rows.ts";
import { isKnownTimeZone } from "../domain/time.ts";
import type { BacklogCommand } from "../domain/types.ts";
import type { Rejection } from "../protocol/client.ts";
import type { WireRequest } from "../protocol/requests.ts";
import {
  type AccountCommand,
  type BacklogCommandEnvelope,
  type PlanCommandEnvelope,
  PlanListing,
  Profile,
  type ProfileCommandEnvelope,
  type RejectionName,
  type WorkingData,
} from "../protocol/schema.generated.ts";
import type { WireReply } from "../protocol/transport.ts";
import { planRecordSchema } from "../replica/replica.ts";
import {
  emailRejection,
  passwordRejection,
  usernameRejection,
} from "../session/accountRules.ts";
import type { SeededPlan } from "./seed.ts";

const accountSchema = z.strictObject({
  profile: Profile,
  passwordHash: z.string(),
  /** The plan list and the profile share this version, as on the server. */
  version: z.int(),
  listings: z.record(z.string(), PlanListing),
  plans: z.record(z.string(), planRecordSchema),
  acceptedVersions: z.record(z.string(), z.int()),
});

const mailSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("verifyEmail"),
    token: z.string(),
    username: z.string(),
    address: z.string(),
  }),
  z.strictObject({
    kind: z.literal("passwordReset"),
    token: z.string(),
    username: z.string(),
  }),
]);

export const serverStateSchema = z.strictObject({
  seededAtMs: z.number(),
  accounts: z.record(z.string(), accountSchema),
  /** The username of the browser's session cookie. */
  session: z.union([z.null(), z.string()]),
  /** One unused token of each kind per account, as on the server. */
  mail: z.array(mailSchema),
});

export type ServerState = Readonly<z.infer<typeof serverStateSchema>>;
export type SimulatedAccount = Readonly<z.infer<typeof accountSchema>>;
export type SimulatedMail = Readonly<z.infer<typeof mailSchema>>;

export type SimulatedServer = {
  readonly answer: (request: WireRequest) => WireReply;
  readonly state: () => ServerState;
  /** An edit that another client of the same account sends. */
  readonly editElsewhere: (
    username: string,
    plan: string,
    command: BacklogCommand,
  ) => void;
  readonly expireSession: () => void;
  /** Sends the mail without a request for it, and returns its token. */
  readonly mailLink: (
    kind: SimulatedMail["kind"],
    username: string,
    address: string,
  ) => string;
};

export type SimulatedServerOptions = {
  readonly initial: ServerState;
  readonly invite: string;
  readonly now: () => number;
  readonly newToken: () => string;
  readonly persist: (state: ServerState) => void;
};

/** Not secure. It only keeps typed passwords out of the browser's storage. */
function hashPassword(password: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(password)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function newAccount(
  profile: Profile,
  password: string,
  version: number,
  plans: readonly SeededPlan[],
): SimulatedAccount {
  return {
    profile,
    passwordHash: hashPassword(password),
    version,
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

/** One account with the given plans, already signed in. */
export function seededServerState(
  nowMs: number,
  profile: Profile,
  password: string,
  plans: readonly SeededPlan[],
): ServerState {
  // Later seeds must not reuse a version that a client may have stored.
  const version = Math.floor(nowMs / 1_000);
  return {
    seededAtMs: nowMs,
    accounts: {
      [profile.username]: newAccount(profile, password, version, plans),
    },
    session: profile.username,
    mail: [],
  };
}

function reply(status: number, body: unknown): WireReply {
  return { kind: "reply", status, body, retryAfterSeconds: null };
}

const ACCEPTED = reply(200, { accepted: null });
const UNAUTHORIZED = reply(401, { error: { unauthorized: {} } });

function versionedRead(
  known: number | undefined,
  version: number,
  result: unknown,
): WireReply {
  return known === version
    ? reply(200, { unmodified: null, version })
    : reply(200, { result, version });
}

function rejectedAt(rejection: Rejection, version: number): WireReply {
  return reply(422, { rejected: rejection, version });
}

function rejected(status: number, rejection: RejectionName): WireReply {
  return reply(status, { rejected: rejection });
}

function planNotFound(plan: string): WireReply {
  return reply(404, { error: { planNotFound: plan } });
}

/** Answers one browser in the wire types of the real server. */
export function createSimulatedServer(
  options: SimulatedServerOptions,
): SimulatedServer {
  const { now, newToken } = options;
  let state = options.initial;

  const update = (changes: Partial<ServerState>): void => {
    state = { ...state, ...changes };
    options.persist(state);
  };

  const updateAccount = (
    username: string,
    changes: Partial<SimulatedAccount>,
  ): void => {
    const account = state.accounts[username];
    if (account !== undefined) {
      update({
        accounts: withRow(state.accounts, username, { ...account, ...changes }),
      });
    }
  };

  const send = (mail: SimulatedMail): void => {
    update({
      mail: [
        ...state.mail.filter(
          ({ kind, username }) =>
            kind !== mail.kind || username !== mail.username,
        ),
        mail,
      ],
    });
  };

  const redeemToken = <Kind extends SimulatedMail["kind"]>(
    kind: Kind,
    token: string,
  ): Extract<SimulatedMail, { readonly kind: Kind }> | null => {
    const isMatch = (
      mail: SimulatedMail,
    ): mail is Extract<SimulatedMail, { readonly kind: Kind }> =>
      mail.kind === kind && mail.token === token;
    const found = state.mail.find(isMatch);
    if (found === undefined) {
      return null;
    }
    update({ mail: state.mail.filter((mail) => mail !== found) });
    return found;
  };

  const isAddressTaken = (address: string, username: string): boolean =>
    Object.values(state.accounts).some(
      ({ profile }) =>
        profile.username !== username && profile.email?.address === address,
    );

  /** A repeated key gets its first answer again, before any version check. */
  const once = (
    username: string,
    { idempotencyKey, version }: WorkingData,
    current: number,
    accept: () => WireReply,
  ): WireReply => {
    const accepted = state.accounts[username]?.acceptedVersions[idempotencyKey];
    if (accepted !== undefined) {
      return reply(200, { accepted: null, version: accepted });
    }
    if (version !== current) {
      return reply(412, { error: { versionMismatch: { version: current } } });
    }
    const answer = accept();
    if (answer.kind === "reply" && answer.status === 200) {
      updateAccount(username, {
        acceptedVersions: {
          ...state.accounts[username]?.acceptedVersions,
          [idempotencyKey]: current + 1,
        },
      });
    }
    return answer;
  };

  const applyToPlan = (
    username: string,
    plan: string,
    command: BacklogCommand,
  ): WireReply => {
    const plans = state.accounts[username]?.plans ?? {};
    const record = plans[plan];
    if (record === undefined) {
      return planNotFound(plan);
    }
    const result = applyBacklogCommand(record.tables, command);
    if (result.kind === "rejected") {
      return rejectedAt(result.rejection, record.version);
    }
    const version = record.version + 1;
    updateAccount(username, {
      plans: withRow(plans, plan, { plan, version, tables: result.tables }),
    });
    return reply(200, { accepted: null, version });
  };

  const answerPlan = (
    { profile: { username }, plans }: SimulatedAccount,
    message: BacklogCommandEnvelope,
  ): WireReply => {
    const { plan, idempotencyKey, version, ...command } = message;
    const record = plans[plan];
    return record === undefined
      ? planNotFound(plan)
      : once(username, { idempotencyKey, version }, record.version, () =>
          applyToPlan(username, plan, command),
        );
  };

  const answerPlanList = (
    account: SimulatedAccount,
    message: PlanCommandEnvelope,
  ): WireReply => {
    const { idempotencyKey, version, ...command } = message;
    const { username, timeZone } = account.profile;
    return once(username, { idempotencyKey, version }, account.version, () => {
      const result = applyPlanCommand(account.listings, command, {
        nowMs: now(),
        accountTimeZone: timeZone,
      });
      if (result.kind === "rejected") {
        return rejectedAt(result.rejection, account.version);
      }
      const { plan } = command;
      updateAccount(username, {
        version: account.version + 1,
        listings: result.plans,
        plans:
          command.command === "deletePlan"
            ? withoutRow(account.plans, plan)
            : withRow(
                account.plans,
                plan,
                account.plans[plan] ?? {
                  plan,
                  version: 0,
                  tables: EMPTY_PLAN_TABLES,
                },
              ),
      });
      return reply(200, { accepted: null, version: account.version + 1 });
    });
  };

  const answerProfile = (
    { profile }: SimulatedAccount,
    message: ProfileCommandEnvelope,
  ): WireReply => {
    if (message.command !== "requestEmailChange") {
      return reply(400, { error: { malformedRequest: "not simulated" } });
    }
    const address = message.email.trim();
    const { username } = profile;
    const rejection = emailRejection(address);
    if (rejection !== null) {
      return rejected(422, rejection);
    }
    if (isAddressTaken(address, username)) {
      return rejected(409, "emailAddressTaken");
    }
    send({ kind: "verifyEmail", token: newToken(), username, address });
    return ACCEPTED;
  };

  const signUp = (
    command: Extract<AccountCommand, { readonly command: "signUp" }>,
  ): WireReply => {
    const { username, password, timeZone, invite } = command;
    const invalid = usernameRejection(username);
    if (invalid !== null) {
      return rejected(400, invalid);
    }
    if (!isKnownTimeZone(timeZone)) {
      return rejected(400, "timeZoneInvalid");
    }
    const refused =
      passwordRejection(password) ??
      (invite === options.invite ? null : "inviteInvalid");
    if (refused !== null) {
      return rejected(422, refused);
    }
    if (state.accounts[username] !== undefined) {
      return rejected(409, "usernameTaken");
    }
    update({
      accounts: withRow(
        state.accounts,
        username,
        newAccount({ username, timeZone, email: null }, password, 0, []),
      ),
      session: username,
    });
    return ACCEPTED;
  };

  const completeReset = (token: string, newPassword: string): WireReply => {
    const refused = passwordRejection(newPassword);
    if (refused !== null) {
      return rejected(422, refused);
    }
    const mail = redeemToken("passwordReset", token);
    if (mail === null) {
      return rejected(422, "resetTokenInvalid");
    }
    updateAccount(mail.username, { passwordHash: hashPassword(newPassword) });
    if (state.session === mail.username) {
      update({ session: null });
    }
    return ACCEPTED;
  };

  const verifyEmail = (token: string): WireReply => {
    const mail = redeemToken("verifyEmail", token);
    const account = mail === null ? undefined : state.accounts[mail.username];
    if (
      mail === null ||
      account === undefined ||
      isAddressTaken(mail.address, mail.username)
    ) {
      return rejected(422, "emailTokenInvalid");
    }
    updateAccount(mail.username, {
      profile: {
        ...account.profile,
        email: { address: mail.address, verified: true },
      },
      version: account.version + 1,
    });
    return ACCEPTED;
  };

  const answerAccount = (message: AccountCommand): WireReply =>
    match(message)
      .returnType<WireReply>()
      .with({ command: "signUp" }, signUp)
      .with({ command: "logIn" }, ({ username, password }) => {
        const account = state.accounts[username];
        if (account?.passwordHash !== hashPassword(password)) {
          return rejected(401, "invalidCredentials");
        }
        update({ session: username });
        return ACCEPTED;
      })
      .with({ command: "requestPasswordReset" }, ({ username }) => {
        if ((state.accounts[username]?.profile.email ?? null) !== null) {
          send({ kind: "passwordReset", token: newToken(), username });
        }
        return ACCEPTED;
      })
      .with({ command: "completePasswordReset" }, ({ token, newPassword }) =>
        completeReset(token, newPassword),
      )
      .with({ command: "verifyEmail" }, ({ token }) => verifyEmail(token))
      .exhaustive();

  const answer = (request: WireRequest): WireReply => {
    if ("account" in request) {
      return answerAccount(request.account);
    }
    const account =
      state.session === null ? undefined : state.accounts[state.session];
    if (account === undefined) {
      return UNAUTHORIZED;
    }
    if ("logOut" in request) {
      update({ session: null });
      return ACCEPTED;
    }
    if ("profile" in request) {
      return "query" in request.profile
        ? versionedRead(
            request.profile.version,
            account.version,
            account.profile,
          )
        : answerProfile(account, request.profile);
    }
    if ("plans" in request) {
      return "query" in request.plans
        ? versionedRead(
            request.plans.version,
            account.version,
            Object.values(account.listings),
          )
        : answerPlanList(account, request.plans);
    }
    if ("query" in request.plan) {
      const { plan, version } = request.plan;
      const record = account.plans[plan];
      return record === undefined
        ? planNotFound(plan)
        : versionedRead(
            version,
            record.version,
            snapshotFromTables(record.tables),
          );
    }
    return answerPlan(account, request.plan);
  };

  return {
    answer,
    state: () => state,
    editElsewhere: (username, plan, command) => {
      applyToPlan(username, plan, command);
    },
    expireSession: () => {
      update({ session: null });
    },
    mailLink: (kind, username, address) => {
      const token = newToken();
      send(
        kind === "verifyEmail"
          ? { kind, token, username, address }
          : { kind, token, username },
      );
      return token;
    },
  };
}
