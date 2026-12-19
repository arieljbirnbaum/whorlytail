import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  createPlan,
  deleteDatabase,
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

test("Enter on focused notice Undo reverses the last mutation", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;

  const trayHeight = await liveTrayHeight(page);
  const chipX = box.x + 12 + 40;
  const chipY = box.y + box.height - trayHeight + 28;
  const cycleX = box.x + box.width / 2;
  const cycleY = box.y + (box.height - trayHeight) / 2;

  const beforeSchedule = await version(page);
  await page.mouse.move(chipX, chipY);
  await page.mouse.down();
  await page.mouse.move(cycleX, cycleY, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeSchedule);
  await waitForBacklogSettled(page);
  await expect(page.locator("#notice")).toContainText("Scheduled");

  const undo = page.locator("#notice-undo");
  await undo.focus();
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await waitForBacklogSettled(page);
  await expect(page.locator("#plan-board")).toHaveAttribute(
    "data-occupant-x",
    "",
  );
});

test("Plan canvas schedules by drag, creates cycles, and edits precise endpoints", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;

  const trayHeight = await liveTrayHeight(page);
  const chipX = box.x + 12 + 40;
  const chipY = box.y + box.height - trayHeight + 28;
  const cycleX = box.x + box.width / 2;
  const cycleY = box.y + (box.height - trayHeight) / 2;

  const beforeSchedule = await version(page);
  await page.mouse.move(chipX, chipY);
  await page.mouse.down();
  await page.mouse.move(cycleX, cycleY, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeSchedule);
  await waitForBacklogSettled(page);
  await expect(page.locator("#notice")).toContainText("Scheduled");
  await page.locator("#notice-undo").click();
  await waitForBacklogSettled(page);
  await expect(page.locator("#plan-board")).toHaveAttribute(
    "data-occupant-x",
    "",
  );
  const beforeReschedule = await version(page);
  await page.mouse.move(chipX, chipY);
  await page.mouse.down();
  await page.mouse.move(cycleX, cycleY, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => version(page))
    .toBeGreaterThan(beforeReschedule);
  await waitForBacklogSettled(page);

  await page.mouse.click(cycleX, cycleY);
  await expect(page.locator("#cycle-card")).toBeVisible();
  await expect(page.locator("#cycle-card")).toContainText("Ship notes");
  await page.locator("#cycle-card-range").click();
  const popover = page.locator("#cycle-endpoint-popover");
  await expect(popover).toBeVisible();
  await expect(popover.getByText(zone)).toBeVisible();
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
  const start = popover.locator("#cycle-endpoint-start");
  await expect(start).toHaveValue(/\d{1,2} [A-Z][a-z]{2} \d{4} · \d{2}:\d{2}/);
  await popover.getByRole("button", { name: "Close" }).click();
  await expect(popover).toBeHidden();

  const board = page.locator("#plan-board");
  await expect(board).toHaveAttribute("data-occupant-x", /\d+/);
  await expect(board).toHaveAttribute("data-occupant-y", /\d+/);
  const occupantX = Number(await board.getAttribute("data-occupant-x"));
  const occupantY = Number(await board.getAttribute("data-occupant-y"));
  const beforeUnschedule = await version(page);
  await page.mouse.move(box.x + occupantX, box.y + occupantY);
  await page.mouse.down();
  await page.mouse.move(chipX, chipY, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => version(page))
    .toBeGreaterThan(beforeUnschedule);
  await waitForBacklogSettled(page);
  await expect(board).toHaveAttribute("data-occupant-x", "");
  await page.mouse.click(cycleX, cycleY);
  await expect(page.locator("#cycle-card")).toBeVisible();
  await expect(page.locator("#cycle-card")).not.toContainText("Ship notes");
  await page.locator("#cycle-card-close").click();
  await expect(page.locator("#cycle-card")).toBeHidden();

  const emptyX = box.x + box.width / 2;
  const emptyY = box.y + 36;
  const beforeCreate = await version(page);
  await page.mouse.click(emptyX, emptyY);
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeCreate);
  await waitForBacklogSettled(page);

  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel.locator(".cycle-row")).toHaveCount(2);
  await expect(panel.locator('input[type="datetime-local"]')).toHaveCount(0);
  await expect(panel.getByLabel(/Cycle start/).first()).toHaveValue(
    /\d{1,2} [A-Z][a-z]{2} \d{4} · \d{2}:\d{2}/,
  );
});

test("outside click dismisses the endpoint popover without creating a cycle", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;

  const trayHeight = await liveTrayHeight(page);
  const chipX = box.x + 12 + 40;
  const chipY = box.y + box.height - trayHeight + 28;
  const cycleX = box.x + box.width / 2;
  const cycleY = box.y + (box.height - trayHeight) / 2;

  const beforeSchedule = await version(page);
  await page.mouse.move(chipX, chipY);
  await page.mouse.down();
  await page.mouse.move(cycleX, cycleY, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeSchedule);
  await waitForBacklogSettled(page);

  await page.mouse.click(cycleX, cycleY);
  await expect(page.locator("#cycle-card")).toBeVisible();
  await page.locator("#cycle-card-range").click();
  const popover = page.locator("#cycle-endpoint-popover");
  await expect(popover).toBeVisible();
  await expect(popover.getByText("e.g. 23 Dec 2026 · 23:59")).toBeVisible();

  const beforeDismiss = await version(page);
  await page.mouse.click(box.x + box.width / 2, box.y + 36);
  await expect(popover).toBeHidden();
  await expect(page.locator("#cycle-card")).toBeHidden();
  await page.waitForTimeout(400);
  await expect.poll(async () => version(page)).toBe(beforeDismiss);

  await page.locator("#show-tracks").click();
  await expect(page.locator("#tracks-panel").locator(".cycle-row")).toHaveCount(
    1,
  );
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

async function version(page: Page): Promise<number> {
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  return raw === null ? 0 : Number(raw);
}
