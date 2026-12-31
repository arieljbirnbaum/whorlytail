import { describe, expect, it } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  EMPTY_PLAN_TABLES,
  tablesFromSnapshot,
} from "../../src/domain/planTables.ts";
import {
  activeCycle,
  appendRemarkChange,
  cycleChoices,
  remarksOn,
  removeRemarkChange,
} from "../../src/focus/cycleLog.ts";
import { seededPlans } from "../../src/preview/seed.ts";
import type { Contents } from "../../src/replica/optimistic.ts";

const NOW = Date.UTC(2026, 11, 31, 12);

describe("cycle log mutations", () => {
  it("appends and removes remarks on a cycle review", () => {
    const plans = seededPlans(NOW);
    const studio = plans[0];
    if (studio === undefined) {
      throw new Error("Missing studio seed");
    }
    const cycle = Object.keys(studio.tables.cycles)[0];
    if (cycle === undefined) {
      throw new Error("Missing cycle");
    }
    const remark = { atMs: NOW, text: "Logged from Focus" };
    const appended = applyBacklogCommand(studio.tables, {
      command: "appendCycleRemark",
      cycle,
      remark,
    });
    expect(appended.kind).toBe("applied");
    if (appended.kind !== "applied") {
      return;
    }
    expect(remarksOn(appended.tables, cycle).at(-1)).toEqual(remark);
    const removed = applyBacklogCommand(appended.tables, {
      command: "removeCycleRemark",
      cycle,
      remark,
    });
    expect(removed.kind).toBe("applied");
    if (removed.kind !== "applied") {
      return;
    }
    expect(remarksOn(removed.tables, cycle)).not.toContainEqual(remark);
  });

  it("builds undoable workspace changes for remarks", () => {
    const change = appendRemarkChange("plan", "cycle", {
      atMs: 1,
      text: "Note",
    });
    expect(change.scope).toBe("plan");
    const removed = removeRemarkChange("plan", "cycle", {
      atMs: 1,
      text: "Note",
    });
    expect(removed.scope).toBe("plan");
    if (removed.scope === "plan") {
      expect(removed.plan).toBe("plan");
    }
    expect(EMPTY_PLAN_TABLES.cycleReviews).toEqual({});
    expect(
      tablesFromSnapshot({
        goals: [],
        blocks: [],
        parents: [],
        tracks: [],
        schedule: [],
        dues: [],
        cycleReviews: [],
        goalOutcomes: [],
        trackScales: [],
      }).cycleReviews,
    ).toEqual({});
  });

  it("names picker rows by plan, scale, and date, and preselects the active cycle", () => {
    const plans = seededPlans(NOW);
    const contents: Contents = {
      accountTimeZone: "Europe/Berlin",
      plans: Object.fromEntries(
        plans.map((plan) => [plan.listing.plan, plan.listing]),
      ),
      tables: Object.fromEntries(
        plans.map((plan) => [plan.listing.plan, plan.tables]),
      ),
    };
    const titles = cycleChoices(contents).map((choice) => choice.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles.some((title) => title.includes("Studio"))).toBe(true);
    expect(titles.some((title) => title.includes("Days"))).toBe(true);
    const active = activeCycle(contents, NOW);
    expect(active).not.toBeNull();
    expect(active?.startMs).toBeLessThanOrEqual(NOW);
    expect(active === null ? 0 : active.endMs).toBeGreaterThan(NOW);
  });
});
