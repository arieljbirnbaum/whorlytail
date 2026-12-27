// Generated from wire/schema by scripts/generate-protocol.mjs. Do not edit.
import { z } from "zod";
import { dateTimeSchema } from "./dateTime.ts";

export const Accepted = z.strictObject({ accepted: z.null() });
export type Accepted = z.infer<typeof Accepted>;

export const AcceptedAt = z.strictObject({
  accepted: z.null(),
  version: z.int(),
});
export type AcceptedAt = z.infer<typeof AcceptedAt>;

export const SessionDelivery = z.enum(["token", "cookie"]);
export type SessionDelivery = z.infer<typeof SessionDelivery>;

export const AccountCommand = z.discriminatedUnion("command", [
  z.strictObject({
    command: z.literal("requestPasswordReset"),
    username: z.string(),
  }),
  z.strictObject({
    command: z.literal("signUp"),
    deliverSessionAs: SessionDelivery,
    invite: z.string(),
    password: z.string(),
    timeZone: z.string(),
    username: z.string(),
  }),
  z.strictObject({
    command: z.literal("completePasswordReset"),
    newPassword: z.string(),
    token: z.string(),
  }),
  z.strictObject({
    command: z.literal("logIn"),
    deliverSessionAs: SessionDelivery,
    password: z.string(),
    username: z.string(),
  }),
  z.strictObject({ command: z.literal("verifyEmail"), token: z.string() }),
]);
export type AccountCommand = z.infer<typeof AccountCommand>;

export const DependencyEdge = z.strictObject({
  blocked: z.string(),
  blocker: z.string(),
});
export type DependencyEdge = z.infer<typeof DependencyEdge>;

export const Goal = z.strictObject({
  description: z.string(),
  goal: z.string(),
  state: z.enum(["needsAction", "inProgress", "completed", "cancelled"]),
  title: z.string(),
});
export type Goal = z.infer<typeof Goal>;

export const ParentEdge = z.strictObject({
  child: z.string(),
  parent: z.string(),
});
export type ParentEdge = z.infer<typeof ParentEdge>;

export const Backlog = z.strictObject({
  blocks: z.array(DependencyEdge),
  goals: z.array(Goal),
  parents: z.array(ParentEdge),
});
export type Backlog = z.infer<typeof Backlog>;

export const DateTime = dateTimeSchema;
export type DateTime = z.infer<typeof DateTime>;

export const CycleInterval = z.strictObject({
  endTime: DateTime,
  startTime: DateTime,
});
export type CycleInterval = z.infer<typeof CycleInterval>;

export const CycleRemark = z.strictObject({ atMs: z.int(), text: z.string() });
export type CycleRemark = z.infer<typeof CycleRemark>;

export const SchedulePlacement = z.strictObject({
  cycle: z.string(),
  goal: z.string(),
});
export type SchedulePlacement = z.infer<typeof SchedulePlacement>;

export const BacklogStep = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("removeGoal"), goal: z.string() }),
  z.strictObject({ command: z.literal("unsetSchedule"), goal: z.string() }),
  z.strictObject({ command: z.literal("removeCycle"), cycle: z.string() }),
  z.strictObject({ command: z.literal("removeTrack"), track: z.string() }),
  z.strictObject({
    command: z.literal("removeDependencyEdge"),
    edge: DependencyEdge,
  }),
  z.strictObject({
    command: z.literal("setCycleOutcome"),
    cycle: z.string(),
    outcome: z.string(),
  }),
  z.strictObject({
    child: z.string(),
    command: z.literal("setParent"),
    parent: z.string(),
  }),
  z.strictObject({
    command: z.literal("setState"),
    goal: z.string(),
    state: z.enum(["needsAction", "inProgress", "completed", "cancelled"]),
  }),
  z.strictObject({
    command: z.literal("addCycle"),
    cycle: z.string(),
    interval: CycleInterval,
    track: z.string(),
  }),
  z.strictObject({
    command: z.literal("moveTrack"),
    index: z.int(),
    track: z.string(),
  }),
  z.strictObject({ command: z.literal("unsetDue"), goal: z.string() }),
  z.strictObject({
    command: z.literal("moveCycle"),
    cycle: z.string(),
    track: z.string(),
  }),
  z.strictObject({
    command: z.literal("setGoalOutcome"),
    goal: z.string(),
    outcome: z.string(),
  }),
  z.strictObject({ command: z.literal("unfinishCycle"), cycle: z.string() }),
  z.strictObject({
    command: z.literal("addTrack"),
    index: z.int(),
    track: z.string(),
  }),
  z.strictObject({ command: z.literal("unsetParent"), goal: z.string() }),
  z.strictObject({
    command: z.literal("addDependencyEdge"),
    edge: DependencyEdge,
  }),
  z.strictObject({
    command: z.literal("appendCycleRemark"),
    cycle: z.string(),
    remark: CycleRemark,
  }),
  z.strictObject({
    command: z.literal("setDue"),
    due: DateTime,
    goal: z.string(),
  }),
  z.strictObject({
    command: z.literal("setGoal"),
    description: z.string(),
    goal: z.string(),
    title: z.string(),
  }),
  z.strictObject({
    command: z.literal("removeCycleRemark"),
    cycle: z.string(),
    remark: CycleRemark,
  }),
  z.strictObject({
    command: z.literal("setCycleInterval"),
    cycle: z.string(),
    interval: CycleInterval,
  }),
  z.strictObject({
    command: z.literal("setSchedule"),
    placement: SchedulePlacement,
  }),
  z.strictObject({ command: z.literal("finishCycle"), cycle: z.string() }),
]);
export type BacklogStep = z.infer<typeof BacklogStep>;

export const BacklogCommand = z.discriminatedUnion("command", [
  ...BacklogStep.options,
  z.strictObject({
    command: z.literal("bulk"),
    commands: z.array(BacklogStep),
  }),
]);
export type BacklogCommand = z.infer<typeof BacklogCommand>;

export const BacklogQuery = z.strictObject({
  query: z.enum([
    "goals",
    "blocks",
    "parents",
    "tracks",
    "schedule",
    "dues",
    "snapshot",
  ]),
});
export type BacklogQuery = z.infer<typeof BacklogQuery>;

export const BacklogQueryEnvelope = z.strictObject({
  plan: z.string(),
  query: z.enum([
    "goals",
    "blocks",
    "parents",
    "tracks",
    "schedule",
    "dues",
    "snapshot",
  ]),
  version: z.int().optional(),
});
export type BacklogQueryEnvelope = z.infer<typeof BacklogQueryEnvelope>;

export const CycleReview = z.strictObject({
  cycle: z.string(),
  finished: z.boolean(),
  outcome: z.string(),
  remarks: z.array(CycleRemark),
});
export type CycleReview = z.infer<typeof CycleReview>;

export const CycleRow = z.strictObject({
  cycle: z.string(),
  interval: CycleInterval,
});
export type CycleRow = z.infer<typeof CycleRow>;

export const DueRow = z.strictObject({ due: DateTime, goal: z.string() });
export type DueRow = z.infer<typeof DueRow>;

export const EmptyObject = z.strictObject({});
export type EmptyObject = z.infer<typeof EmptyObject>;

export const PayloadTooLarge = z.strictObject({ maxBytes: z.int() });
export type PayloadTooLarge = z.infer<typeof PayloadTooLarge>;

export const RateLimited = z.strictObject({
  retryAfterSeconds: z.int(),
  scope: z.string(),
});
export type RateLimited = z.infer<typeof RateLimited>;

export const RetryAfter = z.strictObject({ retryAfterSeconds: z.int() });
export type RetryAfter = z.infer<typeof RetryAfter>;

export const VersionMismatch = z.strictObject({ version: z.int() });
export type VersionMismatch = z.infer<typeof VersionMismatch>;

export const ErrorBody = z.strictObject({
  error: z.union([
    z.strictObject({ malformedRequest: z.string() }),
    z.strictObject({
      uri: z.union([
        z.strictObject({ malformedUri: z.string() }),
        z.strictObject({ foreignServer: z.string() }),
        z.strictObject({ foreignUser: z.string() }),
        z.strictObject({ otherPlan: z.string() }),
      ]),
    }),
    z.strictObject({ unsupportedMediaType: z.union([z.null(), z.string()]) }),
    z.strictObject({ payloadTooLarge: PayloadTooLarge }),
    z.strictObject({ notFound: z.string() }),
    z.strictObject({ planNotFound: z.string() }),
    z.strictObject({ methodNotAllowed: z.string() }),
    z.strictObject({ notAcceptable: EmptyObject }),
    z.strictObject({ unauthorized: EmptyObject }),
    z.strictObject({ originNotAllowed: EmptyObject }),
    z.strictObject({ rateLimited: RateLimited }),
    z.strictObject({ serverBusy: RetryAfter }),
    z.strictObject({ sessionExpired: EmptyObject }),
    z.strictObject({ internal: EmptyObject }),
    z.strictObject({ versionMismatch: VersionMismatch }),
  ]),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const GoalOutcome = z.strictObject({
  goal: z.string(),
  outcome: z.string(),
});
export type GoalOutcome = z.infer<typeof GoalOutcome>;

export const PlanCommand = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("clearPlanTimeZone"), plan: z.string() }),
  z.strictObject({
    command: z.literal("createPlan"),
    name: z.string(),
    plan: z.string(),
  }),
  z.strictObject({
    command: z.literal("renamePlan"),
    name: z.string(),
    plan: z.string(),
  }),
  z.strictObject({
    command: z.literal("setPlanTimeZone"),
    plan: z.string(),
    timeZone: z.string(),
  }),
]);
export type PlanCommand = z.infer<typeof PlanCommand>;

export const PlanListing = z.strictObject({
  createdAt: z.string(),
  effectiveTimeZone: z.string(),
  name: z.string(),
  plan: z.string(),
  timeZone: z.union([z.null(), z.string()]),
});
export type PlanListing = z.infer<typeof PlanListing>;

export const PlanQuery = z.strictObject({ query: z.literal("listPlans") });
export type PlanQuery = z.infer<typeof PlanQuery>;

export const PlanQueryEnvelope = z.strictObject({
  query: z.literal("listPlans"),
  version: z.int().optional(),
});
export type PlanQueryEnvelope = z.infer<typeof PlanQueryEnvelope>;

export const PlanRouting = z.strictObject({ plan: z.string() });
export type PlanRouting = z.infer<typeof PlanRouting>;

export const TrackRow = z.strictObject({
  cycles: z.array(CycleRow),
  track: z.string(),
});
export type TrackRow = z.infer<typeof TrackRow>;

export const PlanSnapshot = z.strictObject({
  blocks: z.array(DependencyEdge),
  cycleReviews: z.array(CycleReview),
  dues: z.array(DueRow),
  goalOutcomes: z.array(GoalOutcome),
  goals: z.array(Goal),
  parents: z.array(ParentEdge),
  schedule: z.array(SchedulePlacement),
  tracks: z.array(TrackRow),
});
export type PlanSnapshot = z.infer<typeof PlanSnapshot>;

export const ProfileEmail = z.strictObject({
  address: z.string(),
  verified: z.literal(true),
});
export type ProfileEmail = z.infer<typeof ProfileEmail>;

export const Profile = z.strictObject({
  email: z.union([z.null(), ProfileEmail]),
  timeZone: z.string(),
  username: z.string(),
});
export type Profile = z.infer<typeof Profile>;

export const ProfileCommand = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("setTimeZone"), timeZone: z.string() }),
  z.strictObject({
    command: z.literal("requestEmailChange"),
    email: z.string(),
  }),
  z.strictObject({
    command: z.literal("changePassword"),
    currentPassword: z.string(),
    newPassword: z.string(),
  }),
]);
export type ProfileCommand = z.infer<typeof ProfileCommand>;

export const ProfileQuery = z.strictObject({ query: z.literal("account") });
export type ProfileQuery = z.infer<typeof ProfileQuery>;

export const ProfileQueryEnvelope = z.strictObject({
  query: z.literal("account"),
  version: z.int().optional(),
});
export type ProfileQueryEnvelope = z.infer<typeof ProfileQueryEnvelope>;

export const Rejected = z.strictObject({
  rejected: z.union([
    z.string(),
    z.strictObject({ goalNotFound: z.string() }),
    z.strictObject({ dependencyCycle: z.array(DependencyEdge) }),
    z.strictObject({ unknownGoal: z.string() }),
    z.strictObject({ emptyBlockSet: z.string() }),
    z.strictObject({ parentWithoutBlock: ParentEdge }),
    z.strictObject({ trackNotFound: z.string() }),
    z.strictObject({ cycleNotFound: z.string() }),
    z.strictObject({ cycleIntervalInvalid: CycleInterval }),
    z.strictObject({ cycleAlreadyExists: z.string() }),
    z.strictObject({ trackIndexInvalid: z.int() }),
    z.strictObject({ trackNotEmpty: z.string() }),
    z.strictObject({ timeZoneInvalid: z.string() }),
    z.strictObject({
      cycleOverlap: z.strictObject({
        attempted: CycleRow,
        existing: CycleRow,
        track: z.string(),
      }),
    }),
    z.strictObject({
      commandFailed: z.union([
        z.strictObject({ goalNotFound: z.string(), index: z.int() }),
        z.strictObject({ index: z.int(), nestedBulk: EmptyObject }),
        z.strictObject({ index: z.int(), trackNotFound: z.string() }),
        z.strictObject({ cycleNotFound: z.string(), index: z.int() }),
        z.strictObject({ cycleIntervalInvalid: CycleInterval, index: z.int() }),
        z.strictObject({ cycleAlreadyExists: z.string(), index: z.int() }),
        z.strictObject({ index: z.int(), trackIndexInvalid: z.int() }),
        z.strictObject({ index: z.int(), trackNotEmpty: z.string() }),
        z.strictObject({ index: z.int(), timeZoneInvalid: z.string() }),
        z.strictObject({
          cycleOverlap: z.strictObject({
            attempted: CycleRow,
            existing: CycleRow,
            track: z.string(),
          }),
          index: z.int(),
        }),
      ]),
    }),
    z.strictObject({
      invalidBacklog: z.union([
        z.strictObject({ unknownGoal: z.string() }),
        z.strictObject({ emptyBlockSet: z.string() }),
        z.strictObject({ parentWithoutBlock: ParentEdge }),
        z.strictObject({ dependencyCycle: z.array(DependencyEdge) }),
      ]),
    }),
  ]),
});
export type Rejected = z.infer<typeof Rejected>;

export const RejectedAt = z.strictObject({
  rejected: z.union([
    z.string(),
    z.strictObject({ goalNotFound: z.string() }),
    z.strictObject({ dependencyCycle: z.array(DependencyEdge) }),
    z.strictObject({ unknownGoal: z.string() }),
    z.strictObject({ emptyBlockSet: z.string() }),
    z.strictObject({ parentWithoutBlock: ParentEdge }),
    z.strictObject({ trackNotFound: z.string() }),
    z.strictObject({ cycleNotFound: z.string() }),
    z.strictObject({ cycleIntervalInvalid: CycleInterval }),
    z.strictObject({ cycleAlreadyExists: z.string() }),
    z.strictObject({ trackIndexInvalid: z.int() }),
    z.strictObject({ trackNotEmpty: z.string() }),
    z.strictObject({ timeZoneInvalid: z.string() }),
    z.strictObject({
      cycleOverlap: z.strictObject({
        attempted: CycleRow,
        existing: CycleRow,
        track: z.string(),
      }),
    }),
    z.strictObject({
      commandFailed: z.union([
        z.strictObject({ goalNotFound: z.string(), index: z.int() }),
        z.strictObject({ index: z.int(), nestedBulk: EmptyObject }),
        z.strictObject({ index: z.int(), trackNotFound: z.string() }),
        z.strictObject({ cycleNotFound: z.string(), index: z.int() }),
        z.strictObject({ cycleIntervalInvalid: CycleInterval, index: z.int() }),
        z.strictObject({ cycleAlreadyExists: z.string(), index: z.int() }),
        z.strictObject({ index: z.int(), trackIndexInvalid: z.int() }),
        z.strictObject({ index: z.int(), trackNotEmpty: z.string() }),
        z.strictObject({ index: z.int(), timeZoneInvalid: z.string() }),
        z.strictObject({
          cycleOverlap: z.strictObject({
            attempted: CycleRow,
            existing: CycleRow,
            track: z.string(),
          }),
          index: z.int(),
        }),
      ]),
    }),
    z.strictObject({
      invalidBacklog: z.union([
        z.strictObject({ unknownGoal: z.string() }),
        z.strictObject({ emptyBlockSet: z.string() }),
        z.strictObject({ parentWithoutBlock: ParentEdge }),
        z.strictObject({ dependencyCycle: z.array(DependencyEdge) }),
      ]),
    }),
  ]),
  version: z.int(),
});
export type RejectedAt = z.infer<typeof RejectedAt>;

export const SessionBody = z.strictObject({ session: z.string() });
export type SessionBody = z.infer<typeof SessionBody>;

export const VersionedRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.unknown(), version: z.int() }),
]);
export type VersionedRead = z.infer<typeof VersionedRead>;

export const WorkingData = z.strictObject({
  idempotencyKey: z.string(),
  version: z.int(),
});
export type WorkingData = z.infer<typeof WorkingData>;
