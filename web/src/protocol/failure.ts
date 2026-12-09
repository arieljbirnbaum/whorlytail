import { z } from "zod";
import {
  type DependencyEdge,
  dependencyEdgeListSchema,
} from "../domain/dependencies.ts";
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

export function classifyFailure(
  status: number,
  body: unknown,
  retryAfter: number | null,
): Failure {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("failure body is not an object");
  }
  const record = body as Record<string, unknown>;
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
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("rejection is not an object");
  }
  const record = value as Record<string, unknown>;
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
  throw new Error("unsupported rejection");
}
