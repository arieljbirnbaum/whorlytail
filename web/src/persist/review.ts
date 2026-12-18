import { z } from "zod";
import {
  emptyReviewPlanNotes,
  type ReviewCycleNotes,
  type ReviewPlanNotes,
} from "../domain/review.ts";

const prefix = "whorlytail.reviewNotes.";

export type ReviewStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const cycleRemarkSchema = z.strictObject({
  atMs: z.number(),
  text: z.string(),
});

const cycleNotesSchema = z.strictObject({
  outcome: z.string(),
  remarks: z.array(cycleRemarkSchema),
  finished: z.boolean(),
});

const planNotesSchema = z.strictObject({
  cycles: z.record(z.string(), cycleNotesSchema),
  goalOutcomes: z.record(z.string(), z.string()),
});

/** Browser localStorage when available; null in private mode or non-DOM hosts. */
export function browserReviewStorage(): ReviewStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadReviewPlanNotes(
  plan: string,
  storage: ReviewStorage | null,
): ReviewPlanNotes {
  if (storage === null) return emptyReviewPlanNotes();
  try {
    const raw = storage.getItem(prefix + plan);
    if (raw === null) return emptyReviewPlanNotes();
    const parsed = planNotesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return emptyReviewPlanNotes();
    return deserializePlanNotes(parsed.data);
  } catch {
    return emptyReviewPlanNotes();
  }
}

export function saveReviewPlanNotes(
  plan: string,
  notes: ReviewPlanNotes,
  storage: ReviewStorage | null,
): void {
  if (storage === null) return;
  try {
    storage.setItem(
      prefix + plan,
      JSON.stringify(serializeReviewPlanNotes(notes)),
    );
  } catch {
    /* private mode / quota */
  }
}

export function clearReviewPlanNotes(
  plan: string,
  storage: ReviewStorage | null,
): void {
  if (storage === null) return;
  try {
    storage.removeItem(prefix + plan);
  } catch {
    /* private mode */
  }
}

function serializeReviewPlanNotes(
  notes: ReviewPlanNotes,
): z.infer<typeof planNotesSchema> {
  const cycles: Record<string, z.infer<typeof cycleNotesSchema>> = {};
  for (const [cycle, row] of notes.cycles) {
    cycles[cycle] = {
      outcome: row.outcome,
      remarks: row.remarks.map((remark) => ({
        atMs: remark.atMs,
        text: remark.text,
      })),
      finished: row.finished,
    };
  }
  const goalOutcomes: Record<string, string> = {};
  for (const [goal, outcome] of notes.goalOutcomes) {
    goalOutcomes[goal] = outcome;
  }
  return { cycles, goalOutcomes };
}

function deserializePlanNotes(
  value: z.infer<typeof planNotesSchema>,
): ReviewPlanNotes {
  const cycles = new Map<string, ReviewCycleNotes>();
  for (const [cycle, row] of Object.entries(value.cycles)) {
    cycles.set(cycle, {
      outcome: row.outcome,
      remarks: row.remarks.map((remark) => ({
        atMs: remark.atMs,
        text: remark.text,
      })),
      finished: row.finished,
    });
  }
  const goalOutcomes = new Map<string, string>();
  for (const [goal, outcome] of Object.entries(value.goalOutcomes)) {
    goalOutcomes.set(goal, outcome);
  }
  return { cycles, goalOutcomes };
}
