import { Temporal } from "temporal-polyfill";
import { describe, expect, it } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  durationMs,
  durationText,
  freeInterval,
  namedTracks,
  propagateInterval,
  removeTrackSteps,
} from "../../src/domain/cycleEditing.ts";
import {
  canDepend,
  dependencyCandidates,
  goalLinks,
  parentCandidates,
  reparentSteps,
  unlinkParentSteps,
} from "../../src/domain/goalLinks.ts";
import {
  EMPTY_PLAN_TABLES,
  type PlanTables,
} from "../../src/domain/planTables.ts";
import { DAY_MS } from "../../src/domain/scale.ts";
import { instantMs } from "../../src/domain/time.ts";
import type { BacklogStep } from "../../src/domain/types.ts";
import {
  inversePlanChanges,
  stepsCommand,
  transitionSteps,
} from "../../src/domain/undo.ts";
import {
  clockShortcuts,
  dateTimeOf,
  HOUR_MS,
  monthDays,
  periodStart,
  readClock,
  wallClockOf,
} from "../../src/domain/wallClock.ts";
import { SEED, SEED_TIME_ZONE, seededPlans } from "../../src/preview/seed.ts";
import { applyChange, type Contents } from "../../src/replica/optimistic.ts";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const [studio] = seededPlans(NOW);
if (studio === undefined) {
  throw new Error("no seed");
}
const tables = studio.tables;
const { goals, cycles, tracks } = SEED;

function applied(from: PlanTables, steps: readonly BacklogStep[]): PlanTables {
  const result = applyBacklogCommand(from, stepsCommand(steps));
  if (result.kind === "rejected") {
    throw new Error(JSON.stringify(result.rejection));
  }
  return result.tables;
}

function clock(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
) {
  return Temporal.PlainDateTime.from({ year, month, day, hour, minute });
}

describe("wall clock", () => {
  it("reads an ordinary time once and stores it as a wall time", () => {
    const time = clock(2026, 12, 29, 9, 30);
    expect(readClock(time, SEED_TIME_ZONE).kind).toBe("single");
    expect(dateTimeOf(time, SEED_TIME_ZONE, null)).toEqual({
      wall: { local: "2026-12-29T09:30:00", timeZone: SEED_TIME_ZONE },
    });
  });

  it("offers both instances of a repeated time", () => {
    const time = clock(2026, 10, 25, 2, 30);
    const reading = readClock(time, SEED_TIME_ZONE);
    if (reading.kind !== "repeated") {
      throw new Error(reading.kind);
    }
    expect(reading.later.instantMs - reading.earlier.instantMs).toBe(HOUR_MS);
    expect(reading.earlier.offset).toBe("UTC+2");
    expect(reading.later.offset).toBe("UTC+1");
    expect(dateTimeOf(time, SEED_TIME_ZONE, "later")).toEqual({
      fixed: { instant: "2026-10-25T01:30:00.000Z", timeZone: SEED_TIME_ZONE },
    });
  });

  it("offers the times around a skipped one", () => {
    const time = clock(2026, 3, 29, 2, 30);
    const reading = readClock(time, SEED_TIME_ZONE);
    if (reading.kind !== "skipped") {
      throw new Error(reading.kind);
    }
    expect(reading.earlier.shown.hour).toBe(1);
    expect(reading.later.shown.hour).toBe(3);
    expect(wallClockOf(dateTimeOf(time, SEED_TIME_ZONE, null)).hour).toBe(3);
  });

  it("lays out a month from Monday", () => {
    const days = monthDays(2026, 10);
    expect(days[0]?.toPlainDate().toString()).toBe("2026-09-28");
    expect(days.length % 7).toBe(0);
  });

  it("gives shortcuts for each scale", () => {
    const now = clock(2026, 12, 29, 13, 10);
    expect(periodStart(now, "week").toString()).toBe("2026-12-28T00:00:00");
    expect(periodStart(now, "quarter").toString()).toBe("2026-10-01T00:00:00");
    expect(clockShortcuts(now, "day").map(({ label }) => label)).toEqual([
      "Now",
      "Next hour",
      "Tomorrow",
    ]);
    expect(clockShortcuts(now, "day")[0]?.clock.toString()).toBe(
      "2026-12-29T13:10:00",
    );
    expect(clockShortcuts(now, "day")[1]?.clock.toString()).toBe(
      "2026-12-29T14:00:00",
    );
    expect(clockShortcuts(now, "month")[1]?.clock.toString()).toBe(
      "2027-01-01T00:00:00",
    );
  });
});

describe("cycle intervals", () => {
  const interval = tables.cycles[cycles.today]?.interval;
  if (interval === undefined) {
    throw new Error("no cycle");
  }

  it("moves the end with the start", () => {
    const value = dateTimeOf(clock(2027, 1, 10, 8, 0), SEED_TIME_ZONE, null);
    const next = propagateInterval(interval, { field: "start", value });
    if (next === null) {
      throw new Error("start propagation refused");
    }
    expect(next.moved).toBe("end");
    expect(durationMs(next.interval)).toBe(durationMs(interval));
  });

  it("changes the duration with the end", () => {
    const value = dateTimeOf(clock(2027, 1, 10, 8, 0), SEED_TIME_ZONE, null);
    const next = propagateInterval(interval, { field: "end", value });
    if (next === null) {
      throw new Error("end propagation refused");
    }
    expect(next.moved).toBe("duration");
    expect(next.interval.startTime).toBe(interval.startTime);
  });

  it("moves the end with the duration", () => {
    const next = propagateInterval(interval, {
      field: "duration",
      amount: { count: 2, unit: "day" },
      anchor: "start",
    });
    if (next === null) {
      throw new Error("duration propagation refused");
    }
    expect(next.moved).toBe("end");
    expect(durationMs(next.interval)).toBe(2 * DAY_MS);
  });

  it("refuses a duration that falls outside the calendar", () => {
    expect(
      propagateInterval(interval, {
        field: "duration",
        amount: { count: 10_000_000, unit: "month" },
        anchor: "start",
      }),
    ).toBeNull();
  });

  it("reads and writes durations", () => {
    expect(durationText(DAY_MS + 2 * HOUR_MS)).toBe("1 day 2h");
  });

  it("finds a free slot after the cycles in the way", () => {
    const free = freeInterval(
      tables,
      tracks.studioDay,
      "day",
      NOW,
      SEED_TIME_ZONE,
    );
    const tomorrow = tables.cycles[cycles.tomorrow];
    expect(instantMs(free.startTime)).toBe(
      tomorrow === undefined ? 0 : instantMs(tomorrow.interval.endTime),
    );
  });

  it("numbers tracks that share a scale", () => {
    const next = applied(tables, [
      { command: "setTrackScale", track: tracks.studioDay, scale: "week" },
    ]);
    expect(namedTracks(next).map(({ name }) => name)).toEqual([
      "Week 1",
      "Week 2",
    ]);
  });
});

describe("goal links", () => {
  it("separates hierarchy, dependencies and sequence", () => {
    const links = goalLinks(SEED.plans.studio, tables, goals.build);
    expect(links.parent?.goal).toBe(goals.draft);
    expect(links.previous?.goal).toBe(goals.design);
    expect(links.next?.goal).toBe(goals.test);
    expect(links.blockedBy.map(({ goal }) => goal)).toEqual([
      goals.design,
      goals.calendar,
    ]);
    expect(links.blocks.map(({ goal }) => goal)).toEqual([goals.test]);
  });

  it("refuses loops and lineage edges", () => {
    expect(
      canDepend(tables, { blocker: goals.test, blocked: goals.design }),
    ).toBe(false);
    expect(
      canDepend(tables, { blocker: goals.draft, blocked: goals.test }),
    ).toBe(false);
    expect(
      canDepend(tables, { blocker: goals.review, blocked: goals.publish }),
    ).toBe(true);
    expect(
      dependencyCandidates(tables, goals.draft, "blocks").map(
        ({ goal }) => goal,
      ),
    ).not.toContain(goals.design);
  });

  it("never offers a descendant as a parent", () => {
    const offered = parentCandidates(tables, goals.draft).map(
      ({ goal }) => goal,
    );
    expect(offered).not.toContain(goals.build);
    expect(offered).not.toContain(goals.draft);
    expect(offered).toContain(goals.calendar);
  });

  it("reparents without leaving the old hierarchy edge", () => {
    const next = applied(
      tables,
      reparentSteps(tables, goals.build, goals.calendar),
    );
    const links = goalLinks(SEED.plans.studio, next, goals.build);
    expect(links.parent?.goal).toBe(goals.calendar);
    expect(links.blocks.map(({ goal }) => goal)).not.toContain(goals.draft);
    expect(links.blockedBy.map(({ goal }) => goal)).not.toContain(
      goals.calendar,
    );
  });

  it("unlinks a parent", () => {
    const next = applied(tables, unlinkParentSteps(tables, goals.build));
    expect(next.parents[goals.build]).toBeUndefined();
  });
});

describe("undo", () => {
  const edits: readonly (readonly [string, readonly BacklogStep[]])[] = [
    ["removing a goal", [{ command: "removeGoal", goal: goals.build }]],
    ["removing a parent", [{ command: "removeGoal", goal: goals.draft }]],
    ["reparenting", reparentSteps(tables, goals.build, goals.calendar)],
    ["removing a cycle", [{ command: "removeCycle", cycle: cycles.today }]],
    ["removing a track", removeTrackSteps(tables, tracks.studioWeek)],
    [
      "moving a track",
      [{ command: "moveTrack", track: tracks.studioDay, index: 0 }],
    ],
    [
      "scaling a track",
      [{ command: "setTrackScale", track: tracks.studioDay, scale: "year" }],
    ],
    ["unscheduling", [{ command: "unsetSchedule", goal: goals.focus }]],
    [
      "an outcome",
      [{ command: "setGoalOutcome", goal: goals.focus, outcome: "Calm" }],
    ],
    [
      "a due date",
      [
        {
          command: "setDue",
          goal: goals.focus,
          due: dateTimeOf(clock(2027, 1, 1, 9, 0), SEED_TIME_ZONE, null),
        },
      ],
    ],
    [
      "a state",
      [{ command: "setState", goal: goals.focus, state: "completed" }],
    ],
    ["a review", [{ command: "finishCycle", cycle: cycles.today }]],
  ];

  it.each(edits)("reverses %s", (_name, steps) => {
    const after = applied(tables, steps);
    expect(applied(after, transitionSteps(after, tables))).toEqual(tables);
  });

  it("restores a reviewed cycle", () => {
    const reviewed = applied(tables, [
      { command: "setCycleOutcome", cycle: cycles.today, outcome: "Fine" },
      { command: "finishCycle", cycle: cycles.today },
    ]);
    const after = applied(reviewed, [
      { command: "removeCycle", cycle: cycles.today },
    ]);
    expect(applied(after, transitionSteps(after, reviewed))).toEqual(reviewed);
  });

  it("rebuilds a deleted plan", () => {
    const listing = {
      ...studio.listing,
      accent: "plum",
    } satisfies typeof studio.listing;
    const before: Contents = {
      accountTimeZone: SEED_TIME_ZONE,
      plans: { [listing.plan]: listing },
      tables: { [listing.plan]: tables },
    };
    const command = {
      command: "deletePlan",
      plan: listing.plan,
    } satisfies Parameters<typeof inversePlanChanges>[0];
    const deleted = applyChange(before, { scope: "plans", command }, NOW);
    if (deleted.kind !== "applied") {
      throw new Error("delete refused");
    }
    const restored = inversePlanChanges(command, listing, tables).reduce(
      (contents, change) => {
        const result = applyChange(
          contents,
          change,
          Date.parse(listing.createdAt),
        );
        if (result.kind !== "applied") {
          throw new Error(JSON.stringify(result.rejection));
        }
        return result.contents;
      },
      deleted.contents,
    );
    expect(restored).toEqual(before);
  });

  it("finds nothing to do between equal plans", () => {
    expect(transitionSteps(EMPTY_PLAN_TABLES, EMPTY_PLAN_TABLES)).toEqual([]);
  });
});
