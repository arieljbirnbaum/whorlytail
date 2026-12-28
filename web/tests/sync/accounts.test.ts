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
const EMAIL = "grace@example.com";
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
    const problem = await tab.accounts.logIn({
      username: "ada",
      password: PASSWORD,
    });
    expect(problem).toBeNull();
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "idle",
      account: { kind: "present", username: "ada" },
    });
    expect(tab.workspace()?.tracks).toHaveLength(5);
  });

  test("with a wrong password changes nothing", async () => {
    const tab = await open(createSignedOutWorld());
    const problem = await tab.accounts.logIn({
      username: "ada",
      password: "wrong",
    });
    expect(problem).toEqual({
      kind: "form",
      message: "Wrong username or password.",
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

    expect(await tab.accounts.signOut(1)).toEqual({ kind: "signedOut" });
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
    expect(await tab.accounts.signOut(0)).toEqual({ kind: "signedOut" });
    expect(await storedRows(world)).toEqual([]);
  });

  test("changes nothing while the server can't end the session", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.interfere = () => UNREACHABLE;
    expect(await tab.accounts.signOut(0)).toMatchObject({
      kind: "failed",
      problem: { kind: "form" },
    });
    expect(tab.sync().account).toEqual({ kind: "present", username: "ada" });
    expect(tab.workspace()?.tracks).toHaveLength(5);
  });

  test("during a sync leaves nothing of its answers behind", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    tab.repository.retry();
    await tab.accounts.signOut(0);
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

    await reloaded.accounts.logIn({ username: "ada", password: PASSWORD });
    await settled(reloaded);
    expect(reloaded.sync()).toMatchObject({ status: "idle", pendingCount: 0 });
    expect(serverTitle(world)).toBe("Queued");
  });

  test("lets no other account in before a sign-out", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.server.expireSession();
    await rename(tab, "Ada's");
    await settled(tab);
    world.exchanges.length = 0;

    expect(await tab.accounts.signUp(NEWCOMER, EMAIL)).toMatchObject({
      kind: "failed",
      problem: { message: expect.stringContaining("Sign out first") },
    });
    expect(world.exchanges).toEqual([]);
    expect(tab.sync()).toMatchObject({
      account: { kind: "present", username: "ada" },
      pendingCount: 1,
    });
  });

  test("gives nothing to another account whose session took its place", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    world.server.expireSession();
    await rename(tab, "Ada's");
    await settled(tab);
    signUpElsewhere(world);
    world.exchanges.length = 0;

    tab.repository.retry();
    await settled(tab);
    expect(tab.sync()).toMatchObject({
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

describe("signing out with edits that nobody agreed to lose", () => {
  test("asks before it ends the session", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    const other = await open(world);
    world.interfere = (request) => ("plan" in request ? UNREACHABLE : null);
    await rename(other, "From the other tab");
    await settled(other);

    expect(await tab.accounts.signOut(0)).toEqual({ kind: "unsentEdits" });
    expect(world.server.state().session).toBe("ada");
    expect(tab.sync().pendingCount).toBe(1);
    expect(await tab.accounts.signOut(1)).toEqual({ kind: "signedOut" });
  });

  test("keeps an edit made while the server ends the session", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    let edit = Promise.resolve();
    world.interfere = (request) => {
      if ("logOut" in request) {
        edit = rename(tab, "Too late");
      }
      return null;
    };
    expect(await tab.accounts.signOut(0)).toEqual({ kind: "unsentEdits" });
    await edit;
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      status: "unauthenticated",
      account: { kind: "present", username: "ada" },
      pendingCount: 1,
    });

    expect(await tab.accounts.signOut(1)).toEqual({ kind: "signedOut" });
    expect(await storedRows(world)).toEqual([]);
  });

  test("keeps a new edit that replaced a conflict during log-out", async () => {
    const world = createWorld("ada");
    const tab = await open(world);
    const other = await open(world);
    world.server.editElsewhere("ada", SEED.plans.studio, retitle("Theirs"));
    tab.emit("offline");
    await rename(tab, "Mine");
    tab.emit("online");
    await settled(tab);
    const [conflict] = tab.sync().conflicts;
    expect(conflict).toBeDefined();

    let release = (): void => {};
    world.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const signingOut = tab.accounts.signOut(1);
    await other.repository.resolveConflict(conflict?.id ?? "", "server");
    world.interfere = (request) => ("plan" in request ? UNREACHABLE : null);
    await rename(other, "New edit");
    release();

    expect(await signingOut).toEqual({ kind: "unsentEdits" });
    expect(world.server.state().session).toBe("ada");
    await settled(tab);
    expect(tab.sync()).toMatchObject({
      account: { kind: "present", username: "ada" },
      pendingCount: 1,
      conflicts: [],
    });
    expect(tab.title(GOAL)).toBe("New edit");
  });
});

/** Another client that shares the session cookie, but not the storage. */
function signUpElsewhere(world: World): void {
  world.server.answer({
    account: { command: "signUp", ...NEWCOMER, deliverSessionAs: "cookie" },
  });
}

describe("other tabs", () => {
  test("follow a sign-out and a log-in", async () => {
    const world = createWorld("ada");
    const first = await open(world);
    const second = await open(world);

    await first.accounts.signOut(0);
    second.emit("elsewhere");
    await vi.waitFor(() => {
      expect(second.sync().account).toEqual({ kind: "absent" });
    });
    expect(second.workspace()?.tracks).toEqual([]);

    await first.accounts.logIn({ username: "ada", password: PASSWORD });
    second.emit("elsewhere");
    await vi.waitFor(() => {
      expect(second.sync()).toMatchObject({
        status: "idle",
        account: { kind: "present", username: "ada" },
      });
    });
    expect(second.workspace()?.tracks).toHaveLength(5);
  });

  test("resume together when one of them logs in again", async () => {
    const world = createWorld("ada");
    const first = await open(world);
    const second = await open(world);
    world.server.expireSession();
    for (const tab of [first, second]) {
      tab.repository.retry();
      await settled(tab);
      expect(tab.sync().status).toBe("unauthenticated");
    }
    await first.accounts.logIn({ username: "ada", password: PASSWORD });
    second.emit("elsewhere");
    await vi.waitFor(() => {
      expect(second.sync().status).toBe("idle");
    });
  });

  test("never store an edit for the account that another tab changed to", async () => {
    const world = createWorld("ada");
    const stale = await open(world);
    const other = await open(world);
    await other.accounts.signOut(0);
    await other.accounts.signUp(NEWCOMER, EMAIL);
    await settled(other);

    await rename(stale, "Ada's");
    await settled(stale);
    expect(stale.sync()).toMatchObject({
      account: { kind: "present", username: "grace" },
      pendingCount: 0,
    });
    expect(JSON.stringify(world.exchanges)).not.toContain("Ada's");
  });

  test("never resolve a conflict of the account that another tab changed to", async () => {
    const world = createWorld("ada");
    const stale = await open(world);
    world.server.editElsewhere("ada", SEED.plans.studio, retitle("Theirs"));
    stale.emit("offline");
    await rename(stale, "Mine");
    stale.emit("online");
    await settled(stale);
    const [conflict] = stale.sync().conflicts;
    expect(conflict).toBeDefined();

    const other = await open(world);
    await other.accounts.signOut(1);
    await other.accounts.signUp(NEWCOMER, EMAIL);
    await settled(other);

    // The same conflict identifier in the new account's storage.
    const database = await openDB(world.databaseName);
    await database.put("conflicts", {
      id: conflict?.id ?? "",
      parkedAtMs: 0,
      changes: [],
      rows: [],
    });
    database.close();

    await stale.repository.resolveConflict(conflict?.id ?? "", "server");
    const reopened = await openDB(world.databaseName);
    expect(await reopened.count("conflicts")).toBe(1);
    reopened.close();
  });

  test("never sign out the account that another tab changed to", async () => {
    const world = createWorld("ada");
    const stale = await open(world);
    const other = await open(world);
    await other.accounts.signOut(0);
    await other.accounts.signUp(NEWCOMER, EMAIL);

    expect(await stale.accounts.signOut(0)).toMatchObject({ kind: "failed" });
    expect(world.server.state().session).toBe("grace");
  });

  test("never mail an address for the account that another tab changed to", async () => {
    const world = createWorld("ada");
    const stale = await open(world);
    const other = await open(world);
    await other.accounts.signOut(0);
    await other.accounts.signUp(NEWCOMER, EMAIL);
    const { mail } = world.server.state();

    expect(
      await stale.accounts.requestEmailChange("ada", "ada@example.com"),
    ).toMatchObject({ kind: "form" });
    expect(world.server.state().mail).toEqual(mail);
  });
});

describe("a new account", () => {
  async function signUp(world: World): Promise<Tab> {
    const tab = await open(world);
    await tab.accounts.signUp(NEWCOMER, EMAIL);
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

  test("asks the server to mail its address", async () => {
    const world = createEmptyWorld();
    const tab = await open(world);
    expect(await tab.accounts.signUp(NEWCOMER, EMAIL)).toEqual({
      kind: "signedUp",
      verification: {
        username: NEWCOMER.username,
        email: EMAIL,
        isSent: true,
        problem: null,
      },
    });
    expect(world.server.state().mail).toMatchObject([
      { kind: "verifyEmail", username: NEWCOMER.username, address: EMAIL },
    ]);
  });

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

  test("asks for no other starter plan once it is gone", async () => {
    const world = createEmptyWorld();
    await signUp(world);
    world.exchanges.length = 0;
    world.interfere = (request) =>
      "plans" in request && "query" in request.plans
        ? {
            kind: "reply",
            status: 200,
            body: { result: [], version: accountOf(world).version },
            retryAfterSeconds: null,
          }
        : null;
    const elsewhere = { ...world, databaseName: `${world.databaseName}-2` };
    const tab = await open(elsewhere);
    expect(tab.sync().status).toBe("idle");
    expect(
      world.exchanges.filter(
        ({ request }) => "plans" in request && "command" in request.plans,
      ),
    ).toHaveLength(1);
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
