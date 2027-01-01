import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import {
  choose,
  closeModal,
  confirmation,
  fillAndSave,
  modal,
  openCycle,
  openDuration,
  openGoal,
  openPlan,
  openPlansMenu,
  pickDay,
  popover,
  setDurationCount,
  setTime,
  undoToast,
} from "../modals.ts";
import { PREVIEW_PATH } from "./builds.ts";
import { boxOf } from "./calendar-geometry.ts";

const { goals, cycles, tracks } = SEED;

async function openPreview(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(page.locator(".wt-tray [data-goal]")).toHaveCount(17);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
}

const button = (page: Page, name: string) =>
  modal(page).getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  modal(page).getByRole("textbox", { name, exact: true });
const trayGoal = (page: Page, id: string) =>
  page.locator(`.wt-tray [data-goal="${id}"]`);
const card = (page: Page, id: string) =>
  page.locator(`[data-cycle-card="${id}"]`);

test.beforeEach(async ({ page }) => {
  await openPreview(page);
});

test("the top bar stays above and usable while a modal is open", async ({
  page,
}) => {
  await openGoal(page, goals.build);
  const bar = await boxOf(page.locator(".wt-topbar"));
  const scrim = await boxOf(page.locator(".wt-modal-scrim"));
  expect(scrim.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  const medallion = await boxOf(page.locator(".wt-account-trigger"));
  const onTop = await page.evaluate(
    ([x, y]) =>
      document.elementFromPoint(x ?? 0, y ?? 0)?.closest(".wt-topbar") !== null,
    [medallion.x + medallion.width / 2, medallion.y + medallion.height - 2],
  );
  expect(onTop).toBe(true);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator(".wt-workspace")).toHaveAttribute("inert");

  const menu = await openPlansMenu(page);
  await menu.getByRole("button", { name: "Edit Garden" }).click();
  await expect(modal(page)).toHaveAttribute("aria-label", "Garden");
  await expect(page.locator(".wt-workspace")).toHaveAttribute("inert");
  await page.keyboard.press("Escape");
  await expect(page.locator(".wt-workspace")).not.toHaveAttribute("inert");
});

test("modals close with Escape, the close button and the backdrop", async ({
  page,
}) => {
  await openGoal(page, goals.build);
  await expect(
    modal(page).getByRole("button", { name: /^(Save|Done)$/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);

  await openGoal(page, goals.build);
  await closeModal(page);

  await openGoal(page, goals.build);
  await page.locator(".wt-modal-scrim").click({ position: { x: 20, y: 300 } });
  await expect(modal(page)).toHaveCount(0);
});

test("goal edits save on blur and undo", async ({ page }) => {
  await openGoal(page, goals.build);
  await fillAndSave(field(page, "Title"), "Ship backlog tray");
  await expect(trayGoal(page, goals.build)).toContainText("Ship backlog tray");
  await fillAndSave(field(page, "Description"), "All of it.");
  await fillAndSave(field(page, "Outcome"), "Shipped.");

  const state = "State of Ship backlog tray: In progress";
  await choose(page, button(page, state), state, "Done");
  await expect(
    trayGoal(page, goals.build).locator(".wt-goal-state"),
  ).toHaveAttribute("data-state", "completed");

  await page
    .locator(".wt-history")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(
    trayGoal(page, goals.build).locator(".wt-goal-state"),
  ).toHaveAttribute("data-state", "inProgress");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(
    trayGoal(page, goals.build).locator(".wt-goal-state"),
  ).toHaveAttribute("data-state", "completed");

  await field(page, "Description").fill("Saved on Escape.");
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await openGoal(page, goals.build);
  await expect(field(page, "Description")).toHaveValue("Saved on Escape.");
  await expect(field(page, "Outcome")).toHaveValue("Shipped.");
});

test("goals navigate, reparent and unlink", async ({ page }) => {
  await openGoal(page, goals.build);
  await button(page, "Next: Test backlog tray").click();
  await expect(modal(page)).toHaveAttribute("aria-label", "Test backlog tray");
  await button(page, "Previous: Build backlog tray").click();
  await modal(page).locator(".wt-split-crumb-title").click();
  await expect(modal(page)).toHaveAttribute("aria-label", "Prepare release");

  await button(page, "Parent").click();
  const parents = popover(page, "Parent");
  await expect(
    parents.getByRole("button", { name: "Build backlog tray" }),
  ).toHaveCount(0);
  await parents.getByRole("button", { name: "Land calendar preview" }).click();
  await expect(trayGoal(page, goals.draft)).toHaveAttribute("data-depth", "1");

  await choose(page, button(page, "Parent"), "Parent", "Unlink from parent");
  await expect(trayGoal(page, goals.draft)).toHaveAttribute("data-depth", "0");

  await modal(page)
    .getByRole("region", { name: "Subgoals" })
    .getByRole("button", { name: "Design backlog tray", exact: true })
    .click();
  await expect(modal(page)).toHaveAttribute(
    "aria-label",
    "Design backlog tray",
  );

  await button(page, "Add subgoal").click();
  await field(page, "Add subgoal").fill("Sketch");
  await field(page, "Add subgoal").press("Enter");
  await expect(trayGoal(page, goals.design)).toHaveAttribute(
    "data-parent",
    "true",
  );
});

test("dependencies, schedule and due date change from the goal", async ({
  page,
}) => {
  await openGoal(page, goals.publish);
  await button(page, "Add blocks").click();
  const candidates = popover(page, "Add blocks");
  await expect(
    candidates.getByRole("button", { name: "Test backlog tray" }),
  ).toHaveCount(0);
  await candidates.getByRole("button", { name: "Run review pass" }).click();
  const blocks = modal(page).getByRole("region", { name: "Blocks" });
  await expect(
    blocks.getByRole("button", { name: "Run review pass", exact: true }),
  ).toBeVisible();
  await blocks.getByRole("button", { name: "Remove Run review pass" }).click();
  await expect(blocks.getByRole("listitem")).toHaveCount(0);

  await button(page, "Cycle").click();
  const options = popover(page, "Cycle");
  await expect(options.getByRole("button")).toHaveCount(6);
  await options.getByRole("button").nth(1).click();
  await expect(card(page, cycles.thisWeek)).toContainText(
    "Publish release notes",
  );
  await choose(page, button(page, "Cycle"), "Cycle", "No cycle");
  await expect(card(page, cycles.thisWeek)).not.toContainText(
    "Publish release notes",
  );

  await button(page, "Due").click();
  const picker = popover(page, "Due date");
  await pickDay(page, picker, 2027, "March", 10);
  await setTime(picker, 9, 15);
  await expect(button(page, "Due")).toContainText("Mar 10 · 09:15");
  await picker.getByRole("button", { name: "Clear" }).click();
  await expect(button(page, "Due")).toContainText("None");
});

test("a scheduled goal opens from its cycle card", async ({ page }) => {
  await card(page, cycles.thisWeek)
    .getByRole("button", { name: "Land calendar preview" })
    .click();
  await expect(modal(page)).toHaveAttribute(
    "aria-label",
    "Land calendar preview",
  );
});

test("dragging a cycle card does not open it", async ({ page }) => {
  const box = await boxOf(card(page, cycles.thisWeek));
  await page.mouse.move(box.x + 30, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 80, { steps: 5 });
  await page.mouse.up();
  await expect(modal(page)).toHaveCount(0);
});

test("cycle intervals propagate and cycles move between tracks", async ({
  page,
}) => {
  await openCycle(page, cycles.gardenMonth);
  const duration = await openDuration(page);
  await duration.getByRole("button", { name: "Day", exact: true }).click();
  await setDurationCount(duration, 25);
  await page.keyboard.press("Escape");
  await expect(duration).toBeHidden();
  await expect(modal(page).locator('[data-field="end"]')).toHaveAttribute(
    "data-pulse",
    /\d/,
  );

  await modal(page).locator('[data-field="start"]').click();
  const picker = popover(page, "Start date");
  await pickDay(page, picker, 2027, "February", 1);
  await setTime(picker, 8, 0);
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(modal(page).locator('[data-field="end"]')).toContainText(
    "Feb 26 · 08:00",
  );
  await expect(modal(page).locator('[data-field="duration"]')).toContainText(
    "25 days",
  );

  await choose(page, button(page, "Track"), "Track", "Garden · Week");
  await expect(button(page, "Track")).toContainText("Garden · Week");
});

test("an overlapping interval is refused", async ({ page }) => {
  await openCycle(page, cycles.today);
  const duration = await openDuration(page);
  const count = duration.getByRole("spinbutton", { name: "Duration count" });
  await count.fill("3");
  await count.press("Enter");
  await expect(duration.getByRole("alert")).toHaveText(
    "It overlaps another cycle",
  );
  await count.fill("-4");
  await count.press("Enter");
  await expect(duration.getByRole("alert")).toHaveText("Enter a whole number");
  await count.fill("1.5");
  await count.press("Enter");
  await expect(duration.getByRole("alert")).toHaveText("Enter a whole number");
  await count.fill("3");
  await count.press("Enter");
  await expect(duration.getByRole("alert")).toHaveText(
    "It overlaps another cycle",
  );
  await page.keyboard.press("Escape");
  await expect(modal(page).locator('[data-field="duration"]')).toContainText(
    "1 day",
  );
});

test("the duration picker adjusts, anchors, and closes on Escape", async ({
  page,
}) => {
  await openCycle(page, cycles.gardenWeek);
  const trigger = modal(page).locator('[data-field="duration"]');
  const start = modal(page).locator('[data-field="start"]');
  const end = modal(page).locator('[data-field="end"]');
  const openedStart = await start.textContent();
  const openedEnd = await end.textContent();
  const picker = await openDuration(page);
  await expect(start).toHaveText(openedStart ?? "");
  await expect(end).toHaveText(openedEnd ?? "");
  await expect(
    picker.getByRole("button", { name: "From Start", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(picker.getByRole("button", { name: "15m" })).toHaveCount(0);

  await picker.getByRole("button", { name: "Day", exact: true }).click();
  await setDurationCount(picker, 3);
  await expect(trigger).toContainText("3 days");
  await expect(start).toHaveText(openedStart ?? "");

  const count = picker.getByRole("spinbutton", { name: "Duration count" });
  await count.fill("2");
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(trigger).toContainText("2 days");
  const reopened = await openDuration(page);
  await reopened.getByRole("button", { name: "Mo", exact: true }).click();
  await expect(trigger).not.toContainText("2 days");
  const committed = (await trigger.textContent()) ?? "";
  const monthCount = reopened.getByRole("spinbutton", {
    name: "Duration count",
  });
  await monthCount.fill("10000000");
  await monthCount.press("Enter");
  await expect(reopened.getByRole("alert")).toHaveText(
    "That duration is out of range",
  );
  await expect(monthCount).toHaveAttribute("aria-valuenow", "2");
  await page.keyboard.press("Escape");
  await expect(reopened).toBeHidden();
  await expect(trigger).toHaveText(committed);

  await end.click();
  const endPicker = popover(page, "End date");
  await setTime(endPicker, 9, 0);
  await page.keyboard.press("Escape");
  await expect(endPicker).toBeHidden();
  const anchored = await openDuration(page);
  await expect(
    anchored.getByRole("button", { name: "Until End", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const keptEnd = await end.textContent();
  await anchored.getByRole("button", { name: "1 day", exact: true }).click();
  await expect(trigger).toContainText("1 day");
  await expect(end).toHaveText(keptEnd ?? "");
  await page.keyboard.press("Escape");
  await expect(anchored).toBeHidden();
  await expect(modal(page)).toHaveCount(1);
  await expect(trigger).toBeFocused();
});

test("the picker resolves repeated and skipped times", async ({ page }) => {
  await openGoal(page, goals.publish);
  await button(page, "Due").click();
  const picker = popover(page, "Due date");
  await pickDay(page, picker, 2027, "October", 31);
  await setTime(picker, 2, 30);
  const repeated = picker.getByRole("group", { name: "02:30 occurs twice" });
  const instances = repeated.getByRole("button");
  await expect(instances).toHaveCount(2);
  await expect(instances.first()).toHaveAttribute("aria-pressed", "true");
  await instances.last().click();
  await expect(instances.last()).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Due")).toContainText("Oct 31 · 02:30");

  await pickDay(page, picker, 2027, "March", 28);
  const skipped = picker.getByRole("group", { name: "02:30 is skipped" });
  await expect(skipped.getByRole("button")).toHaveCount(2);
  await skipped.getByRole("button").first().click();
  await expect(button(page, "Due")).toContainText("Mar 28 · 01:30");
});

test("a new cycle is created on its track", async ({ page }) => {
  await page.locator(`[data-new-cycle="${tracks.gardenWeek}"]`).click();
  await expect(
    modal(page).getByRole("region", { name: "Goals", exact: true }),
  ).toBeVisible();
  await expect(button(page, "Track")).toContainText("Garden · Week");
  await closeModal(page);
  await expect(page.locator("[data-cycle-card]")).toHaveCount(11);
});

test("single deletes are instant and undoable", async ({ page }) => {
  await openGoal(page, goals.build);
  await button(page, "Delete goal").click();
  await expect(modal(page)).toHaveCount(0);
  await expect(trayGoal(page, goals.build)).toHaveCount(0);
  await expect(undoToast(page)).toContainText('Deleted "Build backlog tray"');
  await undoToast(page).getByRole("button", { name: "Undo" }).click();
  await expect(trayGoal(page, goals.build)).toHaveAttribute("data-depth", "1");

  await openCycle(page, cycles.lastWeek);
  await button(page, "Delete cycle").click();
  await expect(card(page, cycles.lastWeek)).toHaveCount(0);
  await undoToast(page).getByRole("button", { name: "Undo" }).click();
  await expect(card(page, cycles.lastWeek)).toHaveCount(1);
});

test("cascading deletes confirm their blast radius", async ({ page }) => {
  await openCycle(page, cycles.today);
  await button(page, "Delete cycle").click();
  await expect(confirmation(page)).toContainText(
    "Unschedules 1 goal in this cycle.",
  );
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toHaveCount(0);
  await expect(modal(page)).toHaveCount(1);
  await button(page, "Delete cycle").click();
  await confirmation(page)
    .getByRole("button", { name: "Delete cycle" })
    .click();
  await expect(card(page, cycles.today)).toHaveCount(0);

  await openPlan(page, "Garden");
  await button(page, "Delete plan").click();
  await expect(confirmation(page)).toContainText(
    "Removes 2 tracks, 2 cycles, and 5 goals in this plan.",
  );
  await confirmation(page).getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation(page)).toHaveCount(0);
  await button(page, "Delete plan").click();
  await confirmation(page).getByRole("button", { name: "Delete plan" }).click();
  await expect(page.locator("[data-track-header]")).toHaveCount(3);
  await undoToast(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await expect(trayGoal(page, goals.sow)).toHaveAttribute("data-depth", "1");
});

test("plans and tracks are created, edited and removed", async ({ page }) => {
  const menu = await openPlansMenu(page);
  await menu.getByRole("button", { name: "New plan" }).click();
  await expect(modal(page)).toHaveAttribute("aria-label", "New plan");
  await fillAndSave(field(page, "Plan title"), "Workshop");
  await expect(modal(page)).toHaveAttribute("aria-label", "Workshop");

  await button(page, "berry").click();
  await expect(button(page, "berry")).toHaveAttribute("aria-pressed", "true");
  const header = page
    .locator("[data-track-header]")
    .filter({ hasText: "Workshop" });
  await expect(header.locator(".wt-plan-dot")).toHaveAttribute(
    "style",
    /berry/,
  );

  await button(page, "Add track").click();
  const rows = modal(page).locator(".wt-track-row");
  await expect(rows).toHaveCount(2);
  await choose(
    page,
    button(page, "Scale of Week 2"),
    "Scale of Week 2",
    "Month",
  );
  await expect(rows.locator(".wt-scale-select")).toHaveText(["Week", "Month"]);
  await button(page, "Move Month up").click();
  await expect(rows.locator(".wt-scale-select")).toHaveText(["Month", "Week"]);
  await button(page, "Delete Month").click();
  await expect(rows).toHaveCount(1);
  await expect(undoToast(page)).toContainText('Deleted "Month"');

  await closeModal(page);
  await openPlan(page, "Studio");
  await button(page, "Delete Day").click();
  await expect(confirmation(page)).toContainText(
    "Removes 3 cycles in this track and unschedules 3 goals.",
  );
  await confirmation(page)
    .getByRole("button", { name: "Delete track" })
    .click();
  await expect(
    page.locator(`[data-track-header="${tracks.studioDay}"]`),
  ).toHaveCount(0);
});

test("modals fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlan(page, "Studio");
  const box = await boxOf(modal(page));
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
