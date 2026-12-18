import { z } from "zod";
import {
  type DependencyEdge,
  dependencyEdgeListSchema,
} from "../domain/dependencies.ts";
import { type CycleInterval, cycleIntervalSchema } from "../domain/tracks.ts";
import { versionSchema } from "../json.ts";

export type Failure =
  | { readonly kind: "network" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "sessionExpired" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "originNotAllowed" }
  | {
      readonly kind: "rateLimited";
      readonly retryAfterSeconds: number | null;
      readonly scope: RateLimitScope | null;
    }
  | { readonly kind: "serverBusy"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "versionMismatch"; readonly version: number }
  | { readonly kind: "planNotFound" }
  | {
      readonly kind: "refused";
      readonly rejection: Rejection;
      readonly version: number | null;
    }
  | { readonly kind: "http"; readonly status: number };

export type RateLimitScope = "client" | "username" | "account";

export type Rejection =
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "goalNotFound"; readonly goal: string }
  | { readonly kind: "unknownGoal"; readonly goal: string }
  | {
      readonly kind: "dependencyCycle";
      readonly edges: readonly DependencyEdge[];
    }
  | { readonly kind: "trackNotFound"; readonly track: string }
  | { readonly kind: "cycleNotFound"; readonly cycle: string }
  | { readonly kind: "cycleAlreadyExists"; readonly cycle: string }
  | { readonly kind: "trackNotEmpty"; readonly track: string }
  | { readonly kind: "trackIndexInvalid"; readonly index: number }
  | { readonly kind: "timeZoneInvalid"; readonly timeZone: string }
  | {
      readonly kind: "cycleIntervalInvalid";
      readonly interval: CycleInterval;
    }
  | {
      readonly kind: "cycleOverlap";
      readonly track: string;
      readonly existing: {
        readonly cycle: string;
        readonly interval: CycleInterval;
      };
      readonly attempted: {
        readonly cycle: string;
        readonly interval: CycleInterval;
      };
    }
  | {
      readonly kind: "commandFailed";
      readonly index: number;
      readonly detail: Rejection;
    };

const emptyErrorSchema = z.strictObject({});
const retryAfterSchema = z.strictObject({ retryAfterSeconds: versionSchema });
const rateLimitedSchema = z.strictObject({
  retryAfterSeconds: versionSchema,
  scope: z.enum(["client", "username", "account"]),
});
const versionMismatchSchema = z.strictObject({ version: versionSchema });

const errorBodySchema = z.strictObject({
  error: z.union([
    z.strictObject({ sessionExpired: emptyErrorSchema }),
    z.strictObject({ unauthorized: emptyErrorSchema }),
    z.strictObject({ originNotAllowed: emptyErrorSchema }),
    z.strictObject({ planNotFound: z.string() }),
    z.strictObject({ versionMismatch: versionMismatchSchema }),
    z.strictObject({ rateLimited: rateLimitedSchema }),
    z.strictObject({ serverBusy: retryAfterSchema }),
  ]),
});

const refusedBodySchema = z.union([
  z.strictObject({ rejected: z.unknown() }),
  z.strictObject({ rejected: z.unknown(), version: versionSchema }),
]);

const cycleWitnessSchema = z.strictObject({
  cycle: z.string(),
  interval: cycleIntervalSchema,
});

const unknownRecordSchema = z.record(z.string(), z.unknown());

export function classifyFailure(
  status: number,
  body: unknown,
  retryAfter: number | null,
): Failure {
  const parsedBody = unknownRecordSchema.safeParse(body);
  if (!parsedBody.success) {
    throw new Error("failure body is not an object");
  }
  const record = parsedBody.data;
  if (Object.hasOwn(record, "error"))
    return classifyErrorBody(record, retryAfter);
  if (Object.hasOwn(record, "rejected")) return classifyRefusal(record);
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "originNotAllowed" };
  if (status === 429)
    return { kind: "rateLimited", retryAfterSeconds: retryAfter, scope: null };
  if (status === 503)
    return { kind: "serverBusy", retryAfterSeconds: retryAfter };
  return { kind: "http", status };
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
      scope: error.rateLimited.scope,
    };
  }
  return {
    kind: "serverBusy",
    retryAfterSeconds: retryAfter ?? error.serverBusy.retryAfterSeconds,
  };
}

function classifyRefusal(body: Record<string, unknown>): Failure {
  const parsed = refusedBodySchema.parse(body);
  const rejection = rejectionFrom(parsed.rejected);
  if (rejection === "unreadable") return { kind: "unreadable" };
  return {
    kind: "refused",
    rejection,
    version: "version" in parsed ? parsed.version : null,
  };
}

function rejectionFrom(value: unknown): Rejection | "unreadable" {
  if (typeof value === "string") {
    if (value.length < 1) throw new Error("empty rejection code");
    return { kind: "code", code: value };
  }
  const parsedValue = unknownRecordSchema.safeParse(value);
  if (!parsedValue.success) {
    throw new Error("rejection is not an object");
  }
  const record = parsedValue.data;
  if (Object.hasOwn(record, "nestedBulk")) {
    if (Object.keys(record).length !== 1) return "unreadable";
    return { kind: "code", code: "nestedBulk" };
  }
  if (Object.hasOwn(record, "dependencyCycle")) {
    if (Object.keys(record).length !== 1) return "unreadable";
    const edges = dependencyEdgeListSchema.safeParse(record.dependencyCycle);
    if (!edges.success || edges.data.length === 0) return "unreadable";
    return { kind: "dependencyCycle", edges: edges.data };
  }
  if (Object.hasOwn(record, "goalNotFound")) {
    const parsed = z.strictObject({ goalNotFound: z.string() }).parse(record);
    return { kind: "goalNotFound", goal: parsed.goalNotFound };
  }
  if (Object.hasOwn(record, "unknownGoal")) {
    const parsed = z.strictObject({ unknownGoal: z.string() }).parse(record);
    return { kind: "unknownGoal", goal: parsed.unknownGoal };
  }
  if (Object.hasOwn(record, "trackNotFound")) {
    const parsed = z.strictObject({ trackNotFound: z.string() }).parse(record);
    return { kind: "trackNotFound", track: parsed.trackNotFound };
  }
  if (Object.hasOwn(record, "cycleNotFound")) {
    const parsed = z.strictObject({ cycleNotFound: z.string() }).parse(record);
    return { kind: "cycleNotFound", cycle: parsed.cycleNotFound };
  }
  if (Object.hasOwn(record, "cycleAlreadyExists")) {
    const parsed = z
      .strictObject({ cycleAlreadyExists: z.string() })
      .parse(record);
    return { kind: "cycleAlreadyExists", cycle: parsed.cycleAlreadyExists };
  }
  if (Object.hasOwn(record, "trackNotEmpty")) {
    const parsed = z.strictObject({ trackNotEmpty: z.string() }).parse(record);
    return { kind: "trackNotEmpty", track: parsed.trackNotEmpty };
  }
  if (Object.hasOwn(record, "trackIndexInvalid")) {
    const parsed = z
      .strictObject({ trackIndexInvalid: versionSchema })
      .parse(record);
    return { kind: "trackIndexInvalid", index: parsed.trackIndexInvalid };
  }
  if (Object.hasOwn(record, "timeZoneInvalid")) {
    const parsed = z
      .strictObject({ timeZoneInvalid: z.string() })
      .parse(record);
    return { kind: "timeZoneInvalid", timeZone: parsed.timeZoneInvalid };
  }
  if (Object.hasOwn(record, "cycleIntervalInvalid")) {
    const parsed = z
      .strictObject({ cycleIntervalInvalid: cycleIntervalSchema })
      .parse(record);
    return {
      kind: "cycleIntervalInvalid",
      interval: parsed.cycleIntervalInvalid,
    };
  }
  if (Object.hasOwn(record, "cycleOverlap")) {
    const parsed = z
      .strictObject({
        cycleOverlap: z.strictObject({
          track: z.string(),
          existing: cycleWitnessSchema,
          attempted: cycleWitnessSchema,
        }),
      })
      .parse(record);
    return {
      kind: "cycleOverlap",
      track: parsed.cycleOverlap.track,
      existing: parsed.cycleOverlap.existing,
      attempted: parsed.cycleOverlap.attempted,
    };
  }
  if (Object.hasOwn(record, "commandFailed")) {
    const parsed = z
      .strictObject({
        commandFailed: z.record(z.string(), z.unknown()),
      })
      .safeParse(record);
    if (!parsed.success) return "unreadable";
    const failed = parsed.data.commandFailed;
    if (!Object.hasOwn(failed, "index")) return "unreadable";
    const indexValue = failed.index;
    if (
      typeof indexValue !== "number" ||
      !Number.isInteger(indexValue) ||
      indexValue < 0
    )
      return "unreadable";
    const detailFields: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(failed)) {
      if (key === "index") continue;
      detailFields[key] = entry;
    }
    const detail = rejectionFrom(detailFields);
    if (detail === "unreadable") return "unreadable";
    return { kind: "commandFailed", index: indexValue, detail };
  }
  throw new Error("unsupported rejection");
}
