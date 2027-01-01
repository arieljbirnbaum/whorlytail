import { describe, expect, it } from "vitest";
import { DAY_MS, WEEK_MS } from "../../src/domain/scale.ts";
import { fixedDateTime } from "../../src/domain/time.ts";
import type { CycleRow, Goal } from "../../src/domain/types.ts";
import {
  buildFocusBoard,
  cycleIsUnfinished,
  initialAnchor,
  unfinishedCycleIds,
} from "../../src/focus/focusLanes.ts";

const NOW = Date.UTC(2026, 11, 31, 12);
const ZONE = "Europe/Berlin";

function cycle(id: string, startMs: number, endMs: number): CycleRow {
  return {
    cycle: id,
    interval: {
      startTime: fixedDateTime(startMs, ZONE),
      endTime: fixedDateTime(endMs, ZONE),
    },
  };
}

function goal(id: string, state: Goal["state"]): Goal {
  return { goal: id, title: id, description: "", state };
}

describe("focus lanes", () => {
  it("buckets scheduled goals into Finished, Unfinished, Now, Next, Later", () => {
    const pastDone = cycle("past-done", NOW - 2 * DAY_MS, NOW - DAY_MS);
    const pastOpen = cycle("past-open", NOW - WEEK_MS, NOW - DAY_MS);
    const current = cycle("now", NOW - DAY_MS, NOW + DAY_MS);
    const next = cycle("next", NOW + DAY_MS, NOW + 2 * DAY_MS);
    const later = cycle("later", NOW + 10 * DAY_MS, NOW + 12 * DAY_MS);
    const goals = [
      goal("done", "completed"),
      goal("open", "needsAction"),
      goal("active", "inProgress"),
      goal("soon", "needsAction"),
      goal("far", "needsAction"),
    ];
    const board = buildFocusBoard(
      [
        {
          cycle: pastDone,
          plan: "p",
          track: "t",
          review: {
            cycle: pastDone.cycle,
            outcome: "",
            remarks: [],
            finished: true,
          },
        },
        {
          cycle: pastOpen,
          plan: "p",
          track: "t",
          review: undefined,
        },
        { cycle: current, plan: "p", track: "t", review: undefined },
        { cycle: next, plan: "p", track: "t", review: undefined },
        { cycle: later, plan: "p", track: "t", review: undefined },
      ],
      new Map(goals.map((entry) => [entry.goal, entry])),
      [
        { goal: "done", cycle: pastDone.cycle },
        { goal: "open", cycle: pastOpen.cycle },
        { goal: "active", cycle: current.cycle },
        { goal: "soon", cycle: next.cycle },
        { goal: "far", cycle: later.cycle },
      ],
      NOW,
    );
    expect(board.groups.map((group) => group.lane)).toEqual([
      "finished",
      "unfinished",
      "now",
      "next",
      "later",
    ]);
    expect(board.empty).toBe(false);
    expect(board.anchor).toBe("unfinished");
  });

  it("picks the initial anchor by Unfinished, then Now, Next, Later", () => {
    expect(
      initialAnchor({
        empty: false,
        anchor: null,
        groups: [
          {
            lane: "finished",
            cycle: cycle("a", NOW - DAY_MS, NOW),
            plan: "p",
            track: "t",
            items: [],
          },
          {
            lane: "now",
            cycle: cycle("b", NOW, NOW + DAY_MS),
            plan: "p",
            track: "t",
            items: [],
          },
        ],
      }),
    ).toBe("now");
    expect(initialAnchor({ empty: true, anchor: null, groups: [] })).toBeNull();
  });

  it("does not treat an empty past cycle as unfinished", () => {
    const emptyPast = cycle("empty-past", NOW - WEEK_MS, NOW - DAY_MS);
    expect(cycleIsUnfinished(emptyPast, [], undefined, NOW)).toBe(false);
    expect(
      unfinishedCycleIds(
        [{ cycle: emptyPast, plan: "p", track: "t", review: undefined }],
        new Map(),
        [],
        NOW,
      ).size,
    ).toBe(0);
  });
});
