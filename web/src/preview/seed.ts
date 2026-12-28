import { type PlanTables, tablesFromSnapshot } from "../domain/planTables.ts";
import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import { fixedDateTime } from "../domain/time.ts";
import type {
  CycleInterval,
  PlanListing,
  PlanSnapshot,
} from "../domain/types.ts";

export const SEED_USERNAME = "preview";
export const SEED_TIME_ZONE = "Europe/Berlin";
/** Public sample values: they open nothing but the simulated server. */
export const SEED_PASSWORD = "sample-password";
export const SEED_INVITE = "sample-invite";
export const SEED_EMAIL = "preview@whorlytail.test";
export const SEED_SERVER_NAME = "whorlytail.test";

const STUDIO =
  "whorlytail://preview@whorlytail.test/plan/00000000-0000-4000-8000-000000000001";
const GARDEN =
  "whorlytail://preview@whorlytail.test/plan/00000000-0000-4000-8000-000000000002";
const ATLAS =
  "whorlytail://preview@whorlytail.test/plan/00000000-0000-4000-8000-000000000003";

function numbered(serial: number): string {
  return `00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`;
}

export const SEED = {
  plans: { studio: STUDIO, garden: GARDEN, atlas: ATLAS },
  tracks: {
    studioWeek: `${STUDIO}/track/${numbered(11)}`,
    studioDay: `${STUDIO}/track/${numbered(12)}`,
    gardenMonth: `${GARDEN}/track/${numbered(21)}`,
    gardenWeek: `${GARDEN}/track/${numbered(22)}`,
    atlasQuarter: `${ATLAS}/track/${numbered(31)}`,
  },
  cycles: {
    yesterday: `${STUDIO}/cycle/${numbered(101)}`,
    today: `${STUDIO}/cycle/${numbered(102)}`,
    tomorrow: `${STUDIO}/cycle/${numbered(103)}`,
    lastWeek: `${STUDIO}/cycle/${numbered(104)}`,
    thisWeek: `${STUDIO}/cycle/${numbered(105)}`,
    gardenWeek: `${GARDEN}/cycle/${numbered(201)}`,
    gardenMonth: `${GARDEN}/cycle/${numbered(202)}`,
    atlasPast: `${ATLAS}/cycle/${numbered(301)}`,
    atlasNow: `${ATLAS}/cycle/${numbered(302)}`,
  },
  goals: {
    notes: `${STUDIO}/goal/${numbered(1001)}`,
    focus: `${STUDIO}/goal/${numbered(1002)}`,
    review: `${STUDIO}/goal/${numbered(1003)}`,
    calendar: `${STUDIO}/goal/${numbered(1004)}`,
    tend: `${GARDEN}/goal/${numbered(2001)}`,
    quarter: `${ATLAS}/goal/${numbered(3001)}`,
  },
};

export type SeededPlan = {
  readonly listing: PlanListing;
  readonly tables: PlanTables;
};

function interval(startMs: number, endMs: number): CycleInterval {
  return {
    startTime: fixedDateTime(startMs, SEED_TIME_ZONE),
    endTime: fixedDateTime(endMs, SEED_TIME_ZONE),
  };
}

function seededPlan(
  plan: string,
  name: string,
  createdAtMs: number,
  contents: Pick<PlanSnapshot, "goals" | "blocks" | "tracks" | "schedule">,
): SeededPlan {
  return {
    listing: {
      plan,
      name,
      createdAt: new Date(createdAtMs).toISOString(),
      timeZone: SEED_TIME_ZONE,
      effectiveTimeZone: SEED_TIME_ZONE,
    },
    tables: tablesFromSnapshot({
      ...contents,
      parents: [],
      dues: [],
      cycleReviews: [],
      goalOutcomes: [],
    }),
  };
}

export function seededPlans(nowMs: number): readonly SeededPlan[] {
  const { tracks, cycles, goals } = SEED;
  return [
    seededPlan(STUDIO, "Studio", nowMs - 90 * DAY_MS, {
      goals: [
        {
          goal: goals.notes,
          title: "Write ship notes",
          description: "Capture yesterday's ship notes.",
          state: "completed",
        },
        {
          goal: goals.focus,
          title: "Hold studio focus",
          description: "Keep the studio day on the calendar.",
          state: "inProgress",
        },
        {
          goal: goals.review,
          title: "Run review pass",
          description: "Review tomorrow's cycle.",
          state: "needsAction",
        },
        {
          goal: goals.calendar,
          title: "Land calendar preview",
          description: "Ship the calendar preview.",
          state: "inProgress",
        },
      ],
      blocks: [
        { blocker: goals.notes, blocked: goals.focus },
        { blocker: goals.focus, blocked: goals.review },
        { blocker: goals.focus, blocked: goals.calendar },
      ],
      tracks: [
        {
          track: tracks.studioWeek,
          cycles: [
            {
              cycle: cycles.lastWeek,
              interval: interval(nowMs - WEEK_MS, nowMs),
            },
            {
              cycle: cycles.thisWeek,
              interval: interval(nowMs, nowMs + WEEK_MS),
            },
          ],
        },
        {
          track: tracks.studioDay,
          cycles: [
            {
              cycle: cycles.yesterday,
              interval: interval(nowMs - DAY_MS, nowMs),
            },
            { cycle: cycles.today, interval: interval(nowMs, nowMs + DAY_MS) },
            {
              cycle: cycles.tomorrow,
              interval: interval(nowMs + DAY_MS, nowMs + 2 * DAY_MS),
            },
          ],
        },
      ],
      schedule: [
        { goal: goals.notes, cycle: cycles.yesterday },
        { goal: goals.focus, cycle: cycles.today },
        { goal: goals.review, cycle: cycles.tomorrow },
        { goal: goals.calendar, cycle: cycles.thisWeek },
      ],
    }),
    seededPlan(GARDEN, "Garden", nowMs - 60 * DAY_MS, {
      goals: [
        {
          goal: goals.tend,
          title: "Tend the beds",
          description: "Garden tending this week.",
          state: "needsAction",
        },
      ],
      blocks: [],
      tracks: [
        {
          track: tracks.gardenMonth,
          cycles: [
            {
              cycle: cycles.gardenMonth,
              interval: interval(
                nowMs - 10 * DAY_MS,
                nowMs + MONTH_MS - 10 * DAY_MS,
              ),
            },
          ],
        },
        {
          track: tracks.gardenWeek,
          cycles: [
            {
              cycle: cycles.gardenWeek,
              interval: interval(nowMs - 2 * DAY_MS, nowMs + 5 * DAY_MS),
            },
          ],
        },
      ],
      schedule: [{ goal: goals.tend, cycle: cycles.gardenWeek }],
    }),
    seededPlan(ATLAS, "Atlas", nowMs - 40 * DAY_MS, {
      goals: [
        {
          goal: goals.quarter,
          title: "Close quarter goals",
          description: "Close Atlas quarter goals.",
          state: "needsAction",
        },
      ],
      blocks: [],
      tracks: [
        {
          track: tracks.atlasQuarter,
          cycles: [
            {
              cycle: cycles.atlasPast,
              interval: interval(nowMs - QUARTER_MS, nowMs - 7 * DAY_MS),
            },
            {
              cycle: cycles.atlasNow,
              interval: interval(
                nowMs - 7 * DAY_MS,
                nowMs + QUARTER_MS - 7 * DAY_MS,
              ),
            },
          ],
        },
      ],
      schedule: [{ goal: goals.quarter, cycle: cycles.atlasNow }],
    }),
  ];
}
