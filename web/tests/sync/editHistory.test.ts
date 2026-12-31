import { describe, expect, test, vi } from "vitest";
import { serverNameOf } from "../../src/domain/starterPlan.ts";
import type { BacklogCommand } from "../../src/domain/types.ts";
import { SEED } from "../../src/preview/seed.ts";
import { tablesOf } from "../../src/replica/optimistic.ts";
import type { WorkspaceChange } from "../../src/replica/replica.ts";
import { createEditHistory } from "../../src/sync/editHistory.ts";
import { createWorld, GOAL, openTab, retitle, type Tab } from "./harness.ts";

const STUDIO = SEED.plans.studio;

function change(command: BacklogCommand): WorkspaceChange {
  return { scope: "plan", plan: STUDIO, command };
}

async function settled(tab: Tab): Promise<void> {
  await vi.waitFor(() => {
    expect(tab.sync().isActive).toBe(false);
    expect(tab.sync().pendingCount).toBe(0);
  });
}

async function openHistory() {
  const tab = openTab(createWorld("ada"));
  await tab.repository.start();
  await settled(tab);
  const history = createEditHistory(tab.repository);
  const title = () =>
    tablesOf(tab.repository.contents(), STUDIO).goals[GOAL]?.title;
  return { tab, history, title };
}

describe("edit history", () => {
  test("shows an edit at once and undoes and redoes it", async () => {
    const { tab, history, title } = await openHistory();
    const original = title();
    expect(history.edit([change(retitle("First"))])).toBeNull();
    expect(title()).toBe("First");
    expect(history.edit([change(retitle("Second"))])).toBeNull();
    await vi.waitFor(() => {
      expect(tab.title(GOAL)).toBe("Second");
    });
    await settled(tab);
    history.undo();
    expect(title()).toBe("First");
    history.undo();
    expect(title()).toBe(original);
    history.redo();
    expect(title()).toBe("First");
    await vi.waitFor(() => {
      expect(tab.title(GOAL)).toBe("First");
    });
  });

  test("keeps an edit shown while the next one is made", async () => {
    const { tab, title } = await openHistory();
    const seen = new Set<string | undefined>();
    const first = tab.repository.enqueue(change(retitle("Kept")));
    const stop = tab.repository.subscribe(() => {
      seen.add(title());
    });
    const others: Promise<void>[] = [];
    for (let tick = 0; tick < 20; tick += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      others.push(
        tab.repository.enqueue(
          change({ command: "setGoalOutcome", goal: GOAL, outcome: `${tick}` }),
        ),
      );
    }
    await Promise.all([first, ...others]);
    stop();
    expect([...seen]).toEqual(["Kept"]);
  });

  test("refuses to undo over a later change", async () => {
    const { tab, history, title } = await openHistory();
    history.edit([change(retitle("Mine"))]);
    await tab.repository.enqueue(change(retitle("Theirs")));
    history.undo();
    expect(title()).toBe("Theirs");
    expect(history.state().canUndo).toBe(false);
    expect(tab.sync().lastRejection).not.toBeNull();
  });

  test("does not send a refused edit", async () => {
    const { tab, history } = await openHistory();
    await history.record(
      change({
        command: "setState",
        goal: `${STUDIO}/goal/missing`,
        state: "completed",
      }),
    );
    expect(tab.sync().pendingCount).toBe(0);
    expect(tab.sync().lastRejection).not.toBeNull();
    expect(history.state().canUndo).toBe(false);
  });

  test("restores a deletion", async () => {
    const { history, title } = await openHistory();
    const original = title();
    history.remove("Goal", [change({ command: "removeGoal", goal: GOAL })]);
    expect(title()).toBeUndefined();
    expect(history.state().deletion?.title).toBe("Goal");
    history.undoDeletion();
    expect(title()).toBe(original);
    expect(history.state().deletion).toBeNull();
  });

  test("creates a plan with a track on the same server", async () => {
    const { tab, history } = await openHistory();
    const created = history.createPlan();
    if (created.kind !== "created") {
      throw new Error(created.reason);
    }
    expect(serverNameOf(created.plan)).toBe(serverNameOf(STUDIO));
    expect(
      tablesOf(tab.repository.contents(), created.plan).trackOrder,
    ).toHaveLength(1);
    await settled(tab);
    history.undo();
    expect(tab.repository.contents().plans[created.plan]).toBeUndefined();
  });
});
