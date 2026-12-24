import { expect, test } from "@playwright/test";
import {
  addFirstTrack,
  addGoal,
  calendarSurface,
  createPlan,
  deleteDatabase,
  dragTrayGoalToCanvasCenter,
  focusSurface,
  openTracks,
  plansTrigger,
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

test("Plan canvas arrow keys skip empty tracks, pan selection, and clear stale selection", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  await openTracks(page);
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await panel.locator("#tracks-add-track").click();
  await waitForBacklogSettled(page);
  await panel.locator("#tracks-add-track").click();
  await waitForBacklogSettled(page);
  await expect(panel.locator(".tracks-row")).toHaveCount(3);
  await panel
    .locator(".tracks-row")
    .nth(1)
    .getByRole("button", { name: "Remove cycle" })
    .click();
  await waitForBacklogSettled(page);
  await expect(
    panel.locator(".tracks-row").nth(1).locator(".cycle-row"),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();

  const canvas = page.locator("canvas.plan-board-canvas");
  await canvas.focus();
  await page.keyboard.press("ArrowDown");
  const firstCycle = await canvas.getAttribute("data-selected-cycle");
  expect(firstCycle).not.toBeNull();
  await page.keyboard.press("ArrowRight");
  const thirdCycle = await canvas.getAttribute("data-selected-cycle");
  expect(thirdCycle).not.toBeNull();
  expect(thirdCycle).not.toBe(firstCycle);

  await plansTrigger(page).click();
  await page.locator("#create-plan-form").getByLabel("Name").fill("Away");
  await page
    .locator("#create-plan-form")
    .getByRole("button", { name: "Create plan" })
    .click();
  await expect(page.locator("#plans-menu-panel")).toBeHidden();
  await expect(page.locator("#board-empty")).toBeVisible();
  const focus = focusSurface(page);
  if ((await focus.getAttribute("aria-pressed")) === "true")
    await calendarSurface(page).dispatchEvent("click");
  await expect(canvas).not.toHaveAttribute("data-selected-cycle", /.+/);
});

test("Enter on a selected scheduled goal opens the goal card", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  await dragTrayGoalToCanvasCenter(page, "Ship notes");
  await waitForBacklogSettled(page);

  await canvas.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(canvas).toHaveAttribute("data-selected-goal", /.+/);
  await page.keyboard.press("Enter");
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
});
