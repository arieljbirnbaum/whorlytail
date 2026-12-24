import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  calendarSurface,
  captureNewGoalFromFab,
  focusSurface,
  markTrigger,
  redoButton,
  resetHarness,
  undoButton,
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
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("Undo and redo reverse goal state from Focus", async ({ page }) => {
  await signUp(page, "undoer");
  await createPlan(page, "Home");
  await addGoal(page, "Carry", "Body");

  const row = await articleWithTitle(page, "Carry");
  const glyph = row.locator(".wt-glyph");
  await glyph.click();
  await expect(glyph).toHaveAttribute("data-state", "active");
  await glyph.click();
  await expect(glyph).toHaveAttribute("data-state", "done");

  await expect(undoButton(page)).toBeEnabled();
  await undoButton(page).click();
  await expect(glyph).toHaveAttribute("data-state", "active");

  await expect(redoButton(page)).toBeEnabled();
  await redoButton(page).click();
  await expect(glyph).toHaveAttribute("data-state", "done");

  await page.keyboard.press("Control+z");
  await expect(glyph).toHaveAttribute("data-state", "active");
});

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.locator("#workspace")).toBeVisible();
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
