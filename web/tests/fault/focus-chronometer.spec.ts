import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openFocus,
  openGoalEdit,
  resetHarness,
  signUp,
  waitForBacklogSettled,
  waitForSignedOutShell,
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

test("mobile Focus keeps a readable chronometer strip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ready", "");
  await openFocus(page);

  const board = page.locator("#plan-board");
  await expect(board).toBeVisible();
  await expect(board).toHaveAttribute("data-mode", "chronometer");
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  expect(box.height).toBeGreaterThan(48);
  expect(box.width).toBeGreaterThan(300);
  expect(box.y).toBeGreaterThan(36);
  expect(box.y).toBeLessThan(96);
  await expect(page.locator("#focus-panel")).toBeVisible();
});

test("Focus bands keep Unfinished Business above Now", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Ready", "");
  await addGoal(page, "Done", "");
  await openFocus(page);
  const headings = page.locator("#goal-list .do-band-title");
  await expect(headings.first()).toBeVisible();
  const names = await headings.allTextContents();
  const unfinished = names.findIndex((name) =>
    name.toLowerCase().includes("unfinished"),
  );
  const now = names.findIndex((name) => name.toLowerCase().startsWith("now"));
  if (unfinished >= 0 && now >= 0) {
    expect(unfinished).toBeLessThan(now);
  }
  await expect(
    page.getByRole("heading", { name: "Unfinished Business" }),
  ).toHaveCount(0);
});

test("overdue Focus rows sit in Unfinished Business above Now", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Overdue goal", "");
  await addGoal(page, "Current goal", "");
  await addGoal(page, "Quiet goal", "");
  await scheduleGoal(page, "Overdue goal");
  await scheduleGoal(page, "Current goal");
  await setDueLocal(page, "Overdue goal", localDateTime(-4));
  await openFocus(page);

  const headings = page.locator("#goal-list .do-band-title");
  await expect(
    page.getByRole("heading", { name: "Unfinished Business" }),
  ).toHaveCount(1);
  const names = await headings.allTextContents();
  const unfinished = names.findIndex((name) =>
    name.toLowerCase().includes("unfinished"),
  );
  const now = names.findIndex((name) => name.toLowerCase().startsWith("now"));
  const later = names.findIndex((name) => name.toLowerCase() === "later");
  expect(unfinished).toBeGreaterThanOrEqual(0);
  expect(now).toBeGreaterThan(unfinished);
  expect(later).toBeGreaterThan(now);

  const ub = page.locator('.do-band[data-band="ub"]');
  const overdue = ub.locator("article.focus-row").filter({
    hasText: "Overdue goal",
  });
  await expect(overdue).toBeVisible();
  await expect(overdue).toHaveAttribute("data-overdue", "true");
  await expect(overdue.locator(".focus-due-tether")).toBeVisible();
  await expect(overdue.locator(".focus-due-tether")).toContainText("overdue");
  await expect(page.locator('.do-band[data-band="now"]')).not.toContainText(
    "Overdue goal",
  );

  const nowBand = page.locator('.do-band[data-band="now"]');
  await expect(nowBand).toContainText("Current goal");
  await expect(nowBand).not.toContainText("Quiet goal");
  await expect(nowBand).not.toContainText("Outside current cycle");
  await expect(page.locator('.do-band[data-band="further"]')).toContainText(
    "Quiet goal",
  );
});

test("Unfinished Business Review cycle opens that cycle", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Carry", "");
  await scheduleGoal(page, "Carry");
  await endCurrentCycle(page);
  await openFocus(page);

  const ub = page.locator('.do-band[data-band="ub"]');
  await expect(
    ub.getByRole("heading", { name: "Unfinished Business" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Unfinished Business" }),
  ).toHaveCount(1);
  await ub.getByRole("button", { name: "Review cycle →" }).click();
  await expect(page.locator("#review-panel")).toBeVisible();
});

async function waitForCycleApplied(page: Page, before: string): Promise<void> {
  await expect
    .poll(async () =>
      page.locator("#plan-detail").getAttribute("data-backlog-version"),
    )
    .not.toBe(before);
}

async function scheduleGoal(page: Page, title: string): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, title);
  const modal = page.locator("#goal-edit-modal");
  const schedule = modal.getByLabel("Schedule cycle");
  const value = await schedule.locator("option").nth(1).getAttribute("value");
  expect(value).not.toBeNull();
  if (value === null) return;
  await schedule.selectOption(value);
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}

async function setDueLocal(
  page: Page,
  title: string,
  local: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, title);
  const modal = page.locator("#goal-edit-modal");
  await modal.getByLabel("Due").fill(local);
  await modal.getByLabel("Due").dispatchEvent("change");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}

async function endCurrentCycle(page: Page): Promise<void> {
  await closeFocusForPlanning(page);
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  const row = panel.locator(".cycle-row").first();
  await row
    .locator('input[type="datetime-local"]')
    .nth(0)
    .fill(localDateTime(-10));
  await row
    .locator('input[type="datetime-local"]')
    .nth(1)
    .fill(localDateTime(-3));
  const before = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  expect(before).not.toBeNull();
  if (before === null) return;
  await row.getByRole("button", { name: "Apply interval" }).click();
  await waitForCycleApplied(page, before);
  await page.locator("#show-tracks").click();
}

function localDateTime(dayOffset: number): string {
  const instant = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const year = String(instant.getFullYear());
  const month = String(instant.getMonth() + 1).padStart(2, "0");
  const day = String(instant.getDate()).padStart(2, "0");
  const hour = String(instant.getHours()).padStart(2, "0");
  const minute = String(instant.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}:${minute}`;
}
