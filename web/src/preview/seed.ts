import { type PlanTables, tablesFromSnapshot } from "../domain/planTables.ts";
import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import { fixedDateTime } from "../domain/time.ts";
import type {
  CycleInterval,
  CycleReview,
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
    laterWeek: `${STUDIO}/cycle/${numbered(106)}`,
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
    draft: `${STUDIO}/goal/${numbered(1005)}`,
    design: `${STUDIO}/goal/${numbered(1006)}`,
    build: `${STUDIO}/goal/${numbered(1007)}`,
    test: `${STUDIO}/goal/${numbered(1008)}`,
    publish: `${STUDIO}/goal/${numbered(1009)}`,
    tend: `${GARDEN}/goal/${numbered(2001)}`,
    sow: `${GARDEN}/goal/${numbered(2002)}`,
    water: `${GARDEN}/goal/${numbered(2003)}`,
    harvest: `${GARDEN}/goal/${numbered(2004)}`,
    compost: `${GARDEN}/goal/${numbered(2005)}`,
    quarter: `${ATLAS}/goal/${numbered(3001)}`,
    survey: `${ATLAS}/goal/${numbered(3002)}`,
    map: `${ATLAS}/goal/${numbered(3003)}`,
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
  contents: Pick<
    PlanSnapshot,
    "goals" | "blocks" | "parents" | "tracks" | "schedule" | "cycleReviews"
  >,
): SeededPlan {
  return {
    listing: {
      plan,
      name,
      createdAt: new Date(createdAtMs).toISOString(),
      timeZone: SEED_TIME_ZONE,
      effectiveTimeZone: SEED_TIME_ZONE,
      accent: null,
    },
    tables: tablesFromSnapshot({
      ...contents,
      dues: [],
      goalOutcomes: [],
      trackScales: [],
    }),
  };
}

function review(
  cycle: string,
  remarks: CycleReview["remarks"],
  finished: boolean,
): CycleReview {
  return { cycle, outcome: "", remarks, finished };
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
        {
          goal: goals.draft,
          title: "Prepare release",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.design,
          title: "Design backlog tray",
          description: "",
          state: "completed",
        },
        {
          goal: goals.build,
          title: "Build backlog tray",
          description: "",
          state: "inProgress",
        },
        {
          goal: goals.test,
          title: "Test backlog tray",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.publish,
          title: "Publish release notes",
          description: "",
          state: "needsAction",
        },
      ],
      parents: [
        { child: goals.design, parent: goals.draft },
        { child: goals.build, parent: goals.draft },
        { child: goals.test, parent: goals.draft },
      ],
      blocks: [
        { blocker: goals.design, blocked: goals.draft },
        { blocker: goals.build, blocked: goals.draft },
        { blocker: goals.test, blocked: goals.draft },
        { blocker: goals.design, blocked: goals.build },
        { blocker: goals.build, blocked: goals.test },
        { blocker: goals.calendar, blocked: goals.build },
        { blocker: goals.test, blocked: goals.publish },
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
            {
              cycle: cycles.laterWeek,
              interval: interval(nowMs + 2 * WEEK_MS, nowMs + 3 * WEEK_MS),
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
        { goal: goals.draft, cycle: cycles.laterWeek },
      ],
      cycleReviews: [
        review(
          cycles.thisWeek,
          [
            {
              atMs: nowMs - 3_600_000,
              text: "Calendar preview is ready for the afternoon review.",
            },
          ],
          false,
        ),
        review(
          cycles.today,
          [
            {
              atMs: nowMs - 1_800_000,
              text: "Studio focus block started after ship notes landed.",
            },
          ],
          false,
        ),
        review(cycles.yesterday, [], true),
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
        {
          goal: goals.sow,
          title: "Sow spring seeds",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.water,
          title: "Water the seedlings",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.harvest,
          title: "Harvest the vegetables",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.compost,
          title: "Turn the compost",
          description: "",
          state: "needsAction",
        },
      ],
      parents: [
        { child: goals.sow, parent: goals.tend },
        { child: goals.water, parent: goals.tend },
        { child: goals.harvest, parent: goals.tend },
      ],
      blocks: [
        { blocker: goals.sow, blocked: goals.tend },
        { blocker: goals.water, blocked: goals.tend },
        { blocker: goals.harvest, blocked: goals.tend },
        { blocker: goals.sow, blocked: goals.water },
        { blocker: goals.water, blocked: goals.harvest },
        { blocker: goals.compost, blocked: goals.sow },
      ],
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
      cycleReviews: [
        review(
          cycles.gardenWeek,
          [
            {
              atMs: nowMs - 7_200_000,
              text: "Beds watered; seedlings look even across the south row.",
            },
          ],
          false,
        ),
      ],
    }),
    seededPlan(ATLAS, "Atlas", nowMs - 40 * DAY_MS, {
      goals: [
        {
          goal: goals.quarter,
          title: "Close quarter goals",
          description: "Close Atlas quarter goals.",
          state: "needsAction",
        },
        {
          goal: goals.survey,
          title: "Survey the northern route",
          description: "",
          state: "needsAction",
        },
        {
          goal: goals.map,
          title: "Draw the northern map",
          description: "",
          state: "needsAction",
        },
      ],
      parents: [],
      blocks: [{ blocker: goals.survey, blocked: goals.map }],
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
      schedule: [
        { goal: goals.quarter, cycle: cycles.atlasNow },
        { goal: goals.survey, cycle: cycles.atlasPast },
      ],
      cycleReviews: [],
    }),
  ];
}
