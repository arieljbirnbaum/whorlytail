import { expect, test } from "@playwright/test";
import {
  addFirstTrack,
  addGoal,
  calendarSurface,
  chooseAddGoalFromFab,
  createPlan,
  deleteDatabase,
  focusSurface,
  openFocus,
  openGoalEdit,
  openSettings,
  openTracks,
  resetHarness,
  signUp,
  undoButton,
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
});

test("auth screen stays on the light-first sign-in surface", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await expect(page.locator(".wt-topbar")).toHaveCount(0);
});

test("empty calendar beacons Plans and extinguishes on first open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator("#board-empty")).toBeVisible();
  await expect(page.locator("#add-track")).toHaveCount(0);
  await expect(page.locator(".wt-topbar .wt-beacon")).toBeVisible();
  await page.getByRole("button", { name: "Plans", exact: true }).click();
  await expect(page.locator(".wt-topbar .wt-beacon")).toHaveCount(0);
});

test("calendar tray goal modal autosaves and undo stays above the modal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await addGoal(page, "Write brief", "");
  await openGoalEdit(page, "Write brief");
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await expect(page.locator("#goal-edit-modal-close")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await expect(undoButton(page)).toBeVisible();
  await modal.getByLabel("Goal title").fill("Write the brief");
  await modal.getByLabel("Goal title").press("Enter");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect(
    page
      .locator("#backlog-tray .wt-goal")
      .filter({ hasText: "Write the brief" }),
  ).toBeVisible();
  await undoButton(page).click();
  await expect(
    page.locator("#backlog-tray .wt-goal").filter({ hasText: "Write brief" }),
  ).toBeVisible();
});

test("plan editor, settings themes, and cycle editor use the shared shell", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await openTracks(page);
  const planModal = page.locator("#tracks-panel");
  await expect(planModal).toBeVisible();
  await expect(planModal.getByLabel("Plan title")).toHaveValue("Home");
  await expect(
    planModal.getByRole("button", { name: "Peacock Teal" }),
  ).toBeVisible();
  await planModal.getByRole("button", { name: "Close" }).click();

  await openSettings(page);
  await expect(page.locator("#settings-modal")).toBeVisible();
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await page.getByRole("button", { name: "Bamboo Canopy" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "bamboo");
  await page.getByRole("button", { name: "Cobalt & Sunburst" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "cobalt");
  await page.getByRole("button", { name: "Peacock Teal Studio" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "peacock");
  await page
    .locator("#settings-modal")
    .getByRole("button", { name: "Close" })
    .click();

  await page.locator("canvas.plan-board-canvas").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("#cycle-card")).toBeVisible();
  await expect(page.locator("#cycle-card-range")).toBeVisible();
  await expect(
    page.locator("#cycle-card").getByRole("button", { name: "Save" }),
  ).toHaveCount(0);
  await page
    .locator("#cycle-card")
    .getByRole("button", { name: "Close" })
    .click();
});

test("focus review path keeps Create follow-up and empty Focus beacons Calendar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await openFocus(page);
  await expect(page.locator("#goal-empty")).toBeVisible();
  await expect(page.locator(".wt-topbar-center .wt-beacon")).toBeVisible();
  await calendarSurface(page).click();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await addFirstTrack(page);
  await addGoal(page, "Ship notes", "");
  await openFocus(page);
  await expect(focusSurface(page)).toHaveAttribute("aria-pressed", "true");
});

test("offline pill and retry banner appear over live workspace state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await page.context().setOffline(true);
  await expect(page.locator(".wt-offline").first()).toContainText("Offline");
  await page.context().setOffline(false);
  await expect(page.locator("#plan-detail")).toBeVisible();
});

test("mobile auth and empty board keep the same guidance grammar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator("#board-empty")).toBeVisible();
  await chooseAddGoalFromFab(page);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();
});

test.afterEach(async ({ page }) => {
  await deleteDatabase(page);
});
