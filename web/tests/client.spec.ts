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

test("signs up, adds a goal on Plan, and signs back in", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "1",
  );
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
  await expect(
    page.locator("#goal-list article[data-goal] .focus-row-title"),
  ).toHaveText("Alpha");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plans" })).toBeHidden();
  expect(await storedUsername(page, "ada")).toBeNull();
  await logIn(page, "ada", password);
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await closeFocusForPlanning(page);
  await expect(page.locator("#add-goal-fab")).toBeVisible();
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
});

test("keeps the goal title when the edit modal closes after a description change", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  expect(plan).not.toBeNull();
  if (plan === null) return;
  await closeFocusForPlanning(page);
  await openGoalEdit(page, "Alpha");
  const modal = page.locator("#goal-edit-modal");
  await expect(modal.getByLabel("Goal title")).toHaveValue("Alpha");
  const description = modal.getByRole("textbox", { name: "Goal description" });
  await description.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Changed");
  await expect(modal.getByLabel("Goal title")).toHaveValue("Alpha");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(async () => {
      const listed = await queryGoals(page, plan);
      const row = listed.find((goal) => goal.title === "Alpha");
      return row === undefined ? null : row.description;
    })
    .toBe("Changed");
  await expect
    .poll(async () => {
      const listed = await queryGoals(page, plan);
      return listed.map((goal) => goal.title).sort();
    })
    .toEqual(["Alpha"]);
});

test("changes the password and rejects the old one", async ({ page }) => {
  await signUp(page, "ada");
  await page.getByRole("button", { name: "Account" }).click();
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
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
  await expect
    .poll(async () => matchingSnapshotRead(await readLog(request)))
    .toBe(true);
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
  await openFocus(page);
  await expect
    .poll(async () =>
      page.locator("#goal-list").getAttribute("data-goal-count"),
    )
    .toBe("3");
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
  await addGoal(page, "One", "");
  await addGoal(page, "Two", "");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "2",
  );
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "2",
  );
  await expect.poll(async () => serialGoals(await readLog(request))).toBe(true);
});

test.skip("paints the stored goal before a newer snapshot removes it", async () => {
  // Focus row chrome deferred; needs scan/act bands slice.
});

test.skip("drops a state change the server refuses", async () => {
  // Focus row chrome deferred; needs scan/act bands slice.
});

test("signs up on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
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
    await activateFocusToggle(page);
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const toggle = page.locator("#focus-toggle");
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-pressed")) !== "true")
    await activateFocusToggle(page);
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
}

/** Dispatch click on the control itself; pointer hit-tests flake under scene chrome in CI. */
async function activateFocusToggle(page: Page): Promise<void> {
  await expect(page.locator("#goal-edit-modal")).toHaveCount(0);
  await page.locator("#focus-toggle").dispatchEvent("click");
}

async function addGoal(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  const before = raw === null ? 0 : Number(raw);
  await page.locator("#add-goal-fab").click();
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await modal.getByLabel("Goal title").fill(title);
  if (description.length > 0) {
    await modal.getByRole("textbox", { name: "Goal description" }).click();
    await page.keyboard.type(description);
  }
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
}

async function openGoalEdit(page: Page, title: string): Promise<void> {
  const opened = await page.evaluate((wantedTitle) => {
    const root = document.querySelector("#app-root");
    if (root === null) return false;
    const app = Reflect.get(root, "__vue_app__");
    if (app === null || typeof app !== "object") return false;
    const context = Reflect.get(app, "_context");
    if (context === null || typeof context !== "object") return false;
    const provides = Reflect.get(context, "provides");
    if (provides === null || typeof provides !== "object") return false;
    for (const key of Reflect.ownKeys(provides)) {
      const value: unknown = Reflect.get(provides, key);
      if (value === null || typeof value !== "object") continue;
      if (!("openGoalEdit" in value) || !("goals" in value)) continue;
      const openGoalEdit = Reflect.get(value, "openGoalEdit");
      const goalsRef = Reflect.get(value, "goals");
      if (typeof openGoalEdit !== "function") continue;
      if (goalsRef === null || typeof goalsRef !== "object") continue;
      const goals = Reflect.get(goalsRef, "value");
      if (!(goals instanceof Map)) continue;
      for (const [goalId, record] of goals) {
        if (typeof goalId !== "string") continue;
        if (record === null || typeof record !== "object") continue;
        const recordTitle = Reflect.get(record, "title");
        if (recordTitle !== wantedTitle) continue;
        openGoalEdit(goalId);
        return true;
      }
    }
    return false;
  }, title);
  expect(opened).toBe(true);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
}

type ListedGoal = {
  readonly goal: string;
  readonly title: string;
  readonly description: string;
};

async function queryGoals(
  page: Page,
  plan: string,
): Promise<readonly ListedGoal[]> {
  const body: unknown = await page.evaluate(async (planId) => {
    const response = await fetch("/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ plan: { plan: planId, query: "goals" } }),
    });
    return response.json();
  }, plan);
  if (
    body === null ||
    typeof body !== "object" ||
    !("result" in body) ||
    !Array.isArray(body.result)
  )
    return [];
  const rows: ListedGoal[] = [];
  for (const entry of body.result) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      !("goal" in entry) ||
      !("title" in entry) ||
      !("description" in entry) ||
      typeof entry.goal !== "string" ||
      typeof entry.title !== "string" ||
      typeof entry.description !== "string"
    )
      continue;
    rows.push({
      goal: entry.goal,
      title: entry.title,
      description: entry.description,
    });
  }
  return rows;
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

function matchingSnapshotRead(entries: readonly LogEntry[]): boolean {
  return entries.some(
    (entry) =>
      entry.query === "snapshot" &&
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
