import { expect, type Page, test } from "@playwright/test";
import {
  calendarSurface,
  captureNewGoalFromFab,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openGoalEdit,
  resetHarness,
  signUp,
  undoButton,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

const password = "long-enough-password";
const zone = "Europe/Berlin";

let invite = "";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("goal card leaves Undo and the top bar hittable", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await captureNewGoalFromFab(page, "Seed goal", "");
  await openGoalEdit(page, "Seed goal");
  const card = page.locator("#goal-edit-modal");
  await expect(card).toBeVisible();
  const headerCovered = await page.evaluate(() => {
    const undo = document.querySelector('.wt-topbar button[aria-label="Undo"]');
    if (!(undo instanceof HTMLElement)) return true;
    const box = undo.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    if (!(top instanceof Element)) return true;
    return top.closest("#goal-edit-modal") !== null;
  });
  expect(headerCovered).toBe(false);
  await expect(undoButton(page)).toBeVisible();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(card).toBeVisible();
  const scheduleHit = await page.evaluate(() => {
    const chip = document.querySelector("#goal-edit-schedule");
    if (!(chip instanceof HTMLElement)) return false;
    const box = chip.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return top instanceof Node && chip.contains(top);
  });
  expect(scheduleHit).toBe(true);
  await card.getByRole("button", { name: "Schedule cycle" }).click();
  await expect(
    page.getByRole("listbox", { name: "Schedule cycle" }),
  ).toBeVisible();
  await card.getByRole("button", { name: "Schedule cycle" }).click();
  const closeHit = await page.evaluate(() => {
    const close = document.querySelector("#goal-edit-close");
    if (!(close instanceof HTMLElement)) return false;
    const box = close.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return top instanceof Node && close.contains(top);
  });
  expect(closeHit).toBe(true);
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
});

test("captures a goal from the title with Enter and keeps the card on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await captureNewGoalFromFab(page, "Seed goal", "");
  await page.locator("#add-goal-fab").click();
  const card = page.locator("#goal-edit-modal");
  await expect(card).toBeVisible();
  await expect(card.getByLabel("Goal title")).toBeFocused();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  await card.getByLabel("Goal title").fill("Draft alpha release notes");
  await card.getByLabel("Goal title").press("Enter");
  expect(pageErrors).toEqual([]);
  await expect(card.locator("[data-saved='true']")).toHaveText("✓ Saved");
  await expect(card).toBeVisible();
  const box = await card.locator(".goal-edit-panel").boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
});

test("shows parent crumbs, a status icon, via-parent blocks, and a human due", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addNamedGoal(page, "Product Alpha");
  await addNamedGoal(page, "Alpha Launch");
  await addNamedGoal(page, "Draft alpha release notes");
  await closeFocusForPlanning(page);

  await openGoalEdit(page, "Alpha Launch");
  const launch = page.locator("#goal-edit-modal");
  await launch.getByRole("button", { name: "Parent goal" }).click();
  await page
    .getByRole("listbox", { name: "Choose parent" })
    .getByRole("option", { name: "Product Alpha" })
    .click();
  await launch.getByRole("button", { name: "Close" }).click();

  await openGoalEdit(page, "Draft alpha release notes");
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Parent goal" }).click();
  await page
    .getByRole("listbox", { name: "Choose parent" })
    .getByRole("option", { name: "Alpha Launch" })
    .click();
  await expect(card.getByRole("navigation", { name: "Parent" })).toContainText(
    "Product Alpha",
  );
  await expect(card.getByRole("navigation", { name: "Parent" })).toContainText(
    "Alpha Launch",
  );
  await expect(card.getByLabel("Goal status")).toHaveAttribute(
    "data-state",
    "needsAction",
  );
  await card.getByLabel("Goal status").click();
  await page.getByRole("option", { name: "In progress" }).click();
  await expect(card.getByLabel("Goal status")).toHaveAttribute(
    "data-state",
    "inProgress",
  );
  await expect(card.getByText("via parent")).toBeVisible();
  await expect(card.getByText("Alpha Launch via parent")).toBeVisible();

  await card.getByRole("button", { name: "Due" }).click();
  await card.getByLabel("Natural date").fill("not a date");
  await card.getByLabel("Natural date").press("Enter");
  await expect(card.getByRole("alert")).toHaveText("Could not read that date");
  await card.getByLabel("Natural date").fill("today");
  await card.getByLabel("Natural date").press("Enter");
  await expect(card.getByRole("button", { name: "Due" })).toContainText("Due");
  await expect(card.getByRole("button", { name: "Due" })).not.toContainText(
    "Add due date",
  );
  await card.getByRole("button", { name: "Close" }).click();
});

test("parent picker hides descendants that would cycle", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addNamedGoal(page, "Alpha Launch");
  await addNamedGoal(page, "Draft alpha release notes");
  await closeFocusForPlanning(page);

  await openGoalEdit(page, "Draft alpha release notes");
  const notes = page.locator("#goal-edit-modal");
  await notes.getByRole("button", { name: "Parent goal" }).click();
  await page
    .getByRole("listbox", { name: "Choose parent" })
    .getByRole("option", { name: "Alpha Launch" })
    .click();
  await notes.getByRole("button", { name: "Close" }).click();

  await openGoalEdit(page, "Alpha Launch");
  const launch = page.locator("#goal-edit-modal");
  await launch.getByRole("button", { name: "Parent goal" }).click();
  await expect(
    page
      .getByRole("listbox", { name: "Choose parent" })
      .getByRole("option", { name: "Draft alpha release notes" }),
  ).toHaveCount(0);
});

test("types notes with Shift+Enter and @ without a page error", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addNamedGoal(page, "Alpha Launch");
  await closeFocusForPlanning(page);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  await page.locator("#add-goal-fab").click();
  const card = page.locator("#goal-edit-modal");
  await expect(card).toBeVisible();
  await card.getByLabel("Goal title").fill("Draft alpha release notes");
  await card.getByLabel("Goal title").press("Enter");
  const notes = card.getByRole("textbox", { name: "Goal description" });
  await expect(notes).toBeVisible();
  await notes.click();
  await notes.pressSequentially("First line");
  await notes.press("Shift+Enter");
  await notes.pressSequentially("Second line");
  await expect(notes.locator("p")).toHaveCount(1);
  await expect(notes.locator("p br")).toHaveCount(1);
  await expect(notes.locator("p")).toContainText("First line");
  await expect(notes.locator("p")).toContainText("Second line");
  await notes.pressSequentially(" @alp");
  await expect(card.getByRole("region", { name: "Link a goal" })).toBeVisible();
  expect(pageErrors).toEqual([]);
  await notes.press("Escape");
  await expect(card.getByRole("region", { name: "Link a goal" })).toHaveCount(
    0,
  );
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
});

test("discards an uncaptured draft when Delete is clicked", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await captureNewGoalFromFab(page, "Seed goal", "");
  await closeFocusForPlanning(page);
  await page.locator("#add-goal-fab").click();
  const card = page.locator("#goal-edit-modal");
  await expect(card).toBeVisible();
  await card.getByLabel("Goal title").fill("Uncaptured draft");
  await card.getByRole("button", { name: "Delete · Undoable" }).click();
  await expect(card).toBeHidden();
  await expect(page.getByText("Uncaptured draft")).toHaveCount(0);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
});

test("deletes a goal and restores it with undo", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addNamedGoal(page, "Carry");
  await closeFocusForPlanning(page);
  await openGoalEdit(page, "Carry");
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Delete · Undoable" }).click();
  await expect(card).toBeHidden();
  await expect(page.locator("#notice")).toContainText("Removed");
  await page.keyboard.press("ControlOrMeta+z");
  await openGoalEdit(page, "Carry");
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
});

async function addNamedGoal(page: Page, title: string): Promise<void> {
  await closeFocusForPlanning(page);
  await page.locator("#add-goal-fab").click();
  const firstGoal = page.locator("#first-goal-prompt");
  const card = page.locator("#goal-edit-modal");
  await expect(firstGoal.or(card)).toBeVisible();
  if (await firstGoal.isVisible()) {
    await firstGoal.getByLabel("Goal title").fill(title);
    await firstGoal.getByRole("button", { name: "Add goal" }).click();
    await expect(firstGoal).toBeHidden();
    return;
  }
  await expect(card).toBeVisible();
  await card.getByLabel("Goal title").fill(title);
  await card.getByLabel("Goal title").press("Enter");
  await expect(card.locator("[data-saved='true']")).toBeVisible();
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}
