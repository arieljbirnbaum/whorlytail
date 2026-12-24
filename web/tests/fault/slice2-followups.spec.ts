import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  createPlan,
  deleteDatabase,
  dragTrayGoalToCanvasCenter,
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

test("plus popover standalone sequence and subgoal modes", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Anchor", "");

  await page.locator("#add-goal-fab").click();
  await expect(
    page.getByRole("menuitem", { name: "Add standalone goal" }),
  ).toBeEnabled();
  await page.getByRole("menuitem", { name: "Add standalone goal" }).click();
  await captureCreatedGoal(page, "Standalone");
  await expect(
    page.locator("#backlog-tray .wt-goal").filter({ hasText: "Standalone" }),
  ).toBeVisible();

  await page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Anchor" })
    .locator(".wt-goal-open")
    .click();
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(page.locator("#goal-edit-modal")).toBeHidden();

  await page.locator("#add-goal-fab").click();
  await expect(
    page.getByRole("menuitem", { name: "Add subgoal" }),
  ).toBeEnabled();
  await page.getByRole("menuitem", { name: "Add subgoal" }).click();
  await captureCreatedGoal(page, "Child");
  const child = page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Child" });
  await expect(child).toBeVisible();
  await expect(child).toHaveAttribute("style", /margin-left:\s*12px/);

  await page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Child" })
    .locator(".wt-goal-open")
    .click();
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(page.locator("#goal-edit-modal")).toBeHidden();

  await page.locator("#add-goal-fab").click();
  await page.getByRole("menuitem", { name: "Add next in sequence" }).click();
  await captureCreatedGoal(page, "Sibling");
  const sibling = page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Sibling" });
  await expect(sibling).toBeVisible();
  await expect(sibling).toHaveAttribute("style", /margin-left:\s*12px/);
});

test("pointercancel aborts a tray drag without scheduling", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const goal = page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Ship notes" });
  const canvas = page.locator("canvas.plan-board-canvas");
  const goalBox = await goal.boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(goalBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  if (goalBox === null || canvasBox === null) return;

  const pointerIdPromise = page.evaluate(() => {
    return new Promise<number>((resolve) => {
      window.addEventListener(
        "pointerdown",
        (event) => {
          resolve(event.pointerId);
        },
        { capture: true, once: true },
      );
    });
  });
  await page.mouse.move(
    goalBox.x + goalBox.width / 2,
    goalBox.y + goalBox.height / 2,
  );
  await page.mouse.down();
  const pointerId = await pointerIdPromise;
  await page.mouse.move(
    canvasBox.x + canvasBox.width / 2,
    canvasBox.y + canvasBox.height / 2,
    { steps: 8 },
  );
  await page.evaluate((cancelledPointerId) => {
    window.dispatchEvent(
      new PointerEvent("pointercancel", {
        pointerId: cancelledPointerId,
        bubbles: true,
      }),
    );
  }, pointerId);
  await page.mouse.up();
  await expect(goal).toBeVisible();
  await expect(page.locator("#plan-board")).toHaveAttribute(
    "data-occupant-x",
    "",
  );
});

test("a canvas drop outside a cycle does not unschedule", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ship notes", "");

  const beforeSchedule = await version(page);
  await dragTrayGoalToCanvasCenter(page, "Ship notes");
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeSchedule);
  await waitForBacklogSettled(page);

  const board = page.locator("#plan-board");
  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(board).toHaveAttribute("data-occupant-x", /\d+/);
  const occupantX = Number(await board.getAttribute("data-occupant-x"));
  const occupantY = Number(await board.getAttribute("data-occupant-y"));
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;

  await page.mouse.move(canvasBox.x + occupantX, canvasBox.y + occupantY);
  await page.mouse.down();
  await page.mouse.move(canvasBox.x + 8, canvasBox.y + 8, { steps: 8 });
  await page.mouse.up();
  await expect(board).toHaveAttribute("data-occupant-x", /\d+/);
  await expect(
    page.locator("#backlog-tray .wt-goal").filter({ hasText: "Ship notes" }),
  ).toHaveCount(0);
});

test("dropping a scheduled goal on the tray unschedules it", async ({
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
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;

  const beforeSchedule = await version(page);
  await dragTrayGoalToCanvasCenter(page, "Ship notes");
  await expect.poll(async () => version(page)).toBeGreaterThan(beforeSchedule);
  await waitForBacklogSettled(page);
  await page.locator("#backlog-tray").click({ position: { x: 24, y: 24 } });

  const board = page.locator("#plan-board");
  await expect(board).toHaveAttribute("data-occupant-x", /\d+/);
  await expect(board).toHaveAttribute("data-occupant-y", /\d+/);
  const occupantX = Number(await board.getAttribute("data-occupant-x"));
  const occupantY = Number(await board.getAttribute("data-occupant-y"));
  const tray = page.locator("#backlog-tray");
  const trayBox = await tray.boundingBox();
  expect(trayBox).not.toBeNull();
  if (trayBox === null) return;
  const beforeUnschedule = await version(page);
  await page.mouse.move(canvasBox.x + occupantX, canvasBox.y + occupantY);
  await page.mouse.down();
  await page.mouse.move(
    trayBox.x + trayBox.width / 2,
    trayBox.y + trayBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect
    .poll(async () => version(page))
    .toBeGreaterThan(beforeUnschedule);
  await expect(
    page.locator("#backlog-tray .wt-goal").filter({ hasText: "Ship notes" }),
  ).toBeVisible();
});

test("overdue unfinished pip reacts to due and completion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Late tray", "");
  await expect(page.locator("#tray-drawer-handle")).toBeVisible();
  await expect(page.locator("#tray-drawer-handle .wt-drawer-pip")).toHaveCount(
    0,
  );

  await page.locator("#tray-drawer-handle").click();
  await openGoalEdit(page, "Late tray");
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Due" }).click();
  await card.getByLabel("Natural date").fill(naturalDate(-4));
  await card.getByLabel("Natural date").press("Enter");
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
  await page.locator("#tray-drawer-handle").click();
  await expect(page.locator("#backlog-tray")).toBeHidden();
  await expect(
    page.locator("#tray-drawer-handle .wt-drawer-pip"),
  ).toBeVisible();

  await page.locator("#tray-drawer-handle").click();
  await page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Late tray" })
    .locator(".wt-glyph")
    .click();
  await page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: "Late tray" })
    .locator(".wt-glyph")
    .click();
  await page.locator("#tray-drawer-handle").click();
  await expect(page.locator("#tray-drawer-handle .wt-drawer-pip")).toHaveCount(
    0,
  );
});

async function captureCreatedGoal(page: Page, title: string): Promise<void> {
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await modal.getByLabel("Goal title").fill(title);
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}

async function version(page: Page): Promise<number> {
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  return raw === null ? 0 : Number(raw);
}

function naturalDate(dayOffset: number): string {
  const instant = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const month = months[instant.getMonth()];
  if (month === undefined) return String(instant.getFullYear());
  return `${String(instant.getDate())} ${month} ${String(instant.getFullYear())}`;
}
