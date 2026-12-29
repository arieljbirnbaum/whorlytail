import { expect, test } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  indentEdit,
  nextGoal,
  type OutlineEdit,
  outdentEdit,
  outlineCommand,
  projectOutline,
  removeLeafEdit,
  renameSteps,
  titledSteps,
  topLevelGoal,
} from "../../src/domain/goalOutline.ts";
import {
  buildGoalTree,
  connectedPeers,
  type GoalGraph,
  highlightTitle,
  neighbourRow,
  planSections,
  visibleRows,
  withoutAncestors,
} from "../../src/domain/goalTree.ts";
import { goalIdIn } from "../../src/domain/ids.ts";
import { outlineConnectors } from "../../src/domain/outlineConnectors.ts";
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

const NEW_ID = "00000000-0000-4000-8000-000000009999";

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Expected a value");
  }
  return value;
}

function graphOfPlan(plan: string, tables: PlanTables): GoalGraph {
  const goals = Object.values(tables.goals);
  return {
    plans: fixture().graph.plans.filter((entry) => entry.plan === plan),
    goals,
    goalPlans: goals.map(({ goal }) => ({ goal, plan })),
    blocks: Object.values(tables.blocks),
    parents: Object.values(tables.parents),
  };
}

function applied(tables: PlanTables, edit: OutlineEdit): PlanTables {
  const result = applyBacklogCommand(tables, outlineCommand(edit.steps));
  if (result.kind !== "applied") {
    throw new Error(JSON.stringify(result.rejection));
  }
  return result.tables;
}

function studioTables(): PlanTables {
  return present(fixture().tables.get(SEED.plans.studio));
}

function chain(count: number): { tables: PlanTables; ids: string[] } {
  const plan = SEED.plans.studio;
  const ids = Array.from({ length: count }, (_, index) =>
    goalIdIn(
      plan,
      `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    ),
  );
  const tables = applied(
    { ...studioTables(), goals: {}, blocks: {}, parents: {}, schedule: {} },
    {
      plan,
      steps: ids.map((goal, index) => ({
        command: "setGoal",
        goal,
        title: `Goal ${String(index)}`,
        description: "",
      })),
    },
  );
  return { tables, ids };
}

test("a new top-level goal belongs to its plan section", () => {
  const created = topLevelGoal(SEED.plans.studio, NEW_ID, "New goal");
  const after = applied(studioTables(), created.edit);
  expect(after.goals[created.goal]?.title).toBe("New goal");
  expect(after.parents[created.goal]).toBeUndefined();
});

test("the next goal joins the sequence after its anchor in one bulk", () => {
  const { graph } = fixture();
  const created = present(nextGoal(graph, SEED.goals.design, NEW_ID, "Next"));
  expect(outlineCommand(created.edit.steps).command).toBe("bulk");
  const after = applied(studioTables(), created.edit);
  const goal = created.goal;
  expect(after.goals[goal]?.title).toBe("Next");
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

  const last = present(nextGoal(graph, SEED.goals.publish, NEW_ID, "Last"));
  const appended = applied(studioTables(), last.edit);
  expect(appended.parents[last.goal]).toBeUndefined();
  expect(Object.values(appended.blocks)).toContainEqual({
    blocker: SEED.goals.publish,
    blocked: last.goal,
  });
});

test("indenting nests under the row above and drops the edge between them", () => {
  const plan = SEED.plans.studio;
  const { tables, ids } = chain(3);
  const [first, second] = [present(ids[0]), present(ids[1])];
  const linked = applied(tables, {
    plan,
    steps: [
      {
        command: "addDependencyEdge",
        edge: { blocker: first, blocked: second },
      },
    ],
  });
  const graph = graphOfPlan(plan, linked);
  expect(indentEdit(graph, first)).toBeNull();
  const edit = present(indentEdit(graph, second));
  expect(outlineCommand(edit.steps)).toEqual({
    command: "bulk",
    commands: [
      {
        command: "removeDependencyEdge",
        edge: { blocker: first, blocked: second },
      },
      { command: "setParent", child: second, parent: first },
    ],
  });
  const after = applied(linked, edit);
  expect(after.parents[second]?.parent).toBe(first);
  expect(Object.values(after.blocks)).toEqual([
    { blocker: second, blocked: first },
  ]);
});

test("indenting skips deeper rows to nest under the previous sibling", () => {
  const { graph } = fixture();
  const edit = present(indentEdit(graph, SEED.goals.publish));
  expect(edit.steps.at(-1)).toEqual({
    command: "setParent",
    child: SEED.goals.publish,
    parent: SEED.goals.draft,
  });
});

test("indenting is unavailable when it would close a cycle", () => {
  const plan = SEED.plans.studio;
  const { tables, ids } = chain(3);
  const [a, b, c] = [present(ids[0]), present(ids[1]), present(ids[2])];
  const linked = applied(tables, {
    plan,
    steps: [
      { command: "addDependencyEdge", edge: { blocker: a, blocked: c } },
      { command: "addDependencyEdge", edge: { blocker: c, blocked: b } },
      { command: "setParent", child: c, parent: b },
    ],
  });
  const graph = graphOfPlan(plan, linked);
  expect(indentEdit(graph, b)).toBeNull();
});

test("outdenting promotes one level at a time", () => {
  const plan = SEED.plans.studio;
  const { tables, ids } = chain(3);
  const [a, b, c] = [present(ids[0]), present(ids[1]), present(ids[2])];
  const nested = applied(tables, {
    plan,
    steps: [
      { command: "setParent", child: b, parent: a },
      { command: "setParent", child: c, parent: b },
    ],
  });
  const once = present(outdentEdit(graphOfPlan(plan, nested), c));
  expect(once.steps[0]).toEqual({ command: "setParent", child: c, parent: a });
  const middle = applied(nested, once);
  expect(middle.parents[c]?.parent).toBe(a);
  expect(Object.values(middle.blocks)).not.toContainEqual({
    blocker: c,
    blocked: b,
  });

  const twice = present(outdentEdit(graphOfPlan(plan, middle), c));
  expect(twice.steps[0]).toEqual({ command: "unsetParent", goal: c });
  const root = applied(middle, twice);
  expect(root.parents[c]).toBeUndefined();
  expect(outdentEdit(graphOfPlan(plan, root), c)).toBeNull();
});

test("indenting a goal added mid-sequence rejoins the steps around it", () => {
  const { graph } = fixture();
  const { build, test: tested } = SEED.goals;
  const draft = present(nextGoal(graph, build, NEW_ID, ""));
  const spliced = projectOutline(graph, [draft.edit]);
  expect(spliced.blocks).toContainEqual({
    blocker: build,
    blocked: draft.goal,
  });
  expect(spliced.blocks).toContainEqual({
    blocker: draft.goal,
    blocked: tested,
  });

  const indented = present(indentEdit(spliced, draft.goal));
  const after = applied(studioTables(), {
    plan: draft.edit.plan,
    steps: [
      ...titledSteps(draft.edit.steps, draft.goal, "New"),
      ...indented.steps,
    ],
  });
  const edges = Object.values(after.blocks);
  expect(after.parents[draft.goal]?.parent).toBe(build);
  expect(edges).toContainEqual({ blocker: build, blocked: tested });
  expect(edges.filter((edge) => edge.blocker === draft.goal)).toEqual([
    { blocker: draft.goal, blocked: build },
  ]);
  expect(edges.filter((edge) => edge.blocked === draft.goal)).toEqual([]);
  expect(
    buildGoalTree(graphOfPlan(SEED.plans.studio, after), showAll, "").rows.find(
      (row) => row.goal.goal === tested,
    ),
  ).toMatchObject({ predecessor: build, followsPrevious: true });
});

test("outdenting a goal mid-sequence rejoins its steps and keeps other edges", () => {
  const { graph } = fixture();
  const { design, build, test: tested, calendar } = SEED.goals;
  const edit = present(outdentEdit(graph, build));
  expect(outlineCommand(edit.steps).command).toBe("bulk");
  const after = applied(studioTables(), edit);
  const edges = Object.values(after.blocks);
  expect(after.parents[build]).toBeUndefined();
  expect(edges).toContainEqual({ blocker: design, blocked: tested });
  expect(edges).not.toContainEqual({ blocker: design, blocked: build });
  expect(edges).not.toContainEqual({ blocker: build, blocked: tested });
  expect(edges).toContainEqual({ blocker: calendar, blocked: build });
});

test("moving either end of a sequence drops the edge it leaves behind", () => {
  const { graph } = fixture();
  const { design, build, test: tested } = SEED.goals;
  const head = applied(studioTables(), present(outdentEdit(graph, design)));
  expect(Object.values(head.blocks)).not.toContainEqual({
    blocker: design,
    blocked: build,
  });
  const tail = applied(studioTables(), present(outdentEdit(graph, tested)));
  expect(Object.values(tail.blocks)).not.toContainEqual({
    blocker: build,
    blocked: tested,
  });
});

test("renaming keeps the description and ignores blank or unchanged titles", () => {
  const goal = present(studioTables().goals[SEED.goals.notes]);
  expect(renameSteps(goal, ` ${goal.title} `)).toEqual([]);
  expect(renameSteps(goal, "   ")).toEqual([]);
  expect(renameSteps(goal, " Ship notes ")).toEqual([
    {
      command: "setGoal",
      goal: goal.goal,
      title: "Ship notes",
      description: goal.description,
    },
  ]);
});

test("a drafted goal shows in the outline before it is saved", () => {
  const { graph } = fixture();
  const draft = present(nextGoal(graph, SEED.goals.publish, NEW_ID, ""));
  const projected = projectOutline(graph, [draft.edit]);
  const row = buildGoalTree(projected, showAll, "").rows.find(
    (entry) => entry.goal.goal === draft.goal,
  );
  expect(row).toMatchObject({ plan: SEED.plans.studio, followsPrevious: true });
  expect(titledSteps(draft.edit.steps, draft.goal, "Titled")[0]).toMatchObject({
    title: "Titled",
  });
});

test("plan sections list visible plans and fold collapsed subgoals", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(graph, showAll, "");
  const sections = planSections(graph.plans, tree, showAll, "", new Set());
  expect(sections.map((section) => section.plan.plan)).toEqual(
    graph.plans.map((plan) => plan.plan),
  );
  const folded = planSections(
    graph.plans,
    tree,
    showAll,
    "",
    new Set([SEED.goals.draft]),
  );
  const studio = present(folded[0]).rows.map((row) => row.goal.goal);
  expect(studio).toContain(SEED.goals.draft);
  expect(studio).not.toContain(SEED.goals.design);
  expect(studio).toContain(SEED.goals.publish);

  const searched = planSections(
    graph.plans,
    buildGoalTree(graph, showAll, "backlog"),
    showAll,
    "backlog",
    new Set([SEED.goals.draft]),
  );
  expect(searched).toHaveLength(1);
  expect(present(searched[0]).rows).toHaveLength(4);

  const empty = { ...graph, goals: [], goalPlans: [], blocks: [], parents: [] };
  expect(
    planSections(
      graph.plans,
      buildGoalTree(empty, showAll, ""),
      showAll,
      "",
      new Set(),
    ),
  ).toHaveLength(3);
  expect(
    withoutAncestors(
      new Set([SEED.goals.draft, SEED.plans.studio]),
      graph.parents,
      { goal: SEED.goals.build, plan: SEED.plans.studio },
    ).size,
  ).toBe(0);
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
  "outline edits in a generated acyclic graph never add a cycle (%i)",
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

    for (let step = 0; step < 12; step += 1) {
      const graph = graphOfPlan(plan, tables);
      const anchor = present(
        graph.goals[Math.floor(random() * graph.goals.length)],
      );
      const created = present(
        nextGoal(graph, anchor.goal, uuid(100 + step), "Created goal"),
      );
      apply(outlineCommand(created.edit.steps));
      expect(tables.goals[created.goal]?.title).toBe("Created goal");
      const move =
        step % 3 === 2
          ? outdentEdit(graphOfPlan(plan, tables), anchor.goal)
          : indentEdit(graphOfPlan(plan, tables), created.goal);
      if (move !== null) {
        apply(outlineCommand(move.steps));
      }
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

test("indenting strips edges to every ancestor on the new parent chain", () => {
  const plan = SEED.plans.studio;
  const { tables, ids } = chain(4);
  const [root, middle, sibling, goal] = [0, 1, 2, 3].map((index) =>
    present(ids[index]),
  );
  const nested = applied(tables, {
    plan,
    steps: [
      { command: "setParent", child: present(middle), parent: present(root) },
      {
        command: "setParent",
        child: present(sibling),
        parent: present(middle),
      },
      { command: "setParent", child: present(goal), parent: present(middle) },
      {
        command: "addDependencyEdge",
        edge: { blocker: present(goal), blocked: present(root) },
      },
      {
        command: "addDependencyEdge",
        edge: { blocker: present(sibling), blocked: present(goal) },
      },
    ],
  });
  const graph = graphOfPlan(plan, nested);
  expect(buildGoalTree(graph, showAll, "").arcs).toEqual([]);
  const edit = present(indentEdit(graph, present(goal)));
  expect(outlineCommand(edit.steps).command).toBe("bulk");
  const after = applied(nested, edit);
  expect(after.parents[present(goal)]?.parent).toBe(sibling);
  expect(
    Object.values(after.blocks).filter(
      (edge) => edge.blocker === goal || edge.blocked === goal,
    ),
  ).toEqual([{ blocker: goal, blocked: sibling }]);
});

test("only leaf goals can be removed from the outline", () => {
  const { graph } = fixture();
  expect(removeLeafEdit(graph, SEED.goals.draft)).toBeNull();
  const removal = present(removeLeafEdit(graph, SEED.goals.publish));
  expect(applied(studioTables(), removal).goals[SEED.goals.publish]).toBe(
    undefined,
  );
});

test("collapsed plans hide their rows from keyboard navigation", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(graph, showAll, "");
  const sections = planSections(
    graph.plans,
    tree,
    showAll,
    "",
    new Set([SEED.plans.garden]),
  );
  expect(sections.map((section) => section.expanded)).toEqual([
    true,
    false,
    true,
  ]);
  const rows = visibleRows(sections);
  expect(neighbourRow(rows, SEED.goals.notes, -1)).toBeNull();
  expect(neighbourRow(rows, SEED.goals.publish, 1)?.goal.goal).toBe(
    SEED.goals.quarter,
  );
  expect(neighbourRow(rows, SEED.goals.quarter, -1)?.goal.goal).toBe(
    SEED.goals.publish,
  );
  expect(neighbourRow(rows, SEED.goals.map, 1)).toBeNull();
});

test("sequence steps follow the visible rows and arcs name their peers", () => {
  const { graph } = fixture();
  const tree = buildGoalTree(graph, showAll, "");
  const rows = visibleRows(
    planSections(graph.plans, tree, showAll, "", new Set()),
  );
  const steps = rows
    .filter((row) => row.followsPrevious)
    .map((row) => row.goal.goal);
  expect(steps).toContain(SEED.goals.build);
  expect(steps).not.toContain(SEED.goals.survey);
  expect([...connectedPeers(tree.arcs, SEED.goals.build)]).toEqual([
    SEED.goals.calendar,
  ]);
  expect(connectedPeers(tree.arcs, null).size).toBe(0);
});

function outlineOf(tables: PlanTables) {
  const graph = graphOfPlan(SEED.plans.studio, tables);
  const tree = buildGoalTree(graph, showAll, "");
  const rows = visibleRows(
    planSections(graph.plans, tree, showAll, "", new Set()),
  );
  return { rows, ...outlineConnectors(rows) };
}

function linked(steps: OutlineEdit["steps"], tables: PlanTables): PlanTables {
  return applied(tables, { plan: SEED.plans.studio, steps });
}

const blocks = (blocker: string, blocked: string) =>
  ({
    command: "addDependencyEdge",
    edge: { blocker, blocked },
  }) satisfies OutlineEdit["steps"][number];

const nests = (child: string, parent: string) =>
  ({
    command: "setParent",
    child,
    parent,
  }) satisfies OutlineEdit["steps"][number];

test("a sequence arrow runs past subgoals that hang from a containment turn", () => {
  const { tables, ids } = chain(5);
  const id = (index: number) => present(ids[index]);
  const [first, second, inner, innerNext, third] = [
    id(0),
    id(1),
    id(2),
    id(3),
    id(4),
  ];
  const { rows, guides, arrows } = outlineOf(
    linked(
      [
        blocks(first, second),
        blocks(second, third),
        nests(inner, second),
        nests(innerNext, second),
        blocks(inner, innerNext),
      ],
      tables,
    ),
  );
  expect(rows.map((row) => row.goal.goal)).toEqual([
    first,
    second,
    inner,
    innerNext,
    third,
  ]);
  expect(guides).toEqual([
    {
      parent: { goal: second, row: 1 },
      column: 0,
      turns: [{ goal: inner, row: 2 }],
    },
  ]);
  expect(arrows).toEqual([
    { from: { goal: first, row: 0 }, to: { goal: second, row: 1 }, column: 0 },
    {
      from: { goal: inner, row: 2 },
      to: { goal: innerNext, row: 3 },
      column: 1,
    },
    { from: { goal: second, row: 1 }, to: { goal: third, row: 4 }, column: 0 },
  ]);
});

test("containment turns into each independent child and stops at the last", () => {
  const { tables, ids } = chain(6);
  const id = (index: number) => present(ids[index]);
  const { rows, guides, arrows } = outlineOf(
    linked(
      [
        nests(id(1), id(0)),
        nests(id(2), id(0)),
        nests(id(3), id(0)),
        nests(id(4), id(0)),
        blocks(id(3), id(4)),
      ],
      tables,
    ),
  );
  expect(rows.map((row) => row.goal.goal)).toEqual(ids);
  expect(guides).toEqual([
    {
      parent: { goal: id(0), row: 0 },
      column: 0,
      turns: [
        { goal: id(1), row: 1 },
        { goal: id(2), row: 2 },
        { goal: id(3), row: 3 },
      ],
    },
  ]);
  expect(arrows).toEqual([
    { from: { goal: id(3), row: 3 }, to: { goal: id(4), row: 4 }, column: 1 },
  ]);
});
