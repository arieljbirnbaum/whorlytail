import { match, P } from "ts-pattern";
import { z } from "zod";
import {
  backlogCommandRequest,
  type CommandRequest,
  planCommandRequest,
  planListQueryRequest,
  profileQueryRequest,
  type QueryRequest,
  snapshotQueryRequest,
} from "./requests.ts";
import {
  AcceptedAt,
  type BacklogCommand,
  ErrorBody,
  type PlanCommand,
  PlanListing,
  PlanSnapshot,
  Profile,
  Rejected,
  RejectedAt,
  VersionedRead,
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

export type ProtocolClient = {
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
const planListSchema = z.array(PlanListing);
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

export function decodeRead<Result>(
  reply: WireReply,
  resultSchema: z.ZodType<Result>,
): ReadOutcome<Result> {
  if (reply.kind !== "reply") {
    return reply;
  }
  if (reply.status !== 200) {
    const failure = failureOf(reply);
    return failure.kind === "versionMismatch"
      ? { kind: "unexpectedReply", status: reply.status }
      : failure;
  }
  const envelope = VersionedRead.safeParse(reply.body);
  if (!envelope.success) {
    return { kind: "unexpectedReply", status: reply.status };
  }
  if ("unmodified" in envelope.data) {
    return { kind: "unmodified", version: envelope.data.version };
  }
  const result = resultSchema.safeParse(envelope.data.result);
  return result.success
    ? { kind: "read", version: envelope.data.version, result: result.data }
    : { kind: "unexpectedReply", status: reply.status };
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

export function createProtocolClient(transport: Transport): ProtocolClient {
  const query = async <Result>(
    request: QueryRequest,
    resultSchema: z.ZodType<Result>,
  ) => decodeRead(await transport("/query", request), resultSchema);
  const command = async (request: CommandRequest) =>
    decodeWrite(await transport("/rpc", request));

  return {
    readProfile: () => query(profileQueryRequest(null), Profile),
    readPlanList: (version) =>
      query(planListQueryRequest(version), planListSchema),
    readSnapshot: (plan, version) =>
      query(snapshotQueryRequest(plan, version), PlanSnapshot),
    writePlanCommand: (planCommand, workingData) =>
      command(planCommandRequest(planCommand, workingData)),
    writeBacklogCommand: (plan, backlogCommand, workingData) =>
      command(backlogCommandRequest(plan, backlogCommand, workingData)),
  };
}
