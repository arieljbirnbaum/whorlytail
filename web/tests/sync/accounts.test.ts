import { openDB } from "idb";
import { describe, expect, test, vi } from "vitest";
import type { BacklogCommand } from "../../src/domain/types.ts";
import { SEED } from "../../src/preview/seed.ts";
import type { WireReply } from "../../src/protocol/transport.ts";
import {
  accountOf,
  createWorld,
  GOAL,
  INVITE,
  isWrite,
  openTab,
  PASSWORD,
  retitle,
  SERVER_NAME,
  serverTitle,
  type Tab,
  type World,
} from "./harness.ts";

const UNREACHABLE: WireReply = { kind: "unreachable" };
const NEWCOMER = {
  username: "grace",
  password: PASSWORD,
  timeZone: "Europe/Berlin",
  invite: INVITE,
};

async function settled(tab: Tab): Promise<void> {
  await vi.waitFor(() => {
    expect(tab.sync().isActive).toBe(false);
  });
}

async function open(world: World): Promise<Tab> {
  const tab = openTab(world);
  await tab.repository.start();
  await settled(tab);
  return tab;
}

function rename(tab: Tab, title: string): Promise<void> {
  return tab.repository.enqueue({
    scope: "plan",
    plan: SEED.plans.studio,
    command: retitle(title),
  });
}

async function storedRows(world: World): Promise<readonly unknown[]> {
  const database = await openDB(world.databaseName);
  const rows = await Promise.all(
    [...database.objectStoreNames].map((name) => database.getAll(name)),
  );
  database.close();
  return rows.flat();
}

function createSignedOutWorld(): World {
  const world = createWorld("ada");
  world.server.expireSession();
  return world;
}

describe("starting", () => {
  test("without a session, no account is present", async () => {
    const tab = await open(createSignedOutWorld());
    expect(tab.sync().account).toEqual({ kind: "absent" });
  });

  test("without an answer, it stays open whether there is a session", async () => {
    const world = createWorld("ada");
    world.interfere = () => UNREACHABLE;
    const tab = await open(world);
    expect(tab.sync()).toMatchObject({
      status: "offline",
      account: { kind: "unknown" },
    });
    world.interfere = () => null;
    tab.repository.retry();
    await settled(tab);
    expect(tab.sync().account).toEqual({ kind: "present", username: "ada" });
  });
});

describe("logging in", () => {
  test("loads the account's workspace", async () => {
    const tab = await open(createSignedOutWorld());
    const outcome = await tab.repository.logIn({
      username: "ada",
      password: PASSWORD,
    });
    expect(outcome).toEqual({ kind: "accepted" });
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      account: { kind: "present", username: "ada" },
    });
    expect(tab.workspace()?.tracks).toHaveLength(5);
  });

  test("with a wrong password changes nothing", async () => {
    const tab = await open(createSignedOutWorld());
    const outcome = await tab.repository.logIn({
      username: "ada",
      password: "wrong",
    });
    expect(outcome).toEqual({
      kind: "rejected",
      rejection: "invalidCredentials",
    });
    expect(tab.sync().account).toEqual({ kind: "absent" });
  });
});

describe("signing out", () => {
  test("ends the session and empties L1 and L2, unsent edits too", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.interfere = (request) => ("plan" in request ? UNREACHABLE : null);
    await rename(tab, "Unsent");
    await settled(tab);
    expect(tab.sync().pendingCount).toBe(1);
    expect(await storedRows(world)).not.toEqual([]);

    expect(await tab.repository.signOut()).toEqual({ kind: "accepted" });
    expect(world.server.state().session).toBeNull();
    expect(tab.sync()).toMatchObject({
      status: "unauthenticated",
      account: { kind: "absent" },
      pendingCount: 0,
    });
    expect(tab.workspace()).toMatchObject({
      plans: [],
      tracks: [],
      cycles: [],
      goals: [],
    });
    expect(await storedRows(world)).toEqual([]);
  });

  test("works on a session that has expired already", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.server.expireSession();
    expect(await tab.repository.signOut()).toEqual({ kind: "accepted" });
    expect(await storedRows(world)).toEqual([]);
  });

  test("changes nothing while the server can't end the session", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.interfere = () => UNREACHABLE;
    expect(await tab.repository.signOut()).toEqual({ kind: "unreachable" });
    expect(tab.sync().account).toEqual({ kind: "present", username: "ada" });
    expect(tab.workspace()?.tracks).toHaveLength(5);
  });

  test("during a sync leaves nothing of its answers behind", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    tab.repository.retry();
    await tab.repository.signOut();
    await settled(tab);
    expect(tab.sync().account).toEqual({ kind: "absent" });
    expect(await storedRows(world)).toEqual([]);
  });
});

describe("an expired session", () => {
  test("keeps queued edits and sends them after logging in again", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.server.expireSession();
    await rename(tab, "Queued");
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "unauthenticated",
      account: { kind: "present", username: "ada" },
      pendingCount: 1,
    });

    const reloaded = await open(world);
    expect(reloaded.title(GOAL)).toBe("Queued");
    expect(reloaded.sync().pendingCount).toBe(1);

    await reloaded.repository.logIn({ username: "ada", password: PASSWORD });
    await settled(reloaded);
    expect(reloaded.sync()).toMatchObject({ status: "idle", pendingCount: 0 });
    expect(serverTitle(world)).toBe("Queued");
  });

  test("gives nothing to another account that logs in", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.server.expireSession();
    await rename(tab, "Ada's");
    await settled(tab);
    world.exchanges.length = 0;

    await tab.repository.signUp(NEWCOMER);
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      account: { kind: "present", username: "grace" },
      pendingCount: 0,
    });
    expect(tab.title(GOAL)).toBeUndefined();
    expect(JSON.stringify(await storedRows(world))).not.toContain("Ada's");
    expect(JSON.stringify(world.exchanges.filter(isWrite))).not.toContain(
      "Ada's",
    );
  });
});

describe("other tabs", () => {
  test("follow a sign-out and a log-in", async () => {
    const world = createWorld("ada");
    const first = await open(world);
    const second = await open(world);

    await first.repository.signOut();
    second.emit("elsewhere");
    await vi.waitFor(() => {
      expect(second.sync().account).toEqual({ kind: "absent" });
    });
    expect(second.workspace()?.tracks).toEqual([]);

    await first.repository.logIn({ username: "ada", password: PASSWORD });
    second.emit("elsewhere");
    await vi.waitFor(() => {
      expect(second.sync()).toMatchObject({
        status: "idle",
        account: { kind: "present", username: "ada" },
      });
    });
    expect(second.workspace()?.tracks).toHaveLength(5);
  });
});

describe("a new account", () => {
  async function signUp(world: World): Promise<Tab> {
    const tab = await open(world);
    await tab.repository.signUp(NEWCOMER);
    await settled(tab);
    return tab;
  }

  function createEmptyWorld(): World {
    return { ...createSignedOutWorld(), username: NEWCOMER.username };
  }

  function expectStarterPlan(world: World, tab: Tab): void {
    expect(tab.sync()).toMatchObject({ status: "idle", pendingCount: 0 });
    expect(tab.workspace()?.plans).toMatchObject([{ name: "My Plan" }]);
    expect(tab.workspace()?.tracks.map(({ scale }) => scale)).toEqual([
      "year",
      "month",
      "week",
      "day",
    ]);
    expect(Object.keys(accountOf(world).listings)).toHaveLength(1);
  }

  test("starts with My Plan and its four tracks", async () => {
    const world = createEmptyWorld();
    const tab = await signUp(world);
    expectStarterPlan(world, tab);
    expect(tab.workspace()?.plans[0]?.plan).toMatch(
      new RegExp(`^whorlytail://grace@${SERVER_NAME}/plan/`),
    );
  });

  test("gets no second plan from another device", async () => {
    const world = createEmptyWorld();
    await signUp(world);
    const elsewhere = { ...world, databaseName: `${world.databaseName}-2` };
    expectStarterPlan(world, await open(elsewhere));
  });

  test.each([
    ["the plan", "plans"],
    ["the tracks", "plan"],
  ])("recovers when the reply about %s is lost", async (_name, scope) => {
    const world = createEmptyWorld();
    world.interfere = (request, answer) => {
      if (scope in request && !JSON.stringify(request).includes('"query"')) {
        answer();
        return UNREACHABLE;
      }
      return null;
    };
    const tab = await signUp(world);
    expect(tab.sync().status).toBe("offline");
    world.interfere = () => null;
    tab.repository.retry();
    await settled(tab);
    expectStarterPlan(world, tab);
  });

  test("gets its tracks when the first attempt stopped after the plan", async () => {
    const world = createEmptyWorld();
    world.interfere = (request) =>
      "plan" in request && "command" in request.plan ? UNREACHABLE : null;
    const tab = await signUp(world);
    expect(tab.workspace()?.tracks).toEqual([]);
    world.interfere = () => null;
    expectStarterPlan(world, await open(world));
  });

  test("keeps a plan list that its owner emptied of tracks", async () => {
    const world = createEmptyWorld();
    const tab = await signUp(world);
    const plan = tab.workspace()?.plans[0]?.plan ?? "";
    const { cycles, tracks } = tab.workspace() ?? { cycles: [], tracks: [] };
    const commands: readonly BacklogCommand[] = [
      ...cycles.map(
        ({ cycle }): BacklogCommand => ({ command: "removeCycle", cycle }),
      ),
      ...tracks.map(
        ({ track }): BacklogCommand => ({ command: "removeTrack", track }),
      ),
    ];
    for (const command of commands) {
      await tab.repository.enqueue({ scope: "plan", plan, command });
    }
    await settled(tab);
    const reopened = await open(world);
    expect(reopened.sync().status).toBe("idle");
    expect(reopened.workspace()?.tracks).toEqual([]);
  });
});
