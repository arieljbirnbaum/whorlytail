import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import {
  boxOf,
  DESKTOP_CALENDAR_WIDTH,
  referenceY,
} from "./calendar-geometry.ts";

const LANDSCAPE = { width: 812, height: 375 };

const chromeToggle = (page: Page) =>
  page.getByRole("button", { name: "Top bar" });

async function expectNowLimits(page: Page): Promise<void> {
  const host = await boxOf(page.locator(".wt-calendar"));
  const headers = await boxOf(page.locator(".wt-track-headers"));
  const hud = page.locator(".wt-now-hud");
  const pill = page.locator(".wt-now-pill");
  await page.mouse.move(500, 250);
  await page.mouse.wheel(0, 9_000);
  await expect(hud).toHaveAttribute("data-dir", "up");
  expect((await boxOf(pill)).y).toBeCloseTo(headers.bottom + 8, 0);
  await page.mouse.wheel(0, -18_000);
  await expect(hud).toHaveAttribute("data-dir", "down");
  expect((await boxOf(pill)).bottom).toBeCloseTo(host.bottom - 8, 0);

  await hud.click();
  await expect(page.locator(".wt-caliper")).toHaveAttribute(
    "data-latch",
    "latched",
  );
  expect((await boxOf(pill)).centerY).toBeCloseTo(await referenceY(page), 0);
}

test("a short viewport gives the calendar the top bar's height", async ({
  page,
}) => {
  await page.setViewportSize(LANDSCAPE);
  await page.goto(PREVIEW_PATH);
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("Whorlytail")).toBeHidden();
  const host = await boxOf(page.locator(".wt-calendar"));
  expect(host.y).toBe(0);
  expect(host.height).toBe(375);
  const headers = await boxOf(page.locator(".wt-track-headers"));
  expect(headers.height).toBe(26);
  expect(await referenceY(page)).toBe(200.5);
  const mark = await boxOf(chromeToggle(page));
  expect(mark.height).toBe(26);
  expect(headers.x).toBeCloseTo(mark.right, 0);
  await expectNowLimits(page);
});

test("the corner mark toggles the full chrome", async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  await page.goto(PREVIEW_PATH);
  await page.locator(".wt-now-hud").click();
  await chromeToggle(page).click();
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(chromeToggle(page)).toBeFocused();
  await expect(page.getByText("Whorlytail")).toBeVisible();
  const host = await boxOf(page.locator(".wt-calendar"));
  expect(host.y).toBe(48);
  expect(host.height).toBe(375 - 48);
  expect((await boxOf(page.locator(".wt-track-headers"))).height).toBe(36);
  await expect(page.locator(".wt-caliper")).toHaveAttribute(
    "data-latch",
    "latched",
  );
  await expect
    .poll(async () => (await boxOf(page.locator(".wt-now-pill"))).centerY)
    .toBeCloseTo((48 + 36 + 375) / 2, 0);
  await expectNowLimits(page);

  await page.keyboard.press("Tab");
  await chromeToggle(page).focus();
  await page.keyboard.press("Enter");
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(async () => (await boxOf(page.locator(".wt-now-pill"))).centerY)
    .toBeCloseTo(200.5, 0);
});

test("the mark's touch target reaches below the slim headers", async ({
  page,
}) => {
  await page.setViewportSize(LANDSCAPE);
  await page.goto(PREVIEW_PATH);
  await expect(chromeToggle(page)).toBeVisible();
  await page.mouse.click(22, 40);
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "true");
});

test("taller viewports keep the full chrome without a toggle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 812, height: 500 });
  await page.goto(PREVIEW_PATH);
  await expect(chromeToggle(page)).toBeVisible();
  await page.setViewportSize({ width: 812, height: 501 });
  await expect(chromeToggle(page)).toHaveCount(0);
  await expect(page.getByText("Whorlytail")).toBeVisible();
  expect((await boxOf(page.locator(".wt-calendar"))).y).toBe(48);
});

test("the bar is collapsed again after a turn to portrait and back", async ({
  page,
}) => {
  await page.setViewportSize(LANDSCAPE);
  await page.goto(PREVIEW_PATH);
  await chromeToggle(page).click();
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "true");
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(chromeToggle(page)).toHaveCount(0);
  await page.setViewportSize(LANDSCAPE);
  await expect(chromeToggle(page)).toHaveAttribute("aria-expanded", "false");
});

test("a header stays at the left edge until its track has left", async ({
  page,
}) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  const first = page.locator(
    `[data-track-header="${SEED.tracks.atlasQuarter}"]`,
  );
  await expect(first).toBeVisible();
  const card = page.locator("[data-cycle-card]").first();
  await expect(card).toBeVisible();
  const start = await boxOf(first);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(start.x + 100, 0);
  await expect.poll(async () => (await boxOf(first)).x).toBeCloseTo(0, 0);
  expect((await boxOf(first)).right).toBeCloseTo(
    start.right - start.x - 100,
    0,
  );
  await page.mouse.wheel(start.width - 100, 0);
  await expect
    .poll(async () => (await boxOf(first)).right)
    .toBeLessThanOrEqual(0.5);
});
