import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  createPlan,
  deleteDatabase,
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
  await page.locator("#add-track").click();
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
  await expect(page.locator("#cycle-card-close")).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.locator("#cycle-card-range")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#cycle-card-close")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(canvas).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.locator("#mark-trigger").click();
  await expect(card).toBeHidden();

  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.locator("#cycle-card-range").click();
  const popover = page.locator("#cycle-endpoint-popover");
  await expect(popover).toBeVisible();
  await expect(card).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  await expect(canvas).toBeFocused();

  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.locator("#cycle-card-range").click();
  await expect(popover).toBeVisible();
  await page.locator("#mark-trigger").click();
  await expect(popover).toBeHidden();
  await expect(card).toBeHidden();
});

test("goal edit Escape closes an inner picker without dismissing the cycle card underneath", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const canvas = page.locator("canvas.plan-board-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const trayHeight = await liveTrayHeight(page);
  const chipX = box.x + 12 + 40;
  const chipY = box.y + box.height - trayHeight + 28;
  const cycleX = box.x + box.width / 2;
  const cycleY = box.y + (box.height - trayHeight) / 2;
  await page.mouse.move(chipX, chipY);
  await page.mouse.down();
  await page.mouse.move(cycleX, cycleY, { steps: 12 });
  await page.mouse.up();
  await waitForBacklogSettled(page);

  await page.mouse.click(cycleX, cycleY);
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
  await page.locator("#add-track").click();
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

async function liveTrayHeight(page: Page): Promise<number> {
  const frame = page.locator(".scene-frame");
  await expect(frame).toBeVisible();
  await expect
    .poll(async () => {
      const raw = await frame.evaluate((node) =>
        getComputedStyle(node).getPropertyValue("--wt-tray-height"),
      );
      const height = Number.parseFloat(raw);
      return Number.isFinite(height) ? height : 0;
    })
    .toBeGreaterThan(28);
  const raw = await frame.evaluate((node) =>
    getComputedStyle(node).getPropertyValue("--wt-tray-height"),
  );
  return Number.parseFloat(raw);
}
