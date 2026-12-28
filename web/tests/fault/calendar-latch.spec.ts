import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import {
  boxOf,
  DESKTOP_CALENDAR_WIDTH,
  referenceY,
} from "./calendar-geometry.ts";

const nowButton = (page: Page) => page.getByRole("button", { name: /^Now · / });
const caliper = (page: Page) => page.locator(".wt-caliper");
const viewedPill = (page: Page) => page.locator(".wt-viewed-pill");

const MORNING = new Date("2026-12-27T10:00:00");

async function openCalendar(page: Page): Promise<void> {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(caliper(page)).toHaveAttribute("data-latch", "open");
  await expect(nowButton(page)).toBeVisible();
}

async function latch(page: Page): Promise<void> {
  await nowButton(page).click();
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
}

/** Pixels between each jaw and the flank of `Now`, left then right. */
async function jawGaps(page: Page): Promise<number[]> {
  const pill = await boxOf(page.locator(".wt-now-pill"));
  const left = await boxOf(page.locator('.wt-caliper-jaw[data-side="left"]'));
  const right = await boxOf(page.locator('.wt-caliper-jaw[data-side="right"]'));
  return [pill.x - left.right, right.x - pill.right].map(
    (gap) => Math.round(gap * 10) / 10 + 0,
  );
}

async function expectNowOnReference(page: Page): Promise<void> {
  const pill = await boxOf(page.locator(".wt-now-pill"));
  expect(pill.centerY).toBeCloseTo(await referenceY(page), 0);
}

test("tapping now closes the jaws onto it", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await expect(page.locator(".wt-caliper-jaw").first()).toHaveCSS(
    "color",
    "rgb(106, 122, 128)",
  );
  await expect.poll(() => jawGaps(page)).toEqual([6, 6]);
  await expect(page.getByRole("status")).toHaveText("Not following live time");

  await latch(page);
  await expect.poll(() => jawGaps(page)).toEqual([0, 0]);
  await expect(page.locator(".wt-caliper-jaw").first()).toHaveCSS(
    "color",
    "rgb(106, 122, 128)",
  );
  await expect(viewedPill(page)).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Following live time");
  await expect(nowButton(page)).toHaveAccessibleDescription(
    "Following live time",
  );
  await expectNowOnReference(page);
});

test("a vertical drag opens the latch at once", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await latch(page);
  await page.mouse.move(1_250, 600);
  await page.mouse.down();
  await page.mouse.move(1_250, 608);
  await expect(caliper(page)).toHaveAttribute("data-latch", "open");
  await page.mouse.move(1_250, 672, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => jawGaps(page)).toEqual([6, 6]);
  const pill = await boxOf(page.locator(".wt-now-pill"));
  expect(pill.centerY - (await referenceY(page))).toBeCloseTo(72, 0);
  await expect(viewedPill(page)).toBeVisible();
});

test("a vertical wheel opens the latch at once", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await latch(page);
  await page.mouse.move(1_100, 600);
  await page.mouse.wheel(0, 40);
  await expect(caliper(page)).toHaveAttribute("data-latch", "open");
});

test("horizontal pan and zoom keep the latch", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await latch(page);
  const header = page.locator(`[data-track-header="${SEED.tracks.studioDay}"]`);
  const card = page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
  const before = await boxOf(header);

  await page.mouse.move(1_100, 600);
  await page.mouse.down();
  await page.mouse.move(900, 650, { steps: 40 });
  await page.mouse.up();
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
  expect((await boxOf(header)).x - before.x).toBeCloseTo(-200, 0);
  await expectNowOnReference(page);

  await page.mouse.wheel(-120, 30);
  await expect
    .poll(async () => (await boxOf(header)).x - before.x)
    .toBeCloseTo(-80, 0);
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");

  const cardBefore = await boxOf(card);
  await page.mouse.move(700, 250);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await boxOf(card)).height)
    .toBeLessThan(cardBefore.height - 40);
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
  await expectNowOnReference(page);
});

test("now stays tappable over the viewed time", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await page.mouse.move(1_250, 600);
  await page.mouse.wheel(0, 10);
  const pill = page.locator(".wt-now-pill");
  await expect
    .poll(async () => (await boxOf(pill)).centerY - (await referenceY(page)))
    .toBeCloseTo(-10, 0);
  const now = await boxOf(pill);
  const viewed = await boxOf(viewedPill(page));
  expect(viewed.y).toBeLessThan(now.bottom);
  await expect.poll(() => jawGaps(page)).toEqual([6, 6]);
  const topmost = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.className,
    { x: viewed.x + viewed.width / 2, y: now.bottom - 4 },
  );
  expect(topmost).toBe("wt-now-hud");
  await latch(page);
  await expectNowOnReference(page);
});

test("the clamped now pill springs back and latches", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await page.mouse.move(1_100, 600);
  for (const { wheel, direction } of [
    { wheel: 9_000, direction: "up" },
    { wheel: -9_000, direction: "down" },
  ]) {
    await page.mouse.wheel(0, wheel);
    await expect(nowButton(page)).toHaveAttribute("data-dir", direction);
    await expect(page.locator(".wt-now-arrow")).toBeVisible();
    await expect(viewedPill(page)).toHaveText(
      /^Viewed time \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/,
    );
    await latch(page);
    await expect(nowButton(page)).toHaveAttribute("data-dir", "attached");
    await expect(page.locator(".wt-now-arrow")).toBeHidden();
    await expectNowOnReference(page);
  }
});

test("the latched view follows live time", async ({ page }) => {
  await page.clock.install({ time: MORNING });
  await openCalendar(page);
  await nowButton(page).click();
  await page.clock.runFor(1_000);
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
  const card = page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
  const before = await boxOf(card);
  await page.clock.runFor(4 * 3_600_000);
  await expect(nowButton(page)).toHaveText(/^Now · 14:0\d$/);
  await expectNowOnReference(page);
  expect((await boxOf(card)).y).toBeLessThan(before.y - 4);
});

test("the keyboard latches and releases now", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await nowButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
  await page.keyboard.press("Escape");
  await expect(caliper(page)).toHaveAttribute("data-latch", "open");
  await expect(page.getByRole("status")).toHaveText("Not following live time");
  await page.keyboard.press("Space");
  await expect(caliper(page)).toHaveAttribute("data-latch", "latched");
});

test("reduced motion latches without a spring", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(MORNING);
  await openCalendar(page);
  await page.mouse.move(1_100, 600);
  await page.mouse.wheel(0, 9_000);
  await expect(nowButton(page)).toHaveAttribute("data-dir", "up");
  const states = await page.evaluate(async () => {
    document.querySelector<HTMLElement>(".wt-now-hud")?.click();
    await Promise.resolve();
    const jaw = document.querySelector(".wt-caliper-jaw");
    return [
      document.querySelector<HTMLElement>(".wt-caliper")?.dataset.latch,
      jaw === null ? "" : getComputedStyle(jaw).transitionDuration,
    ];
  });
  expect(states).toEqual(["latched", "0s"]);
});
