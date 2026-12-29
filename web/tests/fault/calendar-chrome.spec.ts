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

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
]) {
  test(`the mark medallion overhangs the top bar at ${String(viewport.width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(PREVIEW_PATH);
    const medallion = page.getByRole("button", {
      name: "Whorlytail",
      exact: true,
    });
    const pip = medallion.locator(".wt-account-pip");
    const chevron = pip.locator(".wt-chevron");
    const menu = page.locator(".wt-account-menu");
    await expect(page.locator("[data-track-header]").first()).toBeVisible();

    const bar = await boxOf(page.locator(".wt-topbar"));
    const headers = await boxOf(page.locator(".wt-track-headers"));
    const disc = await boxOf(medallion);
    const mark = await boxOf(medallion.locator("> svg"));
    const badge = await boxOf(pip);
    const plans = await boxOf(page.locator(".wt-plans-trigger"));
    expect(bar.height).toBe(48);
    expect(headers.y).toBe(bar.bottom);
    expect(headers.x).toBe(0);
    expect([disc.width, disc.height]).toEqual([52, 52]);
    expect(disc.bottom - bar.bottom).toBe(8);
    expect([mark.width, mark.height]).toEqual([46, 46]);
    expect([badge.width, badge.height]).toEqual([18, 18]);
    expect(badge.right - disc.right).toBe(3);
    expect(badge.bottom - disc.bottom).toBe(1);
    expect(plans.x).toBeGreaterThan(badge.right);
    expect(plans.right).toBeLessThanOrEqual(viewport.width);
    await expect(medallion).toHaveCSS("background-color", "rgb(255, 253, 248)");
    await expect(pip).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(chevron).toHaveCSS("transform", "none");

    const overhangIsClickable = await medallion.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        box.bottom - 3,
      );
      return hit !== null && node.contains(hit);
    });
    expect(overhangIsClickable).toBe(true);

    await medallion.click();
    await expect(menu).toBeVisible();
    const panel = await boxOf(menu);
    expect(panel.y - disc.bottom).toBe(8);
    expect(panel.x).toBe(disc.x);
    expect(panel.right).toBeLessThanOrEqual(viewport.width);
    await expect(chevron).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");
    await expect(pip).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(pip).toHaveCSS(
      "box-shadow",
      "rgb(255, 255, 255) 0px 0px 0px 1.5px",
    );

    const fills = new Set<string>();
    for (const theme of ["Bamboo", "Cobalt", "Peacock"]) {
      await menu.getByRole("button", { name: theme, exact: true }).click();
      const fill = await pip.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      fills.add(fill);
      expect(
        await medallion.evaluate(
          (node) => getComputedStyle(node, "::before").boxShadow,
        ),
      ).toBe(`${fill} 0px 0px 0px 2px inset`);
    }
    expect(fills.size).toBe(3);

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(chevron).toHaveCSS("transform", "none");

    await page.locator(".wt-plans-trigger").click();
    const plansMenu = page.locator(".wt-plans-menu");
    await expect(plansMenu).toBeVisible();
    const plansPanel = await boxOf(plansMenu);
    expect(plansPanel.x > badge.right || plansPanel.y > badge.bottom).toBe(
      true,
    );
  });
}
