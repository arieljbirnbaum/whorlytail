// Generated from wire/schema by scripts/generate-protocol.mjs. Do not edit.
import { z } from "zod";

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

export const DateTime = z.union([
  z.strictObject({
    fixed: z.strictObject({
      instant: z
        .string()
        .regex(
          /^(?:\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-8]))|(?:\d\d(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29)T(?:(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?|24:00:00)Z$/,
        ),
      timeZone: z.string(),
    }),
  }),
  z.strictObject({
    wall: z.strictObject({
      local: z
        .string()
        .regex(
          /^(?:\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-8]))|(?:\d\d(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29)T(?:(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?|24:00:00)$/,
        ),
      timeZone: z.string(),
    }),
  }),
]);
export type DateTime = z.infer<typeof DateTime>;

export const CycleInterval = z.strictObject({
  endTime: DateTime,
  startTime: DateTime,
});
export type CycleInterval = z.infer<typeof CycleInterval>;

export const TrackScale = z.enum(["day", "week", "month", "quarter", "year"]);
export type TrackScale = z.infer<typeof TrackScale>;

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
    command: z.literal("setTrackScale"),
    scale: TrackScale,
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
  z.strictObject({ command: z.literal("unsetTrackScale"), track: z.string() }),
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
    command: z.literal("setTrackScale"),
    scale: TrackScale,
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
  z.strictObject({ command: z.literal("unsetTrackScale"), track: z.string() }),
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
    command: z.literal("bulk"),
    commands: z.array(BacklogStep),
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
export type BacklogCommand = z.infer<typeof BacklogCommand>;

export const BacklogCommandEnvelope = z.discriminatedUnion("command", [
  z.strictObject({
    command: z.literal("removeGoal"),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("unsetSchedule"),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("removeCycle"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("removeTrack"),
    idempotencyKey: z.string(),
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("removeDependencyEdge"),
    edge: DependencyEdge,
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setCycleOutcome"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    outcome: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    child: z.string(),
    command: z.literal("setParent"),
    idempotencyKey: z.string(),
    parent: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setState"),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    state: z.enum(["needsAction", "inProgress", "completed", "cancelled"]),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("addCycle"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    interval: CycleInterval,
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setTrackScale"),
    idempotencyKey: z.string(),
    plan: z.string(),
    scale: TrackScale,
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("moveTrack"),
    idempotencyKey: z.string(),
    index: z.int(),
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("unsetDue"),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("moveCycle"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setGoalOutcome"),
    goal: z.string(),
    idempotencyKey: z.string(),
    outcome: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("unfinishCycle"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("addTrack"),
    idempotencyKey: z.string(),
    index: z.int(),
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("unsetParent"),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("unsetTrackScale"),
    idempotencyKey: z.string(),
    plan: z.string(),
    track: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("addDependencyEdge"),
    edge: DependencyEdge,
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("appendCycleRemark"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    remark: CycleRemark,
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setDue"),
    due: DateTime,
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setGoal"),
    description: z.string(),
    goal: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    title: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("removeCycleRemark"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    remark: CycleRemark,
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("bulk"),
    commands: z.array(BacklogStep),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setCycleInterval"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    interval: CycleInterval,
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setSchedule"),
    idempotencyKey: z.string(),
    placement: SchedulePlacement,
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("finishCycle"),
    cycle: z.string(),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
]);
export type BacklogCommandEnvelope = z.infer<typeof BacklogCommandEnvelope>;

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

export const BlocksRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(DependencyEdge), version: z.int() }),
]);
export type BlocksRead = z.infer<typeof BlocksRead>;

export const EmptyObject = z.strictObject({});
export type EmptyObject = z.infer<typeof EmptyObject>;

export const PlanAccent = z.enum([
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
]);
export type PlanAccent = z.infer<typeof PlanAccent>;

export const PlanCommandEnvelope = z.discriminatedUnion("command", [
  z.strictObject({
    command: z.literal("clearPlanTimeZone"),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("deletePlan"),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    accent: PlanAccent,
    command: z.literal("setPlanAccent"),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("createPlan"),
    idempotencyKey: z.string(),
    name: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("clearPlanAccent"),
    idempotencyKey: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("renamePlan"),
    idempotencyKey: z.string(),
    name: z.string(),
    plan: z.string(),
    version: z.int(),
  }),
  z.strictObject({
    command: z.literal("setPlanTimeZone"),
    idempotencyKey: z.string(),
    plan: z.string(),
    timeZone: z.string(),
    version: z.int(),
  }),
]);
export type PlanCommandEnvelope = z.infer<typeof PlanCommandEnvelope>;

export const ProfileCommandEnvelope = z.discriminatedUnion("command", [
  z.strictObject({
    command: z.literal("setTimeZone"),
    idempotencyKey: z.string(),
    timeZone: z.string(),
    version: z.int(),
  }),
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
export type ProfileCommandEnvelope = z.infer<typeof ProfileCommandEnvelope>;

export const CommandRequest = z.union([
  z.strictObject({ account: AccountCommand }),
  z.strictObject({ logOut: EmptyObject }),
  z.strictObject({ plans: PlanCommandEnvelope }),
  z.strictObject({ profile: ProfileCommandEnvelope }),
  z.strictObject({ plan: BacklogCommandEnvelope }),
]);
export type CommandRequest = z.infer<typeof CommandRequest>;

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

export const DuesRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(DueRow), version: z.int() }),
]);
export type DuesRead = z.infer<typeof DuesRead>;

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

export const GoalsRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(Goal), version: z.int() }),
]);
export type GoalsRead = z.infer<typeof GoalsRead>;

export const ParentsRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(ParentEdge), version: z.int() }),
]);
export type ParentsRead = z.infer<typeof ParentsRead>;

export const PlanCommand = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("clearPlanTimeZone"), plan: z.string() }),
  z.strictObject({ command: z.literal("deletePlan"), plan: z.string() }),
  z.strictObject({
    accent: PlanAccent,
    command: z.literal("setPlanAccent"),
    plan: z.string(),
  }),
  z.strictObject({
    command: z.literal("createPlan"),
    name: z.string(),
    plan: z.string(),
  }),
  z.strictObject({ command: z.literal("clearPlanAccent"), plan: z.string() }),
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
  accent: z.union([z.null(), PlanAccent]),
  createdAt: z.string(),
  effectiveTimeZone: z.string(),
  name: z.string(),
  plan: z.string(),
  timeZone: z.union([z.null(), z.string()]),
});
export type PlanListing = z.infer<typeof PlanListing>;

export const PlanListRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(PlanListing), version: z.int() }),
]);
export type PlanListRead = z.infer<typeof PlanListRead>;

export const PlanQuery = z.strictObject({ query: z.literal("listPlans") });
export type PlanQuery = z.infer<typeof PlanQuery>;

export const PlanQueryEnvelope = z.strictObject({
  query: z.literal("listPlans"),
  version: z.int().optional(),
});
export type PlanQueryEnvelope = z.infer<typeof PlanQueryEnvelope>;

export const PlanRouting = z.strictObject({ plan: z.string() });
export type PlanRouting = z.infer<typeof PlanRouting>;

export const TrackScaleRow = z.strictObject({
  scale: TrackScale,
  track: z.string(),
});
export type TrackScaleRow = z.infer<typeof TrackScaleRow>;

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
  trackScales: z.array(TrackScaleRow),
  tracks: z.array(TrackRow),
});
export type PlanSnapshot = z.infer<typeof PlanSnapshot>;

export const PlanSnapshotRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: PlanSnapshot, version: z.int() }),
]);
export type PlanSnapshotRead = z.infer<typeof PlanSnapshotRead>;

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

export const ProfileRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: Profile, version: z.int() }),
]);
export type ProfileRead = z.infer<typeof ProfileRead>;

export const QueryRequest = z.union([
  z.strictObject({ plans: PlanQueryEnvelope }),
  z.strictObject({ profile: ProfileQueryEnvelope }),
  z.strictObject({ plan: BacklogQueryEnvelope }),
]);
export type QueryRequest = z.infer<typeof QueryRequest>;

export const Rejected = z.strictObject({
  rejected: z.union([
    z.literal("currentPasswordWrong"),
    z.literal("emailAddressTaken"),
    z.literal("emailMalformed"),
    z.literal("emailTokenInvalid"),
    z.literal("emailTooLong"),
    z.literal("invalidCredentials"),
    z.literal("inviteInvalid"),
    z.literal("passwordTooLong"),
    z.literal("passwordTooShort"),
    z.literal("planIdTaken"),
    z.literal("resetTokenInvalid"),
    z.literal("timeZoneInvalid"),
    z.literal("unknownPlan"),
    z.literal("usernameInvalid"),
    z.literal("usernameTaken"),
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
    z.literal("currentPasswordWrong"),
    z.literal("emailAddressTaken"),
    z.literal("emailMalformed"),
    z.literal("emailTokenInvalid"),
    z.literal("emailTooLong"),
    z.literal("invalidCredentials"),
    z.literal("inviteInvalid"),
    z.literal("passwordTooLong"),
    z.literal("passwordTooShort"),
    z.literal("planIdTaken"),
    z.literal("resetTokenInvalid"),
    z.literal("timeZoneInvalid"),
    z.literal("unknownPlan"),
    z.literal("usernameInvalid"),
    z.literal("usernameTaken"),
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

export const RejectionName = z.enum([
  "currentPasswordWrong",
  "emailAddressTaken",
  "emailMalformed",
  "emailTokenInvalid",
  "emailTooLong",
  "invalidCredentials",
  "inviteInvalid",
  "passwordTooLong",
  "passwordTooShort",
  "planIdTaken",
  "resetTokenInvalid",
  "timeZoneInvalid",
  "unknownPlan",
  "usernameInvalid",
  "usernameTaken",
]);
export type RejectionName = z.infer<typeof RejectionName>;

export const ScheduleRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(SchedulePlacement), version: z.int() }),
]);
export type ScheduleRead = z.infer<typeof ScheduleRead>;

export const SessionBody = z.strictObject({ session: z.string() });
export type SessionBody = z.infer<typeof SessionBody>;

export const TracksRead = z.union([
  z.strictObject({ unmodified: z.null(), version: z.int() }),
  z.strictObject({ result: z.array(TrackRow), version: z.int() }),
]);
export type TracksRead = z.infer<typeof TracksRead>;

export const WorkingData = z.strictObject({
  idempotencyKey: z.string(),
  version: z.int(),
});
export type WorkingData = z.infer<typeof WorkingData>;
