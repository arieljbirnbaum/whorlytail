import { randomUUID } from "node:crypto";
import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { resetHarness } from "../helpers/harness.ts";

const password = "long-enough-password";
const zone = "Europe/Berlin";

let invite = "";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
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

test("keeps the workspace when a delayed boot unauthorized arrives after sign-up", async ({
  page,
  request,
}) => {
  const delayed = await request.post("/__test/settings", {
    data: { writeDelayMs: 0, queryDelayMs: 2500 },
  });
  expect(delayed.ok()).toBe(true);
  await page.goto("/app/");
  await expect(page.locator("#session-boot")).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
  await waitForSignedOutShell(page);
  await signUp(page, "ada");
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  await page.waitForTimeout(2800);
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create plan" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
});

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.locator("#session-boot")).toBeHidden();
  const bootNotice = page.getByText("Loading…", { exact: true });
  await expect(bootNotice).toHaveCount(0);
}

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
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
    await page.locator("#focus-toggle").dispatchEvent("click");
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const toggle = page.locator("#focus-toggle");
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-pressed")) !== "true")
    await page.locator("#focus-toggle").dispatchEvent("click");
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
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
  const firstGoal = page.locator("#first-goal-prompt");
  if (await firstGoal.isVisible()) {
    await firstGoal.getByLabel("Goal title").fill(title);
    await firstGoal.getByRole("button", { name: "Add goal" }).click();
    await expect(firstGoal).toBeHidden();
  } else {
    const modal = page.locator("#goal-edit-modal");
    await expect(modal).toBeVisible();
    await modal.getByLabel("Goal title").fill(title);
    if (description.length > 0) {
      await modal.getByRole("textbox", { name: "Goal description" }).click();
      await page.keyboard.type(description);
    }
    await modal.getByRole("button", { name: "Close" }).click();
    await expect(modal).toBeHidden();
  }
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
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
