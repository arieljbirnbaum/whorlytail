import { match, P } from "ts-pattern";
import { z } from "zod";
import {
  accountCommandRequest,
  backlogCommandRequest,
  emailChangeRequest,
  LOG_OUT_REQUEST,
  planCommandRequest,
  planListQueryRequest,
  profileQueryRequest,
  snapshotQueryRequest,
} from "./requests.ts";
import {
  Accepted,
  AcceptedAt,
  type AccountCommand,
  type BacklogCommand,
  type CommandRequest,
  ErrorBody,
  type PlanCommand,
  type PlanListing,
  PlanListRead,
  type PlanSnapshot,
  PlanSnapshotRead,
  type Profile,
  ProfileRead,
  type QueryRequest,
  Rejected,
  RejectedAt,
  type WorkingData,
} from "./schema.generated.ts";
import type { Transport, WireReply } from "./transport.ts";

export type Rejection = RejectedAt["rejected"];

/** Why a request got no usable answer. None of these change stored data. */
export type RequestFailure =
  | { readonly kind: "unreachable" }
  | { readonly kind: "misconfigured" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "rateLimited"; readonly retryAfterMs: number }
  | { readonly kind: "serverError"; readonly retryAfterMs: number | null }
  | { readonly kind: "planGone" }
  /** Sending the same request again can never work. */
  | {
      readonly kind: "unsendable";
      readonly problem: "tooLarge" | "malformed";
    }
  | { readonly kind: "refused" }
  | { readonly kind: "unexpectedReply"; readonly status: number };

/** Failures that end one edit instead of pausing the sync. */
export type UnsendableFailure = Extract<
  RequestFailure,
  { readonly kind: "planGone" | "unsendable" }
>;

export type ReadOutcome<Result> =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "read";
      readonly version: number;
      readonly result: Result;
    }
  | RequestFailure;

export type WriteOutcome =
  | { readonly kind: "accepted"; readonly version: number }
  | { readonly kind: "rejected"; readonly rejection: Rejection }
  | { readonly kind: "versionMismatch"; readonly version: number }
  | RequestFailure;

/** The answer to a command about the account itself, which has no version. */
export type AccountOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "rejected"; readonly rejection: Rejection }
  | RequestFailure;

export type Credentials = {
  readonly username: string;
  readonly password: string;
};

export type Registration = Credentials & {
  readonly timeZone: string;
  readonly invite: string;
};

export type PasswordReset = {
  readonly token: string;
  readonly newPassword: string;
};

export type ProtocolClient = {
  readonly logIn: (credentials: Credentials) => Promise<AccountOutcome>;
  readonly signUp: (registration: Registration) => Promise<AccountOutcome>;
  readonly logOut: () => Promise<AccountOutcome>;
  readonly verifyEmail: (token: string) => Promise<AccountOutcome>;
  readonly requestEmailChange: (email: string) => Promise<AccountOutcome>;
  readonly requestPasswordReset: (username: string) => Promise<AccountOutcome>;
  readonly completePasswordReset: (
    reset: PasswordReset,
  ) => Promise<AccountOutcome>;
  readonly readProfile: () => Promise<ReadOutcome<Profile>>;
  readonly readPlanList: (
    version: number | null,
  ) => Promise<ReadOutcome<PlanListing[]>>;
  readonly readSnapshot: (
    plan: string,
    version: number | null,
  ) => Promise<ReadOutcome<PlanSnapshot>>;
  readonly writePlanCommand: (
    command: PlanCommand,
    workingData: WorkingData,
  ) => Promise<WriteOutcome>;
  readonly writeBacklogCommand: (
    plan: string,
    command: BacklogCommand,
    workingData: WorkingData,
  ) => Promise<WriteOutcome>;
};

const FALLBACK_RETRY_SECONDS = 1;
const rejectionSchema = z.union([RejectedAt, Rejected]);

type Reply = Extract<WireReply, { readonly kind: "reply" }>;

function retryMs(seconds: number): number {
  return Math.max(seconds, FALLBACK_RETRY_SECONDS) * 1_000;
}

type ErrorOutcome =
  | RequestFailure
  | Extract<WriteOutcome, { readonly kind: "versionMismatch" }>;

function failureOf(reply: Reply): ErrorOutcome {
  const parsed = ErrorBody.safeParse(reply.body);
  if (!parsed.success) {
    return failureOfStatus(reply);
  }
  return match(parsed.data.error)
    .returnType<ErrorOutcome>()
    .with({ versionMismatch: P.select() }, ({ version }) => ({
      kind: "versionMismatch",
      version,
    }))
    .with({ unauthorized: P._ }, { sessionExpired: P._ }, () => ({
      kind: "unauthenticated",
    }))
    .with({ rateLimited: P.select() }, ({ retryAfterSeconds }) => ({
      kind: "rateLimited",
      retryAfterMs: retryMs(retryAfterSeconds),
    }))
    .with({ serverBusy: P.select() }, ({ retryAfterSeconds }) => ({
      kind: "serverError",
      retryAfterMs: retryMs(retryAfterSeconds),
    }))
    .with({ internal: P._ }, () => ({
      kind: "serverError",
      retryAfterMs: null,
    }))
    .with({ planNotFound: P._ }, () => ({ kind: "planGone" }))
    .with({ payloadTooLarge: P._ }, () => ({
      kind: "unsendable",
      problem: "tooLarge",
    }))
    .with({ malformedRequest: P._ }, { uri: P._ }, () => ({
      kind: "unsendable",
      problem: "malformed",
    }))
    .with(
      { unsupportedMediaType: P._ },
      { notFound: P._ },
      { methodNotAllowed: P._ },
      { notAcceptable: P._ },
      { originNotAllowed: P._ },
      () => ({ kind: "refused" }),
    )
    .exhaustive();
}

/** A proxy in front of the server answers without the wire error body. */
function failureOfStatus(reply: Reply): RequestFailure {
  const retryAfterMs =
    reply.retryAfterSeconds === null ? null : retryMs(reply.retryAfterSeconds);
  if (reply.status === 401) {
    return { kind: "unauthenticated" };
  }
  if (reply.status === 429) {
    return {
      kind: "rateLimited",
      retryAfterMs: retryAfterMs ?? retryMs(FALLBACK_RETRY_SECONDS),
    };
  }
  return reply.status >= 500
    ? { kind: "serverError", retryAfterMs }
    : { kind: "unexpectedReply", status: reply.status };
}

/** For requests that send no version, so a mismatch makes no sense. */
function unversionedFailureOf(reply: Reply): RequestFailure {
  const failure = failureOf(reply);
  return failure.kind === "versionMismatch"
    ? { kind: "unexpectedReply", status: reply.status }
    : failure;
}

type VersionedRead = PlanListRead | PlanSnapshotRead | ProfileRead;

type ResultOf<Read extends VersionedRead> = Extract<
  Read,
  { readonly result: unknown }
>["result"];

export function decodeRead<Read extends VersionedRead>(
  reply: WireReply,
  readSchema: z.ZodType<Read>,
): ReadOutcome<ResultOf<Read>> {
  if (reply.kind !== "reply") {
    return reply;
  }
  if (reply.status !== 200) {
    return unversionedFailureOf(reply);
  }
  const read = readSchema.safeParse(reply.body);
  if (!read.success) {
    return { kind: "unexpectedReply", status: reply.status };
  }
  return "unmodified" in read.data
    ? { kind: "unmodified", version: read.data.version }
    : { kind: "read", version: read.data.version, result: read.data.result };
}

export function decodeWrite(reply: WireReply): WriteOutcome {
  if (reply.kind !== "reply") {
    return reply;
  }
  if (reply.status === 200) {
    const accepted = AcceptedAt.safeParse(reply.body);
    return accepted.success
      ? { kind: "accepted", version: accepted.data.version }
      : { kind: "unexpectedReply", status: reply.status };
  }
  const rejected = rejectionSchema.safeParse(reply.body);
  return rejected.success
    ? { kind: "rejected", rejection: rejected.data.rejected }
    : failureOf(reply);
}

export function decodeAccountReply(reply: WireReply): AccountOutcome {
  if (reply.kind !== "reply") {
    return reply;
  }
  if (reply.status === 200) {
    return Accepted.safeParse(reply.body).success
      ? { kind: "accepted" }
      : { kind: "unexpectedReply", status: reply.status };
  }
  const rejected = Rejected.safeParse(reply.body);
  return rejected.success
    ? { kind: "rejected", rejection: rejected.data.rejected }
    : unversionedFailureOf(reply);
}

export function createProtocolClient(transport: Transport): ProtocolClient {
  const query = async <Read extends VersionedRead>(
    request: QueryRequest,
    readSchema: z.ZodType<Read>,
  ) => decodeRead(await transport("/query", request), readSchema);
  const command = async (request: CommandRequest) =>
    decodeWrite(await transport("/rpc", request));
  const accountRequest = async (request: CommandRequest) =>
    decodeAccountReply(await transport("/rpc", request));
  const account = (accountCommand: AccountCommand) =>
    accountRequest(accountCommandRequest(accountCommand));

  return {
    logIn: ({ username, password }) =>
      account({
        command: "logIn",
        username,
        password,
        deliverSessionAs: "cookie",
      }),
    signUp: ({ username, password, timeZone, invite }) =>
      account({
        command: "signUp",
        username,
        password,
        timeZone,
        invite,
        deliverSessionAs: "cookie",
      }),
    logOut: () => accountRequest(LOG_OUT_REQUEST),
    verifyEmail: (token) => account({ command: "verifyEmail", token }),
    requestEmailChange: (email) => accountRequest(emailChangeRequest(email)),
    requestPasswordReset: (username) =>
      account({ command: "requestPasswordReset", username }),
    completePasswordReset: ({ token, newPassword }) =>
      account({ command: "completePasswordReset", token, newPassword }),
    readProfile: () => query(profileQueryRequest(null), ProfileRead),
    readPlanList: (version) =>
      query(planListQueryRequest(version), PlanListRead),
    readSnapshot: (plan, version) =>
      query(snapshotQueryRequest(plan, version), PlanSnapshotRead),
    writePlanCommand: (planCommand, workingData) =>
      command(planCommandRequest(planCommand, workingData)),
    writeBacklogCommand: (plan, backlogCommand, workingData) =>
      command(backlogCommandRequest(plan, backlogCommand, workingData)),
  };
}
