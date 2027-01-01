import type { CycleId, PlanId } from "../domain/ids.ts";
import type { PlanTables } from "../domain/planTables.ts";
import { scaleLabel } from "../domain/scale.ts";
import { instantMs } from "../domain/time.ts";
import type { CycleRow } from "../domain/types.ts";
import { planChange } from "../domain/undo.ts";
import { scaledTracks } from "../domain/workspace.ts";
import type { CycleRemark } from "../protocol/schema.generated.ts";
import type { Contents } from "../replica/optimistic.ts";
import { tablesOf } from "../replica/optimistic.ts";
import type { WorkspaceChange } from "../replica/replica.ts";

export type CycleLogChoice = {
  readonly key: string;
  readonly plan: PlanId;
  readonly cycle: CycleId;
  readonly title: string;
  readonly startMs: number;
  readonly endMs: number;
};

export type CycleLogEntry = {
  readonly plan: PlanId;
  readonly cycle: CycleId;
  readonly remark: CycleRemark;
};

export function cycleLogKey(plan: PlanId, cycle: CycleId): string {
  return `${plan}\u0000${cycle}`;
}

function cycleDate(cycle: CycleRow): string {
  return new Date(instantMs(cycle.interval.startTime)).toLocaleDateString(
    "en-GB",
    { day: "numeric", month: "short" },
  );
}

function cycleTitle(
  planName: string,
  scaleName: string,
  cycle: CycleRow,
): string {
  return `${planName} · ${scaleName} · ${cycleDate(cycle)}`;
}

export function cycleChoices(contents: Contents): readonly CycleLogChoice[] {
  const choices: CycleLogChoice[] = [];
  for (const [plan, tables] of Object.entries(contents.tables)) {
    const planName = contents.plans[plan]?.name ?? plan;
    const scales = new Map(
      scaledTracks(tables).map((track) => [track.track, track.scale]),
    );
    for (const cycle of Object.values(tables.cycles)) {
      const scale = scales.get(cycle.track);
      const scaleName = scale === undefined ? "Track" : scaleLabel(scale);
      choices.push({
        key: cycleLogKey(plan, cycle.cycle),
        plan,
        cycle: cycle.cycle,
        title: cycleTitle(planName, scaleName, cycle),
        startMs: instantMs(cycle.interval.startTime),
        endMs: instantMs(cycle.interval.endTime),
      });
    }
  }
  return choices.toSorted((left, right) => left.startMs - right.startMs);
}

export function sameCycleChoice(
  left: CycleLogChoice,
  right: CycleLogChoice,
): boolean {
  return left.plan === right.plan && left.cycle === right.cycle;
}

export function activeCycle(
  contents: Contents,
  nowMs: number,
): CycleLogChoice | null {
  const choices = cycleChoices(contents);
  const current = choices.filter(
    (choice) => choice.startMs <= nowMs && nowMs < choice.endMs,
  );
  const first = current[0];
  if (first === undefined) {
    return choices.at(-1) ?? null;
  }
  return current.reduce((finest, choice) =>
    choice.endMs - choice.startMs < finest.endMs - finest.startMs
      ? choice
      : finest,
  );
}

export function remarksOn(
  tables: PlanTables,
  cycle: CycleId,
): readonly CycleRemark[] {
  return tables.cycleReviews[cycle]?.remarks ?? [];
}

export function allRemarks(contents: Contents): readonly CycleLogEntry[] {
  const entries: CycleLogEntry[] = [];
  for (const [plan, tables] of Object.entries(contents.tables)) {
    for (const review of Object.values(tables.cycleReviews)) {
      for (const remark of review.remarks) {
        entries.push({ plan, cycle: review.cycle, remark });
      }
    }
  }
  return entries.toSorted(
    (left, right) => right.remark.atMs - left.remark.atMs,
  );
}

export function remarkCount(contents: Contents): number {
  return allRemarks(contents).length;
}

export function appendRemarkChange(
  plan: PlanId,
  cycle: CycleId,
  remark: CycleRemark,
): WorkspaceChange {
  return planChange(plan, [{ command: "appendCycleRemark", cycle, remark }]);
}

export function removeRemarkChange(
  plan: PlanId,
  cycle: CycleId,
  remark: CycleRemark,
): WorkspaceChange {
  return planChange(plan, [{ command: "removeCycleRemark", cycle, remark }]);
}

export function remarksForChoice(
  contents: Contents,
  choice: CycleLogChoice,
): readonly CycleRemark[] {
  return remarksOn(tablesOf(contents, choice.plan), choice.cycle);
}
