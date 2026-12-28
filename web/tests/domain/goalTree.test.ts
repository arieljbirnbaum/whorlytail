import { expect, test } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  buildGoalTree,
  type GoalCreation,
  goalCreationCommand,
  highlightTitle,
} from "../../src/domain/goalTree.ts";
import { goalIdIn } from "../../src/domain/ids.ts";
import type { PlanTables } from "../../src/domain/planTables.ts";
import type { BacklogCommand, DependencyEdge } from "../../src/domain/types.ts";
import { workspaceFromPlans } from "../../src/domain/workspace.ts";
import type { PlanVisibility } from "../../src/preferences/visibility.ts";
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
    goalCreationCommand(creation, id, "New goal", graph).command,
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

function randomGenerator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function hasCycle(edges: readonly DependencyEdge[]): boolean {
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) {
      return true;
    }
    if (done.has(id)) {
      return false;
    }
    visiting.add(id);
    for (const edge of edges) {
      if (edge.blocker === id && visit(edge.blocked)) {
        return true;
      }
    }
    visiting.delete(id);
    done.add(id);
    return false;
  };
  return edges.some((edge) => visit(edge.blocker));
}

test.each(Array.from({ length: 30 }, (_, index) => index + 1))(
  "creating goals in a generated acyclic graph never adds a cycle (%i)",
  (seed) => {
    const random = randomGenerator(seed);
    const plan = SEED.plans.studio;
    const base = fixture().tables.get(plan);
    if (base === undefined) {
      throw new Error("Missing plan");
    }
    let tables: PlanTables = {
      ...base,
      goals: {},
      blocks: {},
      parents: {},
      schedule: {},
    };
    const uuid = (serial: number) =>
      `00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`;
    const ids = Array.from({ length: 8 }, (_, index) =>
      goalIdIn(plan, uuid(index + 1)),
    );
    const apply = (command: BacklogCommand): void => {
      const result = applyBacklogCommand(tables, command);
      if (result.kind !== "applied") {
        throw new Error(JSON.stringify(result.rejection));
      }
      tables = result.tables;
    };
    for (const [index, id] of ids.entries()) {
      apply({
        command: "setGoal",
        goal: id,
        title: `Goal ${String(index)}`,
        description: "",
      });
    }
    for (let from = 0; from < ids.length; from += 1) {
      for (let to = from + 1; to < ids.length; to += 1) {
        const blocker = ids[from];
        const blocked = ids[to];
        if (blocker === undefined || blocked === undefined) {
          continue;
        }
        const choice = random();
        if (choice < 0.08 && tables.parents[blocker] === undefined) {
          apply({ command: "setParent", child: blocker, parent: blocked });
        } else if (choice < 0.4) {
          apply({
            command: "addDependencyEdge",
            edge: { blocker, blocked },
          });
        }
      }
    }

    const kinds = ["subgoal", "sequence"] as const;
    for (let step = 0; step < 12; step += 1) {
      const goals = Object.values(tables.goals);
      const anchor = goals[Math.floor(random() * goals.length)];
      const kind = kinds[step % kinds.length];
      if (anchor === undefined || kind === undefined) {
        throw new Error("Missing creation anchor");
      }
      const created = goalCreationCommand(
        { kind, plan, anchor: anchor.goal },
        uuid(100 + step),
        "Created goal",
        {
          goals,
          goalPlans: goals.map(({ goal }) => ({ goal, plan })),
          blocks: Object.values(tables.blocks),
          parents: Object.values(tables.parents),
        },
      );
      apply(created.command);
      expect(tables.goals[created.goal]?.title).toBe("Created goal");
      expect(hasCycle(Object.values(tables.blocks))).toBe(false);
    }
  },
);

test("search counts and highlights use the same case matching", () => {
  const { graph } = fixture();
  for (const query of ["BACKLOG", "İ", "σ", "S", ".*", "  "]) {
    const tree = buildGoalTree(graph, showAll, query);
    const highlighted = graph.goals.filter((goal) =>
      highlightTitle(goal.title, query).some((part) => part.highlighted),
    );
    expect(tree.matchCount).toBe(highlighted.length);
  }
});
