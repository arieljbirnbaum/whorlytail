import { expect, test } from "@playwright/test";
import {
  addFirstTrack,
  addGoal,
  clickCycleBody,
  createPlan,
  deleteDatabase,
  dragTrayGoalToCanvasCenter,
  markTrigger,
  openGoalEdit,
  openTracks,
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

test("cycle card and endpoint popover dismiss with Escape, outside click, Tab trap, and focus restore", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);

  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  await canvas.focus();
  await page.keyboard.press("ArrowDown");
  await expect(canvas).toHaveAttribute("data-selected-cycle", /.+/);
  await page.keyboard.press("Enter");
  const card = page.locator("#cycle-card");
  await expect(card).toBeVisible();
  await expect(
    page.locator("#cycle-card").getByRole("button", { name: "Review cycle" }),
  ).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.locator("#cycle-card-close")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#cycle-card-range")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(canvas).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await markTrigger(page).click();
  await expect(card).toBeHidden();

  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.locator("#cycle-card-range").click();
  await expect(page.locator("#cycle-card-range")).toBeFocused();
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(canvas).toBeFocused();

  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.locator("#cycle-card-range").click();
  await markTrigger(page).click();
  await expect(card).toBeHidden();
});

test("goal edit Escape closes an inner picker without dismissing the cycle card underneath", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  await dragTrayGoalToCanvasCenter(page, "Ship notes");
  await waitForBacklogSettled(page);

  await clickCycleBody(page);
  await expect(page.locator("#cycle-card")).toBeVisible();
  await page.locator(".cycle-card-goal").click();
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();

  await modal.getByRole("button", { name: "Goal status" }).click();
  await expect(modal.locator(".goal-card-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal.locator(".goal-card-popover")).toBeHidden();
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
});

test("clicks inside the teleported goal card do not dismiss tracks", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");
  await openTracks(page);
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await openGoalEdit(page, "Ship notes");
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await modal.getByLabel("Goal title").click();
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await expect(modal).toBeVisible();
});
