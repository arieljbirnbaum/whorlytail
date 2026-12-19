import { expect, type Page, test } from "@playwright/test";
import {
  TRAY_COMPONENT_GAP,
  TRAY_HANDLE_CONTENT_INSET,
  TRAY_NODE_HEIGHT,
} from "../../src/scene/tray-layout.ts";
import {
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openFocus,
  openGoalEdit,
  resetHarness,
  signUp,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.use({ hasTouch: true });

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("mobile Plan centers the focused track and pager on first load", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await addFourScaleTracks(page);

  const board = page.locator("#plan-board");
  await expectFirstLoadFourTrackFrame(board);

  await page.reload();
  await expect(page.locator("#plan-board")).toBeVisible();
  await expectFirstLoadFourTrackFrame(board);
});

test("mobile Plan keeps a single-row header, readable tracks, and a 44px Focus target", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await addThreeTracks(page);

  await expect(page.locator(".brand")).toBeHidden();
  await expect(page.locator(".brand-mark")).toBeVisible();
  await expect(page.locator(".brand-mark")).toHaveText("W");
  await expect(page.locator("#plans-trigger")).toBeVisible();
  await expect(page.locator("#focus-toggle")).toBeVisible();
  await expect(page.locator(".bar-overflow-trigger")).toBeVisible();
  await expect(page.locator("#plan-mode")).toBeHidden();

  const header = page.locator("header.bar");
  const headerBox = await header.boundingBox();
  expect(headerBox).not.toBeNull();
  if (headerBox === null) return;
  expect(headerBox.height).toBeLessThan(64);

  const focusBox = await page.locator("#focus-toggle").boundingBox();
  expect(focusBox).not.toBeNull();
  if (focusBox === null) return;
  expect(focusBox.height).toBeGreaterThanOrEqual(44);
  expect(focusBox.width).toBeGreaterThanOrEqual(44);

  const board = page.locator("#plan-board");
  await expect(board).toHaveAttribute("data-mobile-layout", "true");
  await expect(board).toHaveAttribute("data-track-count", "3");
  await expect
    .poll(async () =>
      Number(await board.getAttribute("data-focused-track-width")),
    )
    .toBeGreaterThanOrEqual(220);

  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const touchAction = await canvas.evaluate(
    (node) => getComputedStyle(node).touchAction,
  );
  expect(touchAction).toBe("none");

  const beforeFocus = await board.getAttribute("data-scale-focus");
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;
  const startX = canvasBox.x + canvasBox.width * 0.72;
  const startY = canvasBox.y + canvasBox.height * 0.38;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 160, startY, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => board.getAttribute("data-scale-focus"))
    .not.toBe(beforeFocus);

  await page.locator("#focus-toggle").click();
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
  await openFocus(page);
  await closeFocusForPlanning(page);
  await expect(page.locator("#add-goal-fab")).toBeVisible();
});

test("mobile Plan touch tap opens the cycle card", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();

  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;
  await touchTap({
    page,
    pointerId: 1,
    x: canvasBox.x + canvasBox.width * 0.5,
    y: canvasBox.y + canvasBox.height * 0.48,
  });
  await expect(page.locator("#cycle-card")).toBeVisible();
});

test("mobile Plan page.tap keeps the cycle card open until a later outside tap", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();

  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;
  await page.tap(".plan-board-canvas", {
    position: {
      x: canvasBox.width * 0.5,
      y: canvasBox.height * 0.48,
    },
  });
  const card = page.locator("#cycle-card");
  await expect(card).toBeVisible();
  await page.waitForTimeout(400);
  await expect(card).toBeVisible();

  await expect(page.locator(".cycle-chrome-backdrop")).toBeVisible();
  await page.tap(".cycle-chrome-backdrop", {
    position: {
      x: 16,
      y: 16,
    },
  });
  await expect(card).toBeHidden();
});

test("mobile Plan touch pan locks to one axis and pinch zooms time", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await addThreeTracks(page);

  const board = page.locator("#plan-board");
  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;

  const startX = canvasBox.x + canvasBox.width * 0.7;
  const startY = canvasBox.y + canvasBox.height * 0.36;
  const beforeFocus = await board.getAttribute("data-scale-focus");
  const beforeInstant = await board.getAttribute("data-viewed-instant");
  await touchDrag({
    page,
    pointerId: 1,
    fromX: startX,
    fromY: startY,
    toX: startX - 150,
    toY: startY + 6,
  });
  await expect
    .poll(async () => board.getAttribute("data-scale-focus"))
    .not.toBe(beforeFocus);
  await expect(board).toHaveAttribute(
    "data-viewed-instant",
    beforeInstant ?? "",
  );

  const afterHorizontalInstant = await board.getAttribute(
    "data-viewed-instant",
  );
  await touchDrag({
    page,
    pointerId: 2,
    fromX: startX,
    fromY: startY,
    toX: startX + 4,
    toY: startY + 90,
  });
  await expect
    .poll(async () => board.getAttribute("data-viewed-instant"))
    .not.toBe(afterHorizontalInstant);

  const beforeZoom = Number(await board.getAttribute("data-time-zoom"));
  await pinchOut({
    page,
    leftX: canvasBox.x + canvasBox.width * 0.38,
    rightX: canvasBox.x + canvasBox.width * 0.62,
    y: startY,
  });
  await expect
    .poll(async () => Number(await board.getAttribute("data-time-zoom")))
    .toBeGreaterThan(beforeZoom);
});

test("mobile Now edge tick glides back on touch and peeks switch tracks", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await addThreeTracks(page);

  const board = page.locator("#plan-board");
  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;

  const leftPeek = await board.getAttribute("data-left-peek");
  expect(leftPeek).not.toBeNull();
  await touchTap({
    page,
    pointerId: 3,
    x: canvasBox.x + 88,
    y: canvasBox.y + 12,
  });
  await expect(board).toHaveAttribute("data-scale-focus", "0");
  await expect(board).toHaveAttribute("data-scale-label", leftPeek ?? "");

  await touchTap({
    page,
    pointerId: 6,
    x: canvasBox.x + canvasBox.width - 18,
    y: canvasBox.y + 220,
  });
  await expect(board).toHaveAttribute("data-scale-focus", "1");

  const startX = canvasBox.x + canvasBox.width * 0.55;
  const startY = canvasBox.y + canvasBox.height * 0.42;
  const beforeInstant = await board.getAttribute("data-viewed-instant");
  for (let pan = 0; pan < 6; pan += 1) {
    await touchDrag({
      page,
      pointerId: 4,
      fromX: startX,
      fromY: startY,
      toX: startX,
      toY: startY - 140,
    });
    if ((await board.getAttribute("data-now-tick")) === "true") break;
  }
  await expect(board).toHaveAttribute("data-now-tick", "true");
  const tickY = Number(await board.getAttribute("data-now-tick-y"));
  expect(tickY).toBeGreaterThanOrEqual(36);
  const tickX = Number(await board.getAttribute("data-now-tick-x"));
  const pannedInstant = await board.getAttribute("data-viewed-instant");
  expect(pannedInstant).not.toBe(beforeInstant);
  await touchTap({
    page,
    pointerId: 5,
    x: canvasBox.x + tickX,
    y: canvasBox.y + tickY,
  });
  await expect
    .poll(async () => board.getAttribute("data-viewed-instant"))
    .not.toBe(pannedInstant);
  await expect(board).toHaveAttribute("data-now-tick", "");
});

test("mobile Backlog touch scroll stays on the tree under the finger", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Alpha");
  await addGoal(page, "Alpha parent", "");
  await addGoal(page, "Alpha child", "");
  await addGoal(page, "Bravo parent", "");
  await addGoal(page, "Bravo child", "");
  await setParent(page, "Alpha child", "Alpha parent");
  await setParent(page, "Bravo child", "Bravo parent");

  const board = page.locator("#plan-board");
  const canvas = page.locator(".plan-board-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox === null) return;

  const trayHeight = Number.parseFloat(
    await page
      .locator(".scene-frame")
      .evaluate((node) =>
        getComputedStyle(node).getPropertyValue("--wt-tray-height"),
      ),
  );
  expect(Number.isFinite(trayHeight)).toBe(true);
  const secondTreeY =
    canvasBox.y +
    canvasBox.height -
    trayHeight +
    TRAY_HANDLE_CONTENT_INSET +
    TRAY_NODE_HEIGHT +
    TRAY_COMPONENT_GAP +
    16;
  const startX = canvasBox.x + canvasBox.width * 0.7;
  await touchDrag({
    page,
    pointerId: 1,
    fromX: startX,
    fromY: secondTreeY,
    toX: startX - 120,
    toY: secondTreeY,
  });

  await expect.poll(async () => trayScrollFor(board, 1)).toBeGreaterThan(0);
  expect(await trayScrollFor(board, 0)).toBe(0);
});

async function expectFirstLoadFourTrackFrame(
  board: ReturnType<Page["locator"]>,
): Promise<void> {
  await expect(board).toHaveAttribute("data-mobile-layout", "true");
  await expect(board).toHaveAttribute("data-track-count", "4");
  await expect(board).toHaveAttribute("data-scale-focus", "1");
  await expect(board).toHaveAttribute("data-scale-label", "Monthly");
  await expect(board).toHaveAttribute("data-left-peek", "Quarterly");
  await expect(board).toHaveAttribute("data-right-peek", "Weekly");
  await expect(board).toHaveAttribute("data-pager-dots", "4");

  const boardBox = await board.boundingBox();
  expect(boardBox).not.toBeNull();
  if (boardBox === null) return;
  expect(boardBox.width).toBe(390);

  const focusedX = Number(await board.getAttribute("data-focused-track-x"));
  const focusedRight = Number(
    await board.getAttribute("data-focused-track-right"),
  );
  const focusedWidth = Number(
    await board.getAttribute("data-focused-track-width"),
  );
  expect(focusedX).toBeGreaterThan(0);
  expect(focusedRight).toBeLessThan(390);
  expect(focusedWidth).toBeGreaterThanOrEqual(220);
  expect(focusedRight - focusedX).toBe(focusedWidth);
  const focusedMid = (focusedX + focusedRight) / 2;
  expect(Math.abs(focusedMid - (68 + (390 - 68 - 12) / 2))).toBeLessThan(2);

  const rawDots = await board.getAttribute("data-pager-dot-xs");
  expect(rawDots).not.toBeNull();
  if (rawDots === null) return;
  const dots = rawDots.split(",").map((value) => Number(value));
  expect(dots).toHaveLength(4);
  for (const x of dots) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + 6).toBeLessThanOrEqual(390);
  }
}

async function addFourScaleTracks(page: Page): Promise<void> {
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await page.locator(".bar-overflow-trigger").click();
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(3);
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(4);
  await setTrackInterval(panel, 0, "2026-12-19T00:00", "2026-12-20T00:00");
  await setTrackInterval(panel, 1, "2026-10-01T00:00", "2027-01-01T00:00");
  await setTrackInterval(panel, 2, "2026-12-14T00:00", "2026-12-21T00:00");
  await setTrackInterval(panel, 3, "2026-12-01T00:00", "2027-01-01T00:00");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
}

function humanEndpoint(local: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (match === null) return local;
  const year = match[1];
  const month = match[2];
  const day = match[3];
  const hour = match[4];
  const minute = match[5];
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined
  ) {
    return local;
  }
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
  const monthName = months[Number(month) - 1];
  if (monthName === undefined) return local;
  return `${String(Number(day))} ${monthName} ${year} · ${hour}:${minute}`;
}

async function setTrackInterval(
  panel: ReturnType<Page["locator"]>,
  trackIndex: number,
  start: string,
  end: string,
): Promise<void> {
  const row = panel.locator(".tracks-row").nth(trackIndex);
  const cycle = row.locator(".cycle-row").first();
  await cycle.getByLabel(/Cycle start/).fill(humanEndpoint(start));
  await cycle.getByLabel(/Cycle end/).fill(humanEndpoint(end));
  await cycle.getByRole("button", { name: "Apply interval" }).click();
}

async function addThreeTracks(page: Page): Promise<void> {
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await page.locator(".bar-overflow-trigger").click();
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(3);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
}

async function setParent(
  page: Page,
  childTitle: string,
  parentTitle: string,
): Promise<void> {
  await openGoalEdit(page, childTitle);
  const card = page.locator("#goal-edit-modal");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Parent goal" }).click();
  await page
    .getByRole("listbox", { name: "Choose parent" })
    .getByRole("option", { name: parentTitle })
    .click();
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}

async function touchTap(input: {
  readonly page: Page;
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
}): Promise<void> {
  await dispatchTouch(
    input.page,
    "pointerdown",
    input.pointerId,
    input.x,
    input.y,
  );
  await dispatchTouch(
    input.page,
    "pointerup",
    input.pointerId,
    input.x,
    input.y,
  );
}

async function touchDrag(input: {
  readonly page: Page;
  readonly pointerId: number;
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}): Promise<void> {
  await dispatchTouch(
    input.page,
    "pointerdown",
    input.pointerId,
    input.fromX,
    input.fromY,
  );
  const steps = 8;
  for (let step = 1; step <= steps; step += 1) {
    const x = input.fromX + ((input.toX - input.fromX) * step) / steps;
    const y = input.fromY + ((input.toY - input.fromY) * step) / steps;
    await dispatchTouch(input.page, "pointermove", input.pointerId, x, y);
  }
  await dispatchTouch(
    input.page,
    "pointerup",
    input.pointerId,
    input.toX,
    input.toY,
  );
}

async function pinchOut(input: {
  readonly page: Page;
  readonly leftX: number;
  readonly rightX: number;
  readonly y: number;
}): Promise<void> {
  await dispatchTouch(input.page, "pointerdown", 11, input.leftX, input.y);
  await dispatchTouch(input.page, "pointerdown", 12, input.rightX, input.y);
  const steps = 6;
  for (let step = 1; step <= steps; step += 1) {
    const spread = (36 * step) / steps;
    await dispatchTouch(
      input.page,
      "pointermove",
      11,
      input.leftX - spread,
      input.y,
    );
    await dispatchTouch(
      input.page,
      "pointermove",
      12,
      input.rightX + spread,
      input.y,
    );
  }
  await dispatchTouch(input.page, "pointerup", 11, input.leftX - 36, input.y);
  await dispatchTouch(input.page, "pointerup", 12, input.rightX + 36, input.y);
}

async function dispatchTouch(
  page: Page,
  type: "pointerdown" | "pointermove" | "pointerup",
  pointerId: number,
  clientX: number,
  clientY: number,
): Promise<void> {
  await page.evaluate(
    (sample) => {
      const canvas = document.querySelector(".plan-board-canvas");
      if (!(canvas instanceof HTMLElement)) {
        throw new Error("missing plan canvas");
      }
      const target = sample.type === "pointerdown" ? canvas : window;
      target.dispatchEvent(
        new PointerEvent(sample.type, {
          bubbles: true,
          cancelable: true,
          pointerId: sample.pointerId,
          pointerType: "touch",
          isPrimary: sample.pointerId === 1 || sample.pointerId === 11,
          clientX: sample.clientX,
          clientY: sample.clientY,
          buttons: sample.type === "pointerup" ? 0 : 1,
        }),
      );
    },
    { type, pointerId, clientX, clientY },
  );
}

async function trayScrollFor(
  board: ReturnType<Page["locator"]>,
  componentIndex: number,
): Promise<number> {
  const raw = await board.getAttribute("data-tray-component-scroll");
  if (raw === null || raw.length === 0) return 0;
  for (const part of raw.split(",")) {
    const split = part.split(":");
    const indexText = split[0];
    const valueText = split[1];
    if (indexText === undefined || valueText === undefined) continue;
    if (Number(indexText) === componentIndex) return Number(valueText);
  }
  return 0;
}
