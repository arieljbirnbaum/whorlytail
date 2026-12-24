import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import {
  calendarSurface,
  captureNewGoalFromFab,
  focusSurface,
  markTrigger,
  resetHarness,
} from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("Review HUD from Focus UB: punt catch-up, finish cycle, clear UB", async ({
  page,
  baseURL,
}) => {
  if (typeof baseURL !== "string") {
    throw new Error("baseURL is not set");
  }
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Carry", "Still open");
  await addGoal(page, "Done in cycle", "Finished work");

  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  expect(plan).not.toBeNull();
  if (plan === null) return;

  const carry = await goalIdByTitle(page, "Carry");
  const done = await goalIdByTitle(page, "Done in cycle");

  const version = Number(
    await page.locator("#plan-detail").getAttribute("data-backlog-version"),
  );
  const track = `${plan}/track/00000000-0000-4000-8000-0000000000aa`;
  const cycle = `${plan}/cycle/00000000-0000-4000-8000-0000000000bb`;
  const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const end = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const rpcHeaders = {
    "Content-Type": "application/json",
    Origin: baseURL,
  };

  const addTrack = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "addTrack",
        track,
        index: 0,
        idempotencyKey: randomUUID(),
        version,
      },
    },
  });
  expect(addTrack.ok()).toBe(true);
  const afterTrack: { version: number } = await addTrack.json();

  const addCycle = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "addCycle",
        track,
        cycle,
        interval: {
          startTime: { fixed: { instant: start, timeZone: "UTC" } },
          endTime: { fixed: { instant: end, timeZone: "UTC" } },
        },
        idempotencyKey: randomUUID(),
        version: afterTrack.version,
      },
    },
  });
  expect(addCycle.ok()).toBe(true);
  const afterCycle: { version: number } = await addCycle.json();

  const scheduleCarry = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "setSchedule",
        placement: { goal: carry, cycle },
        idempotencyKey: randomUUID(),
        version: afterCycle.version,
      },
    },
  });
  expect(scheduleCarry.ok()).toBe(true);
  const afterCarry: { version: number } = await scheduleCarry.json();

  const scheduleDone = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "setSchedule",
        placement: { goal: done, cycle },
        idempotencyKey: randomUUID(),
        version: afterCarry.version,
      },
    },
  });
  expect(scheduleDone.ok()).toBe(true);
  const afterDone: { version: number } = await scheduleDone.json();

  const completeDone = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "setState",
        goal: done,
        state: "completed",
        idempotencyKey: randomUUID(),
        version: afterDone.version,
      },
    },
  });
  expect(completeDone.ok()).toBe(true);

  await page.reload();
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await openFocus(page);

  const unfinished = page.locator('.wt-band[data-band="unfinished"]');
  await expect(unfinished).toBeVisible();
  await expect(
    unfinished.getByRole("heading", { name: "Unfinished" }),
  ).toBeVisible();
  await expect(page.locator("#cycle-log")).toBeVisible();
  await page
    .locator("#cycle-log")
    .getByLabel("Add cycle remark")
    .fill("Ran hot from Focus");
  await page
    .locator("#cycle-log")
    .getByLabel("Add cycle remark")
    .press("Enter");
  await expect(
    page.locator("#cycle-log").getByLabel("Add cycle remark"),
  ).toHaveValue("");
  await expect(page.locator("#cycle-log")).toContainText("Ran hot from Focus", {
    timeout: 15_000,
  });

  await unfinished.getByRole("button", { name: "Review cycle" }).click();

  const review = page.locator("#review-panel");
  await expect(review).toBeVisible();
  await expect(page.locator("#add-goal-fab")).toHaveCount(0);
  await expect(page.locator("#tray-search-toggle")).toHaveCount(0);
  await expect(review.locator("#review-heading")).toContainText("Review");
  await expect(
    review.locator(`.wt-review-goal[data-goal="${carry}"]`),
  ).toContainText("Carry");
  await expect(
    review.locator(`.wt-review-goal[data-goal="${done}"]`),
  ).toContainText("Done in cycle");
  await expect(
    review.locator(".wt-log-row").filter({ hasText: "Ran hot from Focus" }),
  ).toBeVisible();
  await expect(
    review
      .locator(`.wt-review-goal[data-goal="${carry}"]`)
      .getByRole("button", { name: "Create follow-up…" }),
  ).toBeVisible();
  await expect(review.locator("#review-finish")).toBeDisabled();
  await expect(page.locator(".wt-topbar")).toBeVisible();

  await review.getByLabel("Cycle outcome").fill("Punted residue; next cycle.");
  await review.getByLabel("Add cycle remark").fill("Ran hot mid-week");
  await review.getByLabel("Add cycle remark").press("Enter");
  await expect(review.getByLabel("Add cycle remark")).toHaveValue("");
  await expect(
    review.locator(".wt-log-row").filter({ hasText: "Ran hot mid-week" }),
  ).toBeVisible({ timeout: 15_000 });

  await page.reload();
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await openFocus(page);
  await page
    .locator('.wt-band[data-band="unfinished"]')
    .getByRole("button", {
      name: "Review cycle",
    })
    .click();
  await expect(review).toBeVisible();
  await expect(review.getByLabel("Cycle outcome")).toHaveValue(
    "Punted residue; next cycle.",
  );
  await expect(
    review.locator(".wt-log-row").filter({ hasText: "Ran hot from Focus" }),
  ).toBeVisible();
  await expect(
    review.locator(".wt-log-row").filter({ hasText: "Ran hot mid-week" }),
  ).toBeVisible({ timeout: 15_000 });

  await review.locator("#review-back").click();
  await expect(review).toBeHidden();
  await expect(page.locator("#focus-panel")).toBeVisible();
  await page
    .locator('.wt-band[data-band="unfinished"]')
    .getByRole("button", {
      name: "Review cycle",
    })
    .click();
  await expect(review).toBeVisible();

  await review
    .locator(`.wt-review-goal[data-goal="${carry}"]`)
    .getByRole("button", { name: "Create follow-up…" })
    .click();
  await expect(
    review
      .locator(`.wt-review-goal[data-goal="${carry}"]`)
      .getByRole("button", { name: "Create follow-up…" }),
  ).toHaveCount(0);
  await expect(review.locator("#review-finish")).toBeEnabled();

  await review.locator("#review-finish").click();
  await expect(review).toBeHidden({ timeout: 3000 });
  await expect(page.locator('.wt-band[data-band="unfinished"]')).toHaveCount(0);
});

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
}

async function createPlan(page: Page, name: string): Promise<void> {
  const form = page.getByRole("form", { name: "Create plan" });
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Create plan" }).click();
  await closeFocusForPlanning(page);
}

async function closeFocusForPlanning(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) === "true")
    await calendarSurface(page).dispatchEvent("click");
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) !== "true")
    await focus.dispatchEvent("click");
  await expect(focus).toHaveAttribute("aria-pressed", "true");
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
  await captureNewGoalFromFab(page, title, description);
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
}

async function goalIdByTitle(page: Page, title: string): Promise<string> {
  const id = await page.evaluate((wantedTitle) => {
    const root = document.querySelector("#app-root");
    if (root === null) return null;
    const app = Reflect.get(root, "__vue_app__");
    if (app === null || typeof app !== "object") return null;
    const context = Reflect.get(app, "_context");
    if (context === null || typeof context !== "object") return null;
    const provides = Reflect.get(context, "provides");
    if (provides === null || typeof provides !== "object") return null;
    for (const key of Reflect.ownKeys(provides)) {
      const value: unknown = Reflect.get(provides, key);
      if (value === null || typeof value !== "object") continue;
      if (!("goals" in value)) continue;
      const goalsRef = Reflect.get(value, "goals");
      if (goalsRef === null || typeof goalsRef !== "object") continue;
      const goals = Reflect.get(goalsRef, "value");
      if (!(goals instanceof Map)) continue;
      for (const [goalId, record] of goals) {
        if (typeof goalId !== "string") continue;
        if (record === null || typeof record !== "object") continue;
        if (Reflect.get(record, "title") !== wantedTitle) continue;
        return goalId;
      }
    }
    return null;
  }, title);
  expect(id).not.toBeNull();
  if (id === null) throw new Error(`missing goal ${title}`);
  return id;
}

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
}

async function deleteDatabase(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        (database) =>
          new Promise<void>((resolve, reject) => {
            if (database.name === undefined) {
              resolve();
              return;
            }
            const request = indexedDB.deleteDatabase(database.name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
            request.onblocked = () => resolve();
          }),
      ),
    );
  });
}
