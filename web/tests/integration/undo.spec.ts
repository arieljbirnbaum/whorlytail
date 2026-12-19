import { expect, type Locator, type Page, test } from "@playwright/test";
import { resetHarness } from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("Undo and redo reverse goal state from Focus", async ({ page }) => {
  await signUp(page, "undoer");
  await createPlan(page, "Home");
  await addGoal(page, "Carry", "Body");

  const row = await articleWithTitle(page, "Carry");
  await row.locator("select.goal-state").selectOption("completed");
  await expect(row.locator("select.goal-state")).toHaveValue("completed");

  await expect(page.locator("#undo")).toBeEnabled();
  await page.locator("#undo").click();
  await expect(row.locator("select.goal-state")).toHaveValue("needsAction");

  await expect(page.locator("#redo")).toBeEnabled();
  await page.locator("#redo").click();
  await expect(row.locator("select.goal-state")).toHaveValue("completed");

  await page.keyboard.press("Control+z");
  await expect(row.locator("select.goal-state")).toHaveValue("needsAction");
});

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.locator("#workspace")).toBeVisible();
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible({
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

async function articleWithTitle(page: Page, title: string): Promise<Locator> {
  await openFocus(page);
  const articles = page.locator("#goal-list article[data-goal]");
  await expect.poll(async () => titles(page)).toContain(title);
  const count = await articles.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = articles.nth(index);
    if ((await candidate.locator(".focus-row-title").textContent()) === title) {
      const id = await candidate.getAttribute("data-goal");
      if (id === null) throw new Error(`missing goal id for ${title}`);
      return page.locator(`#goal-list article[data-goal="${id}"]`);
    }
  }
  throw new Error(`missing goal ${title}`);
}

async function titles(page: Page): Promise<string[]> {
  return page
    .locator("#goal-list article[data-goal] .focus-row-title")
    .evaluateAll((elements) =>
      elements.map((element) =>
        element instanceof HTMLElement ? element.textContent : "",
      ),
    );
}

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.locator("#auth")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
}

async function deleteDatabase(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        (db) =>
          new Promise<void>((resolve, reject) => {
            if (db.name === undefined) {
              resolve();
              return;
            }
            const request = indexedDB.deleteDatabase(db.name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
            request.onblocked = () => resolve();
          }),
      ),
    );
  });
}
