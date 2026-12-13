import { randomUUID } from "node:crypto";
import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

const invite = "test-invite";
const password = "long-enough-password";
const nextPassword = "another-long-password";
const zone = "Europe/Berlin";

test.beforeEach(async ({ page, request }) => {
  const reset = await request.post("/__test/reset");
  expect(reset.ok()).toBe(true);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("signs up, edits a backlog, and signs back in", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "1",
  );
  await page
    .getByRole("article")
    .getByLabel("State")
    .selectOption("inProgress");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "2",
  );
  const description = page.getByRole("article").getByLabel("Description");
  await description.fill("Second");
  await description.blur();
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "3",
  );
  await expect(page.getByRole("article").getByLabel("Description")).toHaveValue(
    "Second",
  );
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "4",
  );
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plans" })).toBeHidden();
  expect(await storedUsername(page, "ada")).toBeNull();
  await logIn(page, "ada", password);
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await closeFocusForPlanning(page);
  await expect(page.getByRole("form", { name: "Add goal" })).toBeVisible();
  await expect(page.locator("#goal-list article.goal")).toHaveCount(0);
});

test("changes the password and rejects the old one", async ({ page }) => {
  await signUp(page, "ada");
  await page.getByRole("button", { name: "Change password" }).click();
  const form = page.getByRole("form", { name: "Change password" });
  await form.getByLabel("Current password").fill(password);
  await form.getByLabel("New password").fill(nextPassword);
  await form.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toHaveText("Password changed.");
  await page.getByRole("button", { name: "Log out" }).click();
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "That username and password did not match.",
  );
  await logIn(page, "ada", nextPassword);
  await expect(page.getByText("Signed in as ada")).toBeVisible();
});

test("refuses an unknown time zone", async ({ page }) => {
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill("NotAZone");
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "That time zone is not in the time zone database.",
  );
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
});

test("shows session, rate-limit, busy, and origin errors", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await expect
    .poll(async () => {
      const entries = await readLog(request);
      return entries.some(
        (entry) => entry.query === "listPlans" && entry.finishedMs !== null,
      );
    })
    .toBe(true);
  await request.post("/__test/arm", { data: { fault: "sessionExpired" } });
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText(
    "Your session has ended. Sign in again.",
  );
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plans" })).toBeHidden();
  expect(await storedUsername(page, "ada")).toBeNull();

  await request.post("/__test/arm", { data: { fault: "rateLimited" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "Too many attempts. Try again in 12 seconds.",
  );

  await request.post("/__test/arm", { data: { fault: "serverBusy" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "The server is busy. Try again in 1 second.",
  );

  await request.post("/__test/arm", { data: { fault: "originNotAllowed" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "This page is not allowed to call the server from here.",
  );
  await expect(page.getByText("Signed in as ada")).toHaveCount(0);
});

test("reloads from the stored backlog when the version matches", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "1",
  );
  await request.post("/__test/clear-log");
  await page.reload();
  await expect(page.getByRole("article").getByLabel("Title")).toHaveValue(
    "Alpha",
  );
  await expect
    .poll(async () => matchingGoalsRead(await readLog(request)))
    .toBe(true);
});

test("paints the stored goal before a newer snapshot removes it", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  const goal = await page.getByRole("article").getAttribute("data-goal");
  expect(plan).not.toBeNull();
  expect(goal).not.toBeNull();
  const removed = await request.post("/__test/mutate", {
    data: { username: "ada", plan, op: "removeGoal", goal },
  });
  expect(removed.ok()).toBe(true);
  const delayed = await request.post("/__test/settings", {
    data: { writeDelayMs: 0, queryDelayMs: 2500 },
  });
  expect(delayed.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByText("Loading goals…")).toBeVisible();
  await expect(page.getByRole("article").getByLabel("Title")).toHaveValue(
    "Alpha",
  );
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("refetches after a version mismatch and keeps both goals", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  expect(plan).not.toBeNull();
  const foreign = `${plan}/goal/${randomUUID()}`;
  const injected = await request.post("/__test/mutate", {
    data: {
      username: "ada",
      plan,
      op: "setGoal",
      goal: foreign,
      title: "From elsewhere",
      description: "",
    },
  });
  expect(injected.ok()).toBe(true);
  await addGoal(page, "Bravo", "Second");
  await expect
    .poll(async () => titles(page))
    .toEqual(expect.arrayContaining(["Alpha", "From elsewhere", "Bravo"]));
});

test("drops a state change the server refuses", async ({ page, request }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  const goal = await page.getByRole("article").getAttribute("data-goal");
  const removed = await request.post("/__test/mutate", {
    data: { username: "ada", plan, op: "removeGoal", goal },
  });
  expect(removed.ok()).toBe(true);
  await page.getByRole("article").getByLabel("State").selectOption("completed");
  await expect(page.getByRole("alert")).toHaveText(
    "That goal is no longer in the plan. The change was dropped.",
  );
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("sends working-data commands for one plan one at a time", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await request.post("/__test/settings", {
    data: { writeDelayMs: 250, queryDelayMs: 0 },
  });
  await request.post("/__test/clear-log");
  const form = page.getByRole("form", { name: "Add goal" });
  await form.getByLabel("Title").fill("One");
  await form.getByRole("button", { name: "Add goal" }).click();
  await form.getByLabel("Title").fill("Two");
  await form.getByRole("button", { name: "Add goal" }).click();
  await expect(page.locator("#goal-list article.goal")).toHaveCount(2);
  await expect.poll(async () => serialGoals(await readLog(request))).toBe(true);
});

test("signs up on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await expect(page.getByRole("form", { name: "Add goal" })).toBeVisible();
});

test("keeps the workspace after a fast sign-up during boot session cleanup", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.databases.bind(indexedDB);
    Reflect.set(window, "__whorlytailDatabasesDelayDone", false);
    // Patch the prototype: assigning indexedDB.databases is not reliable on WebKit.
    // Mark the delay done when the timer fires so a hung IDB list cannot stall the test;
    // the assertions below still require the workspace to survive past that delay.
    Object.defineProperty(IDBFactory.prototype, "databases", {
      configurable: true,
      writable: true,
      value() {
        return new Promise((resolve, reject) => {
          window.setTimeout(() => {
            Reflect.set(window, "__whorlytailDatabasesDelayDone", true);
            original().then(resolve, reject);
          }, 2500);
        });
      },
    });
  });
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  await page.waitForFunction(
    () => Reflect.get(window, "__whorlytailDatabasesDelayDone") === true,
    undefined,
    { timeout: 45_000 },
  );
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  expect(await storedUsername(page, "ada")).toBe("ada");
});

test("keeps the workspace when a delayed boot unauthorized arrives after sign-up", async ({
  page,
  request,
}) => {
  const delayed = await request.post("/__test/settings", {
    data: { writeDelayMs: 0, queryDelayMs: 2500 },
  });
  expect(delayed.ok()).toBe(true);
  await page.goto("/app/");
  await expect(page.getByText("Checking the session…")).toBeVisible();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  await page.waitForTimeout(2800);
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
});

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  const bootNotice = page
    .getByText("Loading…", { exact: true })
    .or(page.getByText("Checking the session…", { exact: true }));
  await expect(bootNotice).toHaveCount(0);
}

async function signUp(page: Page, username: string): Promise<void> {
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible();
}

async function logIn(
  page: Page,
  username: string,
  secret: string,
): Promise<void> {
  const form = page.getByRole("form", { name: "Log in" });
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password").fill(secret);
  await form.getByRole("button", { name: "Log in" }).click();
}

async function createPlan(page: Page, name: string): Promise<void> {
  const form = page.getByRole("form", { name: "Create plan" });
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Create plan" }).click();
  await closeFocusForPlanning(page);
}

async function closeFocusForPlanning(page: Page): Promise<void> {
  const toggle = page.locator("#focus-toggle");
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-pressed")) === "true")
    await toggle.click();
  await expect(page.getByRole("form", { name: "Add goal" })).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const toggle = page.locator("#focus-toggle");
  if ((await toggle.getAttribute("aria-pressed")) !== "true")
    await toggle.click();
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
}

async function addGoal(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  const form = page.getByRole("form", { name: "Add goal" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Description").fill(description);
  await form.getByRole("button", { name: "Add goal" }).click();
  await expect.poll(async () => titles(page)).toContain(title);
  await openFocus(page);
}

async function titles(page: Page): Promise<string[]> {
  return page
    .locator("#goal-list article.goal .goal-title")
    .evaluateAll((elements) =>
      elements.map((element) =>
        element instanceof HTMLInputElement ? element.value : "",
      ),
    );
}

async function deleteDatabase(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    for (const info of databases) {
      const name = info.name;
      if (name === undefined || !name.startsWith("whorlytail:")) continue;
      await new Promise<void>((resolve, reject) => {
        const deleting = indexedDB.deleteDatabase(name);
        deleting.onsuccess = () => resolve();
        deleting.onerror = () => {
          const error = deleting.error;
          reject(error === null ? new Error("delete failed") : error);
        };
        deleting.onblocked = () => reject(new Error("delete blocked"));
      });
    }
  });
}

async function storedUsername(
  page: Page,
  username: string,
): Promise<string | null> {
  const prefix = `whorlytail:whorlytail.test:${username}:`;
  return page.evaluate(
    async ({ databasePrefix, expected }) => {
      const databases = await indexedDB.databases();
      const name = databases
        .map((info) => info.name)
        .find((candidate) => candidate?.startsWith(databasePrefix));
      if (name === undefined) return null;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => {
          const error = opening.error;
          reject(error === null ? new Error("open failed") : error);
        };
      });
      try {
        if (!db.objectStoreNames.contains("meta")) return null;
        const stored = await new Promise<unknown>((resolve, reject) => {
          const request = db
            .transaction("meta")
            .objectStore("meta")
            .get("account");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => {
            const error = request.error;
            reject(error === null ? new Error("read failed") : error);
          };
        });
        if (stored === undefined) return null;
        return expected;
      } finally {
        db.close();
      }
    },
    { databasePrefix: prefix, expected: username },
  );
}

interface LogEntry {
  readonly command: string | null;
  readonly query: string | null;
  readonly requestVersion: number | null;
  readonly arrivedMs: number;
  readonly finishedMs: number | null;
  readonly responseHasResult: boolean | null;
}

async function readLog(request: APIRequestContext): Promise<LogEntry[]> {
  const response = await request.get("/__test/log");
  const body: unknown = await response.json();
  if (!Array.isArray(body)) return [];
  const entries: LogEntry[] = [];
  for (const entry of body) {
    if (!isLogEntry(entry)) continue;
    entries.push(entry);
  }
  return entries;
}

function isLogEntry(value: unknown): value is LogEntry {
  if (typeof value !== "object" || value === null) return false;
  return "arrivedMs" in value && "command" in value && "query" in value;
}

function matchingGoalsRead(entries: readonly LogEntry[]): boolean {
  return entries.some(
    (entry) =>
      entry.query === "goals" &&
      entry.requestVersion === 1 &&
      entry.responseHasResult === false &&
      entry.finishedMs !== null,
  );
}

function serialGoals(entries: readonly LogEntry[]): boolean {
  const writes = entries.filter(
    (entry) => entry.command === "setGoal" && entry.finishedMs !== null,
  );
  const first = writes[0];
  const second = writes[1];
  if (first === undefined || second === undefined || first.finishedMs === null)
    return false;
  return second.arrivedMs >= first.finishedMs;
}
