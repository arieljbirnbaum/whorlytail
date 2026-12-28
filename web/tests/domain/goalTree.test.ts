import { expect, test } from "vitest";
import {
  buildGoalTree,
  type GoalCreation,
  goalCreationCommand,
  highlightTitle,
} from "../../src/backlog/goalTree.ts";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import { workspaceFromPlans } from "../../src/domain/workspace.ts";
import type { PlanVisibility } from "../../src/preferences/ViewPreferences.tsx";
import { SEED, seededPlans } from "../../src/preview/seed.ts";

const NOW = Date.UTC(2026, 11, 28, 10);

function fixture() {
  const seeded = seededPlans(NOW);
  const tables = new Map(
    seeded.map(({ listing, tables }) => [listing.plan, tables]),
  );
  const graph = workspaceFromPlans(
    Object.fromEntries(seeded.map(({ listing }) => [listing.plan, listing])),
    tables,
  );
  return { graph, tables };
}

const showAll = (): PlanVisibility => "show";

test("subgoals are indented and linear sequences stay flat", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(graph, showAll, "");
  const row = (id: string) => tree.rows.find((entry) => entry.goal.goal === id);
  expect(row(SEED.goals.draft)?.depth).toBe(0);
  expect(row(SEED.goals.design)?.depth).toBe(1);
  expect(row(SEED.goals.build)).toMatchObject({
    depth: 1,
    followsPrevious: true,
  });
  expect(row(SEED.goals.test)).toMatchObject({
    depth: 1,
    followsPrevious: true,
  });
  expect(tree.arcs).toContainEqual({
    blocker: SEED.goals.calendar,
    blocked: SEED.goals.build,
  });
  expect(tree.arcs).not.toContainEqual({
    blocker: SEED.goals.design,
    blocked: SEED.goals.build,
  });
  expect(tree.arcs).not.toContainEqual({
    blocker: SEED.goals.design,
    blocked: SEED.goals.draft,
  });
});

test("plan visibility dims and hides goals and their arcs", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(
    graph,
    (plan) =>
      plan === SEED.plans.studio
        ? "hide"
        : plan === SEED.plans.garden
          ? "dim"
          : "show",
    "",
  );
  expect(tree.rows.some((row) => row.plan === SEED.plans.studio)).toBe(false);
  expect(
    tree.rows
      .filter((row) => row.plan === SEED.plans.garden)
      .every((row) => row.visibility === "dim"),
  ).toBe(true);
  expect(
    tree.rows.find((row) => row.goal.goal === SEED.goals.quarter)?.visibility,
  ).toBe("show");
  expect(tree.arcs).toEqual([
    { blocker: SEED.goals.compost, blocked: SEED.goals.sow },
  ]);
  expect(buildGoalTree(graph, () => "hide", "").rows).toEqual([]);
});

test("search counts matches, keeps parent context, and highlights literal text", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(graph, showAll, "  BACKLOG ");
  expect(tree.matchCount).toBe(3);
  expect(tree.rows.map((row) => row.goal.goal)).toEqual([
    SEED.goals.draft,
    SEED.goals.design,
    SEED.goals.build,
    SEED.goals.test,
  ]);
  expect(
    buildGoalTree(
      graph,
      (plan) => (plan === SEED.plans.studio ? "hide" : "show"),
      "backlog",
    ).matchCount,
  ).toBe(0);
  expect(
    highlightTitle("Tray and tray (a.b)", "tray").map((part) => [
      part.text,
      part.highlighted,
    ]),
  ).toEqual([
    ["Tray", true],
    [" and ", false],
    ["tray", true],
    [" (a.b)", false],
  ]);
  expect(
    highlightTitle("a.b axb", "a.b")
      .filter((part) => part.highlighted)
      .map((part) => part.text),
  ).toEqual(["a.b"]);
});

test.each<GoalCreation>([
  { kind: "topLevel", plan: SEED.plans.studio },
  { kind: "subgoal", plan: SEED.plans.studio, anchor: SEED.goals.draft },
  { kind: "sequence", plan: SEED.plans.studio, anchor: SEED.goals.design },
  { kind: "sequence", plan: SEED.plans.studio, anchor: SEED.goals.publish },
])("creates a $kind goal in one edit", (creation) => {
  const { graph, tables } = fixture();
  const before = tables.get(creation.plan);
  if (before === undefined) {
    throw new Error("Missing plan");
  }
  const id = "00000000-0000-4000-8000-000000009999";
  const goal = `${creation.plan}/goal/${id}`;
  const result = applyBacklogCommand(
    before,
    goalCreationCommand(creation, id, "New goal", graph),
  );
  if (result.kind !== "applied") {
    throw new Error(JSON.stringify(result.rejection));
  }
  const after = result.tables;
  expect(after.goals[goal]?.title).toBe("New goal");
  if (creation.kind === "topLevel") {
    expect(after.parents[goal]).toBeUndefined();
  } else if (creation.kind === "subgoal") {
    expect(after.parents[goal]).toEqual({
      child: goal,
      parent: SEED.goals.draft,
    });
  } else if (creation.anchor === SEED.goals.design) {
    expect(after.parents[goal]?.parent).toBe(SEED.goals.draft);
    expect(Object.values(after.blocks)).toContainEqual({
      blocker: SEED.goals.design,
      blocked: goal,
    });
    expect(Object.values(after.blocks)).toContainEqual({
      blocker: goal,
      blocked: SEED.goals.build,
    });
    expect(Object.values(after.blocks)).not.toContainEqual({
      blocker: SEED.goals.design,
      blocked: SEED.goals.build,
    });
  } else {
    expect(after.parents[goal]).toBeUndefined();
    expect(Object.values(after.blocks)).toContainEqual({
      blocker: SEED.goals.publish,
      blocked: goal,
    });
  }
});
