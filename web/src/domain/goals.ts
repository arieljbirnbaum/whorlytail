import { z } from "zod";

export const goalStates = [
  "needsAction",
  "inProgress",
  "completed",
  "cancelled",
] as const;

export const goalStateSchema = z.enum(goalStates);

export type GoalState = z.infer<typeof goalStateSchema>;

export type GoalStateMap = ReadonlyMap<string, GoalState>;

export function isGoalState(value: unknown): value is GoalState {
  return goalStateSchema.safeParse(value).success;
}

export function isFinished(state: GoalState): boolean {
  return state === "completed" || state === "cancelled";
}

export const goalRecordSchema = z.strictObject({
  id: z.string(),
  state: goalStateSchema,
  title: z.string(),
  description: z.string(),
});

export type GoalRecord = z.infer<typeof goalRecordSchema>;

export function sameGoal(left: GoalRecord, right: GoalRecord): boolean {
  return (
    left.id === right.id &&
    left.state === right.state &&
    left.title === right.title &&
    left.description === right.description
  );
}

export function applySetGoal(
  goals: ReadonlyMap<string, GoalRecord>,
  input: {
    readonly goal: string;
    readonly title: string;
    readonly description: string;
  },
): ReadonlyMap<string, GoalRecord> {
  const existing = goals.get(input.goal);
  const nextRecord: GoalRecord = {
    id: input.goal,
    title: input.title,
    description: input.description,
    state: existing === undefined ? "needsAction" : existing.state,
  };
  if (existing !== undefined && sameGoal(existing, nextRecord)) return goals;
  const next = new Map(goals);
  next.set(input.goal, nextRecord);
  return next;
}

export function applySetState(
  goals: ReadonlyMap<string, GoalRecord>,
  input: { readonly goal: string; readonly state: GoalState },
): ReadonlyMap<string, GoalRecord> {
  const existing = goals.get(input.goal);
  if (existing === undefined) return goals;
  if (existing.state === input.state) return goals;
  const next = new Map(goals);
  next.set(input.goal, {
    id: existing.id,
    title: existing.title,
    description: existing.description,
    state: input.state,
  });
  return next;
}

export function applyRemoveGoal(
  goals: ReadonlyMap<string, GoalRecord>,
  goal: string,
): ReadonlyMap<string, GoalRecord> {
  if (!goals.has(goal)) return goals;
  const next = new Map(goals);
  next.delete(goal);
  return next;
}
