import { z } from "zod";
import { sameDateTime, wireDateTimeSchema } from "./datetime.ts";

export const schedulePlacementSchema = z.strictObject({
  goal: z.string(),
  cycle: z.string(),
});

export type SchedulePlacement = z.infer<typeof schedulePlacementSchema>;

export const schedulePlacementListSchema = z
  .array(schedulePlacementSchema)
  .superRefine((placements, ctx) => {
    const seen = new Set<string>();
    for (const [index, placement] of placements.entries()) {
      if (seen.has(placement.goal)) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate schedule goal",
          path: [index, "goal"],
        });
        return;
      }
      seen.add(placement.goal);
    }
  });

export const dueRowSchema = z.strictObject({
  goal: z.string(),
  due: wireDateTimeSchema,
});

export type DueRow = z.infer<typeof dueRowSchema>;

export const dueRowListSchema = z
  .array(dueRowSchema)
  .superRefine((dues, ctx) => {
    const seen = new Set<string>();
    for (const [index, row] of dues.entries()) {
      if (seen.has(row.goal)) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate due goal",
          path: [index, "goal"],
        });
        return;
      }
      seen.add(row.goal);
    }
  });

export function samePlacement(
  left: SchedulePlacement,
  right: SchedulePlacement,
): boolean {
  return left.goal === right.goal && left.cycle === right.cycle;
}

export function sameDueRow(left: DueRow, right: DueRow): boolean {
  return left.goal === right.goal && sameDateTime(left.due, right.due);
}

export function setSchedulePlacement(
  schedule: readonly SchedulePlacement[],
  placement: SchedulePlacement,
): readonly SchedulePlacement[] {
  const existing = schedule.find((row) => row.goal === placement.goal);
  if (existing !== undefined && samePlacement(existing, placement))
    return schedule;
  const without = schedule.filter((row) => row.goal !== placement.goal);
  return [...without, placement].sort(comparePlacements);
}

export function unsetSchedulePlacement(
  schedule: readonly SchedulePlacement[],
  goal: string,
): readonly SchedulePlacement[] {
  const next = schedule.filter((row) => row.goal !== goal);
  return next.length === schedule.length ? schedule : next;
}

export function clearScheduleForCycle(
  schedule: readonly SchedulePlacement[],
  cycle: string,
): readonly SchedulePlacement[] {
  const next = schedule.filter((row) => row.cycle !== cycle);
  return next.length === schedule.length ? schedule : next;
}

export function clearScheduleForGoal(
  schedule: readonly SchedulePlacement[],
  goal: string,
): readonly SchedulePlacement[] {
  return unsetSchedulePlacement(schedule, goal);
}

export function setDueRow(
  dues: readonly DueRow[],
  goal: string,
  due: DueRow["due"],
): readonly DueRow[] {
  const row: DueRow = { goal, due };
  const existing = dues.find((item) => item.goal === goal);
  if (existing !== undefined && sameDueRow(existing, row)) return dues;
  const without = dues.filter((item) => item.goal !== goal);
  return [...without, row].sort(compareDues);
}

export function unsetDueRow(
  dues: readonly DueRow[],
  goal: string,
): readonly DueRow[] {
  const next = dues.filter((row) => row.goal !== goal);
  return next.length === dues.length ? dues : next;
}

export function clearDueForGoal(
  dues: readonly DueRow[],
  goal: string,
): readonly DueRow[] {
  return unsetDueRow(dues, goal);
}

export function mergePlacements(
  previous: readonly SchedulePlacement[],
  incoming: readonly SchedulePlacement[],
): readonly SchedulePlacement[] {
  return incoming.map((placement) => {
    const existing = previous.find((item) => samePlacement(item, placement));
    return existing ?? placement;
  });
}

export function mergeDueRows(
  previous: readonly DueRow[],
  incoming: readonly DueRow[],
): readonly DueRow[] {
  return incoming.map((row) => {
    const existing = previous.find((item) => sameDueRow(item, row));
    return existing ?? row;
  });
}

function comparePlacements(
  left: SchedulePlacement,
  right: SchedulePlacement,
): number {
  return (
    left.goal.localeCompare(right.goal) || left.cycle.localeCompare(right.cycle)
  );
}

function compareDues(left: DueRow, right: DueRow): number {
  return left.goal.localeCompare(right.goal);
}
