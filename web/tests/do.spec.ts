import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";

const invite = "test-invite";
const password = "long-enough-password";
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

test.skip("paints Do bands for ready, blocked, and finished goals", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Ready", "Start now");
  await addGoal(page, "Blocked", "Needs Ready");
  await addGoal(page, "Done", "Finished");
  const ready = await articleWithTitle(page, "Ready");
  const blocked = await articleWithTitle(page, "Blocked");
  const done = await articleWithTitle(page, "Done");
  await blocked.getByLabel("Required goal").selectOption({ label: "Ready" });
  await blocked.getByRole("button", { name: "Add requirement" }).click();
  await expect(blocked).toHaveAttribute("data-blocked", "true");
  await done.getByLabel("State").selectOption("completed");

  await openFocus(page);
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
  await expect(page.locator("#do-now-anchor")).toBeVisible();
  await expect(ready).toHaveAttribute("data-band", "now");
  await expect(blocked).toHaveAttribute("data-band", "next");
  await expect(done).toHaveAttribute("data-band", "past");
  await expect(page.locator('.do-band[data-band="past"]')).toContainText(
    "Past",
  );
  await expect(page.locator('.do-band[data-band="now"]')).toContainText("Now");
  await expect(page.locator('.do-band[data-band="next"]')).toContainText(
    "Next",
  );
});

test.skip("marks current-cycle prominence after schedule seeding", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "In cycle", "Scheduled");
  await addGoal(page, "Quiet", "Unscheduled");
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  const inCycle = await articleWithTitle(page, "In cycle");
  await articleWithTitle(page, "Quiet");
  const inCycleId = await goalId(inCycle);
  expect(plan).not.toBeNull();
  if (plan === null) return;

  const version = Number(
    await page.locator("#plan-detail").getAttribute("data-backlog-version"),
  );
  const track = `${plan}/track/00000000-0000-4000-8000-0000000000aa`;
  const cycle = `${plan}/cycle/00000000-0000-4000-8000-0000000000bb`;
  const start = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const end = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const addTrack = await page.request.post("/rpc", {
    headers: {
      "Content-Type": "application/json",
      Origin: "https://127.0.0.1:8443",
    },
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
  if (!addTrack.ok()) {
    throw new Error(
      `addTrack failed ${String(addTrack.status())}: ${await addTrack.text()} version=${String(version)} plan=${plan}`,
    );
  }
  const afterTrack: { version: number } = await addTrack.json();
  const rpcHeaders = {
    "Content-Type": "application/json",
    Origin: "https://127.0.0.1:8443",
  };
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
  if (!addCycle.ok()) {
    throw new Error(
      `addCycle failed ${String(addCycle.status())}: ${await addCycle.text()}`,
    );
  }
  const afterCycle: { version: number } = await addCycle.json();
  const setSchedule = await page.request.post("/rpc", {
    headers: rpcHeaders,
    data: {
      plan: {
        plan,
        command: "setSchedule",
        placement: { goal: inCycleId, cycle },
        idempotencyKey: randomUUID(),
        version: afterCycle.version,
      },
    },
  });
  if (!setSchedule.ok()) {
    throw new Error(
      `setSchedule failed ${String(setSchedule.status())}: ${await setSchedule.text()}`,
    );
  }
  await request.post("/__test/clear-log");
  await page.reload();
  await expect(page.getByText("Signed in as ada")).toBeVisible();
  await openFocus(page);
  await expect
    .poll(async () =>
      page.locator("#plan-detail").getAttribute("data-backlog-version"),
    )
    .not.toBeNull();
  const scheduled = await articleWithTitle(page, "In cycle");
  const unscheduled = await articleWithTitle(page, "Quiet");
  await expect
    .poll(async () => scheduled.getAttribute("data-current-cycle"))
    .toBe("true");
  await expect(scheduled).toHaveAttribute("data-prominence", "full");
  await expect(unscheduled).toHaveAttribute("data-prominence", "quiet");
  await expect(page.locator('.do-band[data-band="now"]')).toContainText(
    "current cycle",
  );
});

test("settings experiments panel stays hidden until opened", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await expect(page.locator("#experiments-panel")).toBeHidden();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.locator("#experiments-panel")).toBeVisible();
  await expect(
    page.getByRole("form", { name: "Do experiments" }),
  ).toBeVisible();
  await page
    .getByRole("form", { name: "Do experiments" })
    .getByLabel("Detail budget")
    .selectOption("oneGoalThenSignpost");
  await expect(
    page
      .getByRole("form", { name: "Do experiments" })
      .getByLabel("Detail budget"),
  ).toHaveValue("oneGoalThenSignpost");
});

test("Focus closed shows Plan board and tray add-goal", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await expect(page.locator("#plan-board")).toHaveAttribute(
    "data-mode",
    "calendar",
  );
  await expect(page.locator("#add-goal-fab")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add track" })).toBeVisible();
  await page.getByRole("button", { name: "Add track" }).click();
  await expect(page.getByRole("button", { name: "Add track" })).toBeHidden();
  const board = page.locator("#plan-board");
  const canvas = board.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  // Canvas logical size should fill the calendar host, not the chronometer strip.
  await expect
    .poll(async () => {
      return board.evaluate((host) => {
        const el = host.querySelector("canvas");
        if (!(el instanceof HTMLCanvasElement)) return 0;
        return el.clientWidth;
      });
    })
    .toBeGreaterThan(200);
  await openFocus(page);
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
  await expect(page.locator("#plan-board")).toHaveAttribute(
    "data-mode",
    "chronometer",
  );
  await expect(page.locator("#add-goal-fab")).toBeHidden();
  await expect
    .poll(async () => {
      return board.evaluate((host) => {
        const el = host.querySelector("canvas");
        if (!(el instanceof HTMLCanvasElement)) return 9999;
        return el.clientWidth;
      });
    })
    .toBeLessThan(120);
});

async function signUp(page: Page, username: string): Promise<void> {
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible();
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
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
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
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  const before = raw === null ? 0 : Number(raw);
  await page.locator("#add-goal-fab").click();
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await modal.getByLabel("Goal title").fill(title);
  await modal.getByLabel("Goal title").blur();
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
  if (description.length > 0) {
    await modal.getByRole("textbox", { name: "Goal description" }).click();
    await page.keyboard.type(description);
  }
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}

async function articleWithTitle(page: Page, title: string): Promise<Locator> {
  await openFocus(page);
  const articles = page.locator("#goal-list article.goal");
  await expect.poll(async () => titles(page)).toContain(title);
  const count = await articles.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = articles.nth(index);
    if ((await candidate.getByLabel("Title").inputValue()) === title) {
      const id = await candidate.getAttribute("data-goal");
      if (id === null) throw new Error(`missing goal id for ${title}`);
      return page.locator(`#goal-list article[data-goal="${id}"]`);
    }
  }
  throw new Error(`missing goal ${title}`);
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

async function goalId(article: Locator): Promise<string> {
  const id = await article.getAttribute("data-goal");
  if (id === null) throw new Error("missing data-goal");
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
