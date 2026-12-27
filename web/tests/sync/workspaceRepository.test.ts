import { describe, expect, test, vi } from "vitest";
import type { BacklogCommand } from "../../src/domain/types.ts";
import { SEED } from "../../src/preview/seed.ts";
import type { WireReply } from "../../src/protocol/transport.ts";
import {
  createWorld,
  GOAL,
  isWrite,
  NOW,
  openTab,
  retitle,
  serverTitle,
  type Tab,
  type World,
} from "./harness.ts";

const STUDIO = SEED.plans.studio;
const ORIGINAL = "Land calendar preview";
const UNREACHABLE: WireReply = { kind: "unreachable" };

function failure(status: number, error: unknown): WireReply {
  return {
    kind: "reply",
    status,
    body: { error },
    retryAfterSeconds: null,
  };
}

function edit(tab: Tab, command: BacklogCommand): Promise<void> {
  return tab.repository.enqueue({ scope: "plan", plan: STUDIO, command });
}

async function settled(tab: Tab): Promise<void> {
  await vi.waitFor(() => {
    expect(tab.sync().isActive).toBe(false);
  });
}

async function openSynced(world: World): Promise<Tab> {
  const tab = openTab(world);
  await tab.repository.start();
  await settled(tab);
  expect(tab.sync().status).toBe("idle");
  return tab;
}

describe("reading", () => {
  test("a first load fills the workspace from the server", async () => {
    const tab = openTab(createWorld("ada"));
    await tab.repository.start();
    expect(tab.sync().isWorkspaceKnown).toBe(false);
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      isWorkspaceKnown: true,
      lastSyncedAt: NOW,
      pendingCount: 0,
    });
    expect(tab.workspace()?.tracks).toHaveLength(5);
  });

  test("focus during the first load does not read everything twice", async () => {
    const world = createWorld("ada");
    const tab = openTab(world);
    const starting = tab.repository.start();
    tab.emit("focus");
    await starting;
    tab.emit("focus");
    await settled(tab);
    const profileReads = world.exchanges.filter(
      ({ request }) => "profile" in request,
    );
    expect(profileReads).toHaveLength(1);
  });

  test("a connection lost during a sync shows once the sync ends", async () => {
    const tab = openTab(createWorld("ada"));
    await tab.repository.start();
    tab.emit("offline");
    await settled(tab);
    expect(tab.sync().status).toBe("offline");
    tab.emit("online");
    await settled(tab);
    expect(tab.sync().status).toBe("idle");
  });

  test("a connection that comes back during a sync ends idle", async () => {
    const tab = openTab(createWorld("ada"));
    await tab.repository.start();
    tab.emit("offline");
    tab.emit("online");
    await settled(tab);
    expect(tab.sync().status).toBe("idle");
  });

  test("a reload shows stored plans before the server answers", async () => {
    const world = createWorld("ada");
    await openSynced(world);
    world.interfere = () => UNREACHABLE;
    const reloaded = openTab(world);
    await reloaded.repository.start();
    expect(reloaded.workspace()?.tracks).toHaveLength(5);
    await settled(reloaded);
    expect(reloaded.sync().status).toBe("offline");
    expect(reloaded.workspace()?.tracks).toHaveLength(5);
  });

  test("an unchanged workspace is not sent again", async () => {
    const world = createWorld("ada");
    await openSynced(world);
    world.exchanges.length = 0;
    await openSynced(world);
    const results = world.exchanges.filter(
      ({ request, reply }) =>
        !("profile" in request) &&
        reply.kind === "reply" &&
        JSON.stringify(reply.body).includes('"result"'),
    );
    expect(results).toEqual([]);
  });
});

describe("the outbox", () => {
  test("an edit shows at once and reaches the server", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    await edit(tab, retitle("Renamed"));
    expect(tab.title(GOAL)).toBe("Renamed");
    await settled(tab);
    expect(tab.sync().pendingCount).toBe(0);
    expect(serverTitle(world)).toBe("Renamed");
  });

  test("offline edits survive a reload and then drain in order", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    tab.emit("offline");
    await edit(tab, retitle("First"));
    await edit(tab, retitle("Second"));
    expect(tab.sync()).toMatchObject({ status: "offline", pendingCount: 2 });
    await tab.repository.stop();

    world.interfere = () => UNREACHABLE;
    const reloaded = openTab(world);
    await reloaded.repository.start();
    expect(reloaded.title(GOAL)).toBe("Second");
    await settled(reloaded);
    expect(reloaded.sync()).toMatchObject({
      status: "offline",
      pendingCount: 2,
    });

    world.interfere = () => null;
    world.exchanges.length = 0;
    reloaded.emit("online");
    await settled(reloaded);
    expect(reloaded.sync()).toMatchObject({ status: "idle", pendingCount: 0 });
    expect(serverTitle(world)).toBe("Second");
    expect(world.exchanges.filter(isWrite)).toHaveLength(2);
  });

  test("a lost reply is retried under the same key and applied once", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = (request, answer) => {
      if ("plan" in request && "command" in request.plan) {
        answer();
        return UNREACHABLE;
      }
      return null;
    };
    await edit(tab, {
      command: "appendCycleRemark",
      cycle: SEED.cycles.today,
      remark: { atMs: 1, text: "Once" },
    });
    await settled(tab);
    expect(tab.sync()).toMatchObject({ status: "offline", pendingCount: 1 });

    world.interfere = () => null;
    tab.repository.retry();
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      pendingCount: 0,
      conflicts: [],
    });
    const keys = world.exchanges
      .filter(isWrite)
      .map(({ request }) =>
        "plan" in request && "idempotencyKey" in request.plan
          ? request.plan.idempotencyKey
          : null,
      );
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    expect(
      world.server.state().plans[STUDIO]?.tables.cycleReviews[SEED.cycles.today]
        ?.remarks,
    ).toHaveLength(1);
  });

  test("a new plan and an edit inside it are sent in turn", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    const plan =
      "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000009";
    tab.emit("offline");
    await tab.repository.enqueue({
      scope: "plans",
      command: { command: "createPlan", plan, name: "Fresh" },
    });
    await tab.repository.enqueue({
      scope: "plan",
      plan,
      command: { command: "addTrack", track: `${plan}/track/1`, index: 0 },
    });
    expect(tab.workspace()?.tracks).toHaveLength(6);
    tab.emit("online");
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      pendingCount: 0,
      conflicts: [],
    });
    expect(world.server.state().plans[plan]?.tables.trackOrder).toHaveLength(1);
  });

  test("an edit that changes nothing is not sent", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    await edit(tab, {
      command: "setState",
      goal: GOAL,
      state: "inProgress",
    });
    expect(tab.sync().pendingCount).toBe(0);
  });
});

describe("failures", () => {
  test("missing server settings are not shown as a lost connection", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = () => ({ kind: "misconfigured" });
    tab.repository.retry();
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "error",
      cause: "misconfigured",
      retryAfterMs: 1_000,
    });
  });

  test("an edit that the server can never read is given up", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = (request) =>
      "plan" in request && "command" in request.plan
        ? failure(404, { planNotFound: STUDIO })
        : null;
    await edit(tab, retitle("Lost"));
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      pendingCount: 0,
      lastRejection: { reason: "The plan no longer exists" },
    });
    expect(tab.title(GOAL)).toBe(ORIGINAL);
  });

  test("backoff doubles until a sync succeeds", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = () => failure(500, { internal: {} });
    tab.repository.retry();
    const delays: number[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await settled(tab);
      expect(tab.sync()).toMatchObject({
        status: "error",
        cause: "server",
      });
      const [timer] = tab.timers.splice(0);
      delays.push(timer?.delayMs ?? 0);
      timer?.run();
    }
    expect(delays).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000,
    ]);
    world.interfere = () => null;
    tab.repository.retry();
    await vi.waitFor(() => {
      expect(tab.sync().status).toBe("idle");
    });
  });

  test("a signed-out session keeps the data and the edits", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = () => failure(401, { sessionExpired: {} });
    await edit(tab, retitle("Kept"));
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "unauthenticated",
      pendingCount: 1,
    });
    expect(tab.title(GOAL)).toBe("Kept");
    expect(tab.timers).toEqual([]);

    world.interfere = () => null;
    tab.emit("focus");
    await settled(tab);
    expect(tab.sync().status).toBe("idle");
    expect(serverTitle(world)).toBe("Kept");
  });

  test("a rate limit is waited out, even against Retry", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.interfere = () =>
      failure(429, {
        rateLimited: { retryAfterSeconds: 12, scope: "account" },
      });
    tab.repository.retry();
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "error",
      cause: "rateLimited",
      retryAfterMs: 12_000,
    });
    world.interfere = () => null;
    world.exchanges.length = 0;
    tab.repository.retry();
    tab.emit("online");
    expect(tab.sync().isActive).toBe(false);
    expect(world.exchanges).toEqual([]);
    tab.timers[0]?.run();
    await settled(tab);
    expect(tab.sync().status).toBe("idle");
  });

  test("a refused edit alone is rolled back", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    const interval = {
      startTime: { wall: { local: "2027-01-01T00:00:00", timeZone: "UTC" } },
      endTime: { wall: { local: "2027-01-08T00:00:00", timeZone: "UTC" } },
    };
    const newCycle = (cycle: string): BacklogCommand => ({
      command: "addCycle",
      cycle,
      track: SEED.tracks.studioWeek,
      interval,
    });
    world.server.editElsewhere(STUDIO, newCycle(`${STUDIO}/cycle/theirs`));
    tab.emit("offline");
    await edit(tab, newCycle(`${STUDIO}/cycle/ours`));
    await edit(tab, retitle("Still sent"));
    tab.emit("online");
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      pendingCount: 0,
      conflicts: [],
      lastRejection: { reason: "It overlaps another cycle" },
    });
    expect(serverTitle(world)).toBe("Still sent");
    const cycles = tab.workspace()?.cycles.map(({ cycle }) => cycle);
    expect(cycles).toContain(`${STUDIO}/cycle/theirs`);
    expect(cycles).not.toContain(`${STUDIO}/cycle/ours`);
    tab.repository.dismissRejection();
    expect(tab.sync().lastRejection).toBeNull();
  });
});

describe("version mismatches", () => {
  test("edits to other rows are replayed silently", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.server.editElsewhere(STUDIO, {
      command: "setState",
      goal: SEED.goals.review,
      state: "completed",
    });
    await edit(tab, retitle("Mine"));
    await settled(tab);
    expect(
      world.exchanges.some(
        ({ reply }) => reply.kind === "reply" && reply.status === 412,
      ),
    ).toBe(true);
    expect(tab.sync()).toMatchObject({ status: "idle", conflicts: [] });
    expect(serverTitle(world)).toBe("Mine");
    expect(
      tab.workspace()?.goals.find(({ goal }) => goal === SEED.goals.review)
        ?.state,
    ).toBe("completed");
  });

  async function openConflicted(world: World): Promise<Tab> {
    const tab = await openSynced(world);
    world.server.editElsewhere(STUDIO, retitle("Theirs"));
    tab.emit("offline");
    await edit(tab, retitle("Mine"));
    await edit(tab, {
      command: "setState",
      goal: GOAL,
      state: "completed",
    });
    await edit(tab, {
      command: "setState",
      goal: SEED.goals.review,
      state: "completed",
    });
    tab.emit("online");
    await settled(tab);
    return tab;
  }

  test("a collision parks the edit, with later edits to its row", async () => {
    const world = createWorld("ada");
    const tab = await openConflicted(world);
    expect(tab.title(GOAL)).toBe("Theirs");
    expect(tab.sync()).toMatchObject({ status: "conflict", pendingCount: 0 });
    expect(tab.sync().conflicts).toHaveLength(1);
    expect(tab.sync().conflicts[0]).toMatchObject({
      subject: "Theirs",
      mine: [
        { label: "Title", value: "Mine" },
        { label: "State", value: "Completed" },
      ],
      server: [
        { label: "Title", value: "Theirs" },
        { label: "State", value: "In progress" },
      ],
    });
    expect(
      world.server.state().plans[STUDIO]?.tables.goals[SEED.goals.review]
        ?.state,
    ).toBe("completed");

    const reloaded = await (async () => {
      const next = openTab(world);
      await next.repository.start();
      await settled(next);
      return next;
    })();
    expect(reloaded.sync().conflicts).toHaveLength(1);
  });

  test("Keep mine sends the parked edits again", async () => {
    const world = createWorld("ada");
    const tab = await openConflicted(world);
    const [conflict] = tab.sync().conflicts;
    await tab.repository.resolveConflict(conflict?.id ?? "", "mine");
    await settled(tab);
    expect(tab.sync()).toMatchObject({ status: "idle", conflicts: [] });
    expect(serverTitle(world)).toBe("Mine");
  });

  test("Use server's drops them", async () => {
    const world = createWorld("ada");
    const tab = await openConflicted(world);
    const [conflict] = tab.sync().conflicts;
    await tab.repository.resolveConflict(conflict?.id ?? "", "server");
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      conflicts: [],
      pendingCount: 0,
    });
    expect(tab.title(GOAL)).toBe("Theirs");
    expect(serverTitle(world)).toBe("Theirs");
  });

  test("the same edit made elsewhere is not a conflict", async () => {
    const world = createWorld("ada");
    const tab = await openSynced(world);
    world.server.editElsewhere(STUDIO, retitle("Agreed"));
    await edit(tab, retitle("Agreed"));
    await settled(tab);
    expect(tab.sync()).toMatchObject({ status: "idle", conflicts: [] });
    expect(serverTitle(world)).toBe("Agreed");
    expect(tab.title(GOAL)).toBe("Agreed");
  });
});

describe("accounts", () => {
  test("another account never sees or sends the first one's edits", async () => {
    const ada = createWorld("ada");
    const first = await openSynced(ada);
    first.emit("offline");
    await edit(first, retitle("Ada's"));
    await first.repository.stop();

    const eve: World = {
      ...createWorld("eve"),
      databaseName: ada.databaseName,
    };
    const second = await openSynced(eve);
    expect(second.title(GOAL)).toBe(ORIGINAL);
    expect(eve.exchanges.filter(isWrite)).toEqual([]);
    await second.repository.stop();

    const again = await openSynced(ada);
    expect(again.title(GOAL)).toBe("Ada's");
    expect(serverTitle(ada)).toBe("Ada's");
  });
});

test("two tabs share the stored edits", async () => {
  const world = createWorld("ada");
  const first = await openSynced(world);
  const second = await openSynced(world);
  second.emit("offline");
  await edit(second, retitle("From the second tab"));
  first.emit("elsewhere");
  await vi.waitFor(() => {
    expect(first.title(GOAL)).toBe("From the second tab");
    expect(serverTitle(world)).toBe("From the second tab");
  });
});
