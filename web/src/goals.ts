import { match } from "ts-pattern";
import { z } from "zod";

export const goalStates = [
  "needsAction",
  "inProgress",
  "completed",
  "cancelled",
] as const;

export const goalStateSchema = z.enum(goalStates);

export type GoalState = z.infer<typeof goalStateSchema>;

export function isGoalState(value: unknown): value is GoalState {
  return goalStateSchema.safeParse(value).success;
}

export const goalRecordSchema = z.strictObject({
  id: z.string(),
  state: goalStateSchema,
  title: z.string(),
  description: z.string(),
});

export type GoalRecord = z.infer<typeof goalRecordSchema>;

export type BacklogCommand =
  | {
      readonly kind: "setGoal";
      readonly idempotencyKey: string;
      readonly goal: string;
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "setState";
      readonly idempotencyKey: string;
      readonly goal: string;
      readonly state: GoalState;
    }
  | {
      readonly kind: "removeGoal";
      readonly idempotencyKey: string;
      readonly goal: string;
    };

export interface BacklogModel {
  readonly version: number;
  readonly confirmed: ReadonlyMap<string, GoalRecord>;
  readonly pending: readonly BacklogCommand[];
}

export function sameGoal(left: GoalRecord, right: GoalRecord): boolean {
  return (
    left.id === right.id &&
    left.state === right.state &&
    left.title === right.title &&
    left.description === right.description
  );
}

export function emptyBacklog(): BacklogModel {
  return { version: 0, confirmed: new Map(), pending: [] };
}

export function mergeGoalRecords(
  previous: ReadonlyMap<string, GoalRecord>,
  incoming: ReadonlyMap<string, GoalRecord>,
): Map<string, GoalRecord> {
  const next = new Map<string, GoalRecord>();
  for (const [id, record] of incoming) {
    const existing = previous.get(id);
    if (existing !== undefined && sameGoal(existing, record))
      next.set(id, existing);
    else next.set(id, record);
  }
  return next;
}

export function applyBacklogCommand(
  goals: ReadonlyMap<string, GoalRecord>,
  command: BacklogCommand,
): ReadonlyMap<string, GoalRecord> {
  return match(command)
    .with({ kind: "setGoal" }, (setGoal) => applySetGoal(goals, setGoal))
    .with({ kind: "setState" }, (setState) => applySetState(goals, setState))
    .with({ kind: "removeGoal" }, (remove) =>
      applyRemoveGoal(goals, remove.goal),
    )
    .exhaustive();
}

export function overlayGoals(
  confirmed: ReadonlyMap<string, GoalRecord>,
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  let goals = confirmed;
  for (const command of pending) goals = applyBacklogCommand(goals, command);
  return goals;
}

export function dropPendingHead(model: BacklogModel): BacklogModel {
  return {
    version: model.version,
    confirmed: model.confirmed,
    pending: model.pending.slice(1),
  };
}

export function takeBacklog(
  model: BacklogModel,
  version: number,
): BacklogModel {
  const command = model.pending[0];
  if (command === undefined)
    return { version, confirmed: model.confirmed, pending: model.pending };
  return {
    version,
    confirmed: applyBacklogCommand(model.confirmed, command),
    pending: model.pending.slice(1),
  };
}

export function replaceBacklog(
  model: BacklogModel,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
): BacklogModel {
  return {
    version,
    confirmed: mergeGoalRecords(model.confirmed, goals),
    pending: model.pending,
  };
}

function applySetGoal(
  goals: ReadonlyMap<string, GoalRecord>,
  command: Extract<BacklogCommand, { kind: "setGoal" }>,
): ReadonlyMap<string, GoalRecord> {
  const existing = goals.get(command.goal);
  const nextRecord: GoalRecord = {
    id: command.goal,
    title: command.title,
    description: command.description,
    state: existing === undefined ? "needsAction" : existing.state,
  };
  if (existing !== undefined && sameGoal(existing, nextRecord)) return goals;
  const next = new Map(goals);
  next.set(command.goal, nextRecord);
  return next;
}

function applySetState(
  goals: ReadonlyMap<string, GoalRecord>,
  command: Extract<BacklogCommand, { kind: "setState" }>,
): ReadonlyMap<string, GoalRecord> {
  const existing = goals.get(command.goal);
  if (existing === undefined) return goals;
  if (existing.state === command.state) return goals;
  const next = new Map(goals);
  next.set(command.goal, {
    id: existing.id,
    title: existing.title,
    description: existing.description,
    state: command.state,
  });
  return next;
}

function applyRemoveGoal(
  goals: ReadonlyMap<string, GoalRecord>,
  goal: string,
): ReadonlyMap<string, GoalRecord> {
  if (!goals.has(goal)) return goals;
  const next = new Map(goals);
  next.delete(goal);
  return next;
}
