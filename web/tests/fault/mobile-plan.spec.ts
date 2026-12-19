import { expect, type Page, test } from "@playwright/test";
import {
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openFocus,
  resetHarness,
  signUp,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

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
