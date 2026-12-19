import { expect, type Page, test } from "@playwright/test";
import { openGoalEdit, resetHarness } from "../helpers/harness.ts";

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

test("user-facing copy stays human and timezone-plain", async ({ page }) => {
  await signUp(page, "ada");
  await expect(
    page.getByText(
      "Open a plan to view your calendar, or create one to start.",
    ),
  ).toBeVisible();
  await expect(page.getByText("calendar scene")).toHaveCount(0);
  await expect(page.getByText(/Track \d/)).toHaveCount(0);

  await createPlan(page, "Home");
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(1);
  const trackLabel = panel.locator(".tracks-row-label");
  await expect(trackLabel).toBeVisible();
  await expect(trackLabel).not.toHaveText(/Track \d/);
  await expect(page.getByText(/Track \d/)).toHaveCount(0);
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);
  const second = panel.locator(".tracks-row").nth(1);
  await second.getByRole("button", { name: "Remove cycle" }).click();
  await expect(second.locator(".cycle-row")).toHaveCount(0);
  await expect(
    second.getByRole("button", { name: "Remove empty track" }),
  ).toBeVisible();
  await expect(page.getByText("Remove No cycles yet")).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();

  await addGoal(page, "Ready", "Start now");
  await addGoal(page, "Next up", "Needs Ready");
  await addGoal(page, "Later one", "Needs Next up");
  await addGoal(page, "Later two", "Needs Later one");
  await addBlocker(page, "Next up", "Ready");
  await addBlocker(page, "Later one", "Next up");
  await addBlocker(page, "Later two", "Later one");
  await openFocus(page);
  await expect(page.getByText("Further · depth")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Later" })).toHaveCount(1);
  await expect(page.getByText("Open depth")).toHaveCount(0);
  const row = page.locator("article.focus-row").filter({ hasText: "Ready" });
  await row.getByRole("button", { name: "More actions" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Open details" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Open depth" })).toHaveCount(
    0,
  );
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

async function addBlocker(
  page: Page,
  blockedTitle: string,
  blockerTitle: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, blockedTitle);
  const modal = page.locator("#goal-edit-modal");
  await modal.getByLabel("Add blocker").selectOption({ label: blockerTitle });
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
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

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  const bootNotice = page
    .getByText("Loading…", { exact: true })
    .or(page.getByText("Checking the session…", { exact: true }));
  await expect(bootNotice).toHaveCount(0);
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
