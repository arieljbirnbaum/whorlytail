import type { Browser, Locator, Page } from "@playwright/test";
import { z } from "zod";
import { fixedDateTime } from "../../src/domain/time.ts";
import type {
  BacklogCommand,
  CycleInterval,
} from "../../src/protocol/schema.generated.ts";
import type { OutboxEntry } from "../../src/replica/replica.ts";
import { expect, mockPwnedPasswords, test } from "../browser.ts";

const APP_PATH = "/app/";
const DEPLOYMENT = "whorlytail:/app/";
const TIME_ZONE = "Europe/Berlin";
const DAY_MS = 86_400_000;

const USERNAME = "ada";
const PASSWORD = "correct horse battery staple";
const PLAN = `whorlytail://${USERNAME}@whorlytail.test/plan/00000000-0000-4000-8000-000000000001`;
const TRACK = `${PLAN}/track/00000000-0000-4000-8000-000000000011`;
const WALL_TRACK = `${PLAN}/track/00000000-0000-4000-8000-000000000012`;
const CYCLE = `${PLAN}/cycle/00000000-0000-4000-8000-000000000101`;
const WALL_CYCLE = `${PLAN}/cycle/00000000-0000-4000-8000-000000000102`;
const FIRST_GOAL = `${PLAN}/goal/00000000-0000-4000-8000-000000001001`;
const SECOND_GOAL = `${PLAN}/goal/00000000-0000-4000-8000-000000001002`;

const inviteSchema = z.object({ invite: z.string() });
const versionSchema = z.object({ version: z.int() });
const snapshotSchema = z.object({
  version: z.int(),
  result: z.object({ goals: z.array(z.unknown()) }),
});
const logSchema = z.array(
  z.object({
    path: z.string(),
    command: z.string().nullable(),
    query: z.string().nullable(),
    status: z.int().nullable(),
    idempotencyKey: z.string().nullable(),
  }),
);

async function post(
  page: Page,
  origin: string,
  path: string,
  data: unknown,
): Promise<unknown> {
  const response = await page.request.post(path, {
    data,
    headers: { origin },
  });
  const body: unknown = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body;
}

function setGoal(goal: string, title: string): BacklogCommand {
  return { command: "setGoal", goal, title, description: "" };
}

function utcInterval(startMs: number, endMs: number): CycleInterval {
  return {
    startTime: fixedDateTime(startMs, "UTC"),
    endTime: fixedDateTime(endMs, "UTC"),
  };
}

async function sendAll(
  page: Page,
  origin: string,
  commands: readonly BacklogCommand[],
): Promise<void> {
  const { version } = versionSchema.parse(
    await post(page, origin, "/query", {
      plan: { plan: PLAN, query: "snapshot" },
    }),
  );
  for (const [offset, command] of commands.entries()) {
    await post(page, origin, "/rpc", {
      plan: {
        plan: PLAN,
        ...command,
        idempotencyKey: crypto.randomUUID(),
        version: version + offset,
      },
    });
  }
}

async function signUpWithPlan(page: Page, origin: string): Promise<void> {
  const { invite } = inviteSchema.parse(
    await post(page, origin, "/__test/reset", {}),
  );
  await post(page, origin, "/rpc", {
    account: {
      command: "signUp",
      username: USERNAME,
      password: PASSWORD,
      timeZone: TIME_ZONE,
      invite,
      deliverSessionAs: "cookie",
    },
  });
  const { version } = versionSchema.parse(
    await post(page, origin, "/query", { plans: { query: "listPlans" } }),
  );
  await post(page, origin, "/rpc", {
    plans: {
      command: "createPlan",
      plan: PLAN,
      name: "Studio",
      idempotencyKey: crypto.randomUUID(),
      version,
    },
  });
  const nowMs = Date.now();
  await sendAll(page, origin, [
    { command: "addTrack", track: TRACK, index: 0 },
    {
      command: "addCycle",
      cycle: CYCLE,
      track: TRACK,
      interval: utcInterval(nowMs - DAY_MS, nowMs + DAY_MS),
    },
    setGoal(FIRST_GOAL, "First goal"),
    setGoal(SECOND_GOAL, "Second goal"),
    {
      command: "setSchedule",
      placement: { goal: FIRST_GOAL, cycle: CYCLE },
    },
    {
      command: "setSchedule",
      placement: { goal: SECOND_GOAL, cycle: CYCLE },
    },
  ]);
}

function pill(page: Page): Locator {
  return page.locator(".wt-sync-pill");
}

function card(page: Page): Locator {
  return page.locator(`[data-cycle-card="${CYCLE}"]`);
}

async function openSynced(page: Page): Promise<void> {
  await page.goto(APP_PATH);
  await expect(card(page)).toContainText("First goal");
  await expect(pill(page)).toHaveCount(0);
}

/** Stores an edit as another tab would, then tells the open page about it. */
async function queueEdit(page: Page, command: BacklogCommand): Promise<string> {
  const idempotencyKey = crypto.randomUUID();
  const entry: OutboxEntry = {
    idempotencyKey,
    sequence: Date.now(),
    enqueuedAtMs: Date.now(),
    change: { scope: "plan", plan: PLAN, command },
  };
  await page.evaluate(
    async ({ name, entry }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("Cannot open the client's database"));
        };
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction("outbox", "readwrite");
        transaction.objectStore("outbox").put(entry);
        transaction.oncomplete = () => {
          resolve();
        };
        transaction.onabort = () => {
          reject(new Error("Cannot store the edit"));
        };
      });
      database.close();
      const channel = new BroadcastChannel(name);
      channel.postMessage(null);
      channel.close();
    },
    { name: DEPLOYMENT, entry },
  );
  return idempotencyKey;
}

async function serverGoals(page: Page, origin: string): Promise<string> {
  const snapshot = snapshotSchema.parse(
    await post(page, origin, "/query", {
      plan: { plan: PLAN, query: "snapshot" },
    }),
  );
  return JSON.stringify(snapshot.result.goals);
}

async function writeStatuses(
  page: Page,
  idempotencyKey: string,
): Promise<(number | null)[]> {
  const response = await page.request.get("/__test/log");
  return logSchema
    .parse(await response.json())
    .filter((entry) => entry.idempotencyKey === idempotencyKey)
    .map(({ status }) => status);
}

async function openSecondClient(
  browser: Browser,
  origin: string,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: origin,
    ignoreHTTPSErrors: true,
  });
  await mockPwnedPasswords(context);
  const page = await context.newPage();
  await post(page, origin, "/rpc", {
    account: {
      command: "logIn",
      username: USERNAME,
      password: PASSWORD,
      deliverSessionAs: "cookie",
    },
  });
  await openSynced(page);
  return page;
}

function requiredOrigin(baseURL: string | undefined): string {
  if (baseURL === undefined) {
    throw new Error("The integration project sets no baseURL");
  }
  return baseURL;
}

test("a signed-out client asks to log in and shows no sample plans", async ({
  page,
}) => {
  await page.goto(APP_PATH);
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(0);
  await expect(page.getByText("Simulated server")).toHaveCount(0);
});

test("an edit reaches the server and comes back to a new client", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = requiredOrigin(baseURL);
  await signUpWithPlan(page, origin);
  await openSynced(page);
  const key = await queueEdit(page, setGoal(FIRST_GOAL, "Edited goal"));
  await expect(card(page)).toContainText("Edited goal");
  await expect.poll(() => writeStatuses(page, key)).toEqual([200]);
  expect(await serverGoals(page, origin)).toContain("Edited goal");

  const context = await browser.newContext({
    baseURL: origin,
    ignoreHTTPSErrors: true,
    storageState: await page.context().storageState(),
  });
  await mockPwnedPasswords(context);
  const fresh = await context.newPage();
  await fresh.goto(APP_PATH);
  await expect(card(fresh)).toContainText("Edited goal");
  await context.close();
});

test("plans and unsent edits survive a reload without the server", async ({
  page,
  baseURL,
}) => {
  const origin = requiredOrigin(baseURL);
  await signUpWithPlan(page, origin);
  await openSynced(page);

  const api = /\/(query|rpc)$/;
  await page.route(api, (route) => route.abort());
  await page.reload();
  await expect(card(page)).toContainText("First goal");
  await expect(pill(page)).toContainText("Offline");
  const key = await queueEdit(page, setGoal(FIRST_GOAL, "Offline goal"));
  await expect(card(page)).toContainText("Offline goal");
  await expect(pill(page)).toContainText("Offline · 1 queued");

  await page.reload();
  await expect(card(page)).toContainText("Offline goal");
  await expect(pill(page)).toContainText("Offline · 1 queued");
  expect(await serverGoals(page, origin)).not.toContain("Offline goal");

  await page.unroute(api);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(pill(page)).toHaveCount(0);
  expect(await writeStatuses(page, key)).toEqual([200]);
  expect(await serverGoals(page, origin)).toContain("Offline goal");
});

test("an edit queued after the session expired is sent after logging in", async ({
  page,
  baseURL,
}) => {
  const origin = requiredOrigin(baseURL);
  await signUpWithPlan(page, origin);
  await openSynced(page);
  await page.context().clearCookies();
  const key = await queueEdit(page, setGoal(FIRST_GOAL, "Queued goal"));
  await expect(pill(page)).toContainText("1 queued");

  await page.reload();
  await expect(card(page)).toContainText("Queued goal");
  await page.getByLabel(`Password for ${USERNAME}`).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect.poll(() => writeStatuses(page, key)).toEqual([200]);
  await expect(pill(page)).toHaveCount(0);
  expect(await serverGoals(page, origin)).toContain("Queued goal");
});

test("edits to different goals from two clients both land", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = requiredOrigin(baseURL);
  await signUpWithPlan(page, origin);
  await openSynced(page);
  const other = await openSecondClient(browser, origin);

  const otherKey = await queueEdit(other, setGoal(SECOND_GOAL, "Theirs"));
  await expect.poll(() => writeStatuses(page, otherKey)).toEqual([200]);
  const key = await queueEdit(page, setGoal(FIRST_GOAL, "Mine"));
  await expect.poll(() => writeStatuses(page, key)).toEqual([412, 200]);

  await expect(card(page)).toContainText("Mine");
  await expect(card(page)).toContainText("Theirs");
  await expect(page.locator(".wt-conflict-card")).toHaveCount(0);
  await expect(pill(page)).toHaveCount(0);
  await other.context().close();
});

for (const { choice, kept, dropped } of [
  { choice: "Keep mine", kept: "Mine", dropped: "Theirs" },
  { choice: "Use server's", kept: "Theirs", dropped: "Mine" },
]) {
  test(`edits to one goal from two clients conflict until ${choice}`, async ({
    page,
    browser,
    baseURL,
  }) => {
    const origin = requiredOrigin(baseURL);
    await signUpWithPlan(page, origin);
    await openSynced(page);
    const other = await openSecondClient(browser, origin);

    const otherKey = await queueEdit(other, setGoal(FIRST_GOAL, "Theirs"));
    await expect.poll(() => writeStatuses(page, otherKey)).toEqual([200]);
    const key = await queueEdit(page, setGoal(FIRST_GOAL, "Mine"));

    const conflict = page.locator(".wt-conflict-card");
    await expect(conflict).toContainText("Mine");
    await expect(conflict).toContainText("Theirs");
    await expect(card(page)).toContainText("Theirs");
    expect(await writeStatuses(page, key)).toEqual([412]);

    await page.reload();
    await expect(conflict).toBeVisible();
    await page.getByRole("button", { name: choice }).click();
    await expect(conflict).toHaveCount(0);
    await expect(pill(page)).toHaveCount(0);
    await expect(card(page)).toContainText(kept);
    await expect.poll(() => serverGoals(page, origin)).toContain(kept);
    expect(await serverGoals(page, origin)).not.toContain(dropped);
    await other.context().close();
  });
}

test.describe("in a browser far from the plan's time zone", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("a wall time lines up with the same instant in UTC", async ({
    page,
    baseURL,
  }) => {
    const origin = requiredOrigin(baseURL);
    await signUpWithPlan(page, origin);
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + DAY_MS).toISOString().slice(0, 10);
    // Kolkata has kept one offset, +05:30, since 1945.
    const wall = (date: string) => ({
      wall: { local: `${date}T05:30:00`, timeZone: "Asia/Kolkata" },
    });
    await sendAll(page, origin, [
      {
        command: "setCycleInterval",
        cycle: CYCLE,
        interval: utcInterval(Date.parse(today), Date.parse(tomorrow)),
      },
      { command: "addTrack", track: WALL_TRACK, index: 1 },
      {
        command: "addCycle",
        cycle: WALL_CYCLE,
        track: WALL_TRACK,
        interval: { startTime: wall(today), endTime: wall(tomorrow) },
      },
    ]);
    await openSynced(page);
    const fixedBox = await card(page).boundingBox();
    const wallBox = await page
      .locator(`[data-cycle-card="${WALL_CYCLE}"]`)
      .boundingBox();
    expect(fixedBox).not.toBeNull();
    expect(wallBox?.y).toBeCloseTo(fixedBox?.y ?? Number.NaN, 0);
    expect(wallBox?.height).toBeCloseTo(fixedBox?.height ?? Number.NaN, 0);
  });
});
