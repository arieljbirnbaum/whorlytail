import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import { boxOf } from "./calendar-geometry.ts";

async function openPreview(
  page: Page,
  size: { width: number; height: number },
) {
  await page.setViewportSize(size);
  await page.goto(PREVIEW_PATH);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
}

async function openFocus(page: Page) {
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
    "data-surface",
    "focus",
  );
}

test("Calendar and Focus morph the live canvas and keep the top bar", async ({
  page,
}) => {
  await openPreview(page, { width: 1440, height: 900 });
  const canvas = page.locator(".wt-calendar-canvas");
  await expect(canvas).toBeVisible();
  const calendarWidth = (await boxOf(page.locator(".wt-calendar"))).width;
  await openFocus(page);
  await expect(canvas).toBeVisible();
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  const focusWidth = (await boxOf(page.locator(".wt-calendar"))).width;
  expect(focusWidth).toBeLessThan(calendarWidth);
  await expect(page.locator("[data-lane]").first()).toBeVisible();
});

test("Focus lanes stay vertical and open goal and cycle editors", async ({
  page,
}) => {
  await openPreview(page, { width: 1440, height: 900 });
  await openFocus(page);
  const lanes = await page
    .locator("[data-lane]")
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        node instanceof HTMLElement ? node.dataset.lane : undefined,
      ),
    );
  expect(lanes).toEqual(
    expect.arrayContaining(["finished", "unfinished", "now", "next", "later"]),
  );
  await expect(page.locator('[data-lane="unfinished"]').first()).toBeVisible();
  await page
    .locator(".wt-focus-goal")
    .filter({ hasText: "Survey the northern route" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".wt-focus-cycle").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("Chronograph peek opens from the handle and Escape snaps it shut", async ({
  page,
}) => {
  await openPreview(page, { width: 1440, height: 900 });
  await openFocus(page);
  await page.getByRole("button", { name: "Open Chronograph" }).click();
  await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
    "data-peek",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
    "data-peek",
    "false",
  );
});

test("Cycle Log captures and deletes a note with Undo", async ({ page }) => {
  await openPreview(page, { width: 1440, height: 900 });
  await openFocus(page);
  await expect(page.getByRole("heading", { name: "Cycle Log" })).toBeVisible();
  await page.getByRole("textbox", { name: "Cycle note" }).fill("Focus note");
  await page.getByRole("button", { name: "Log note" }).click();
  await expect(page.getByText("Focus note")).toBeVisible();
  await page.getByRole("button", { name: "Delete note" }).last().click();
  await expect(page.getByText("Focus note")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Focus note")).toBeVisible();
});

test("Empty Focus shows the quiet card and Calendar beacon", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${PREVIEW_PATH}?debug=sync`);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await page.getByRole("button", { name: "Empty backlog" }).click();
  await openFocus(page);
  await expect(page.getByText("Nothing scheduled right now")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Calendar", exact: true }),
  ).toHaveClass(/wt-beacon/);
  await expect(page.locator(".wt-calendar-canvas")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cycle Log" })).toBeVisible();
});

test("mobile Focus keeps a horizontal Chronograph sliver and Cycle Log drawer", async ({
  page,
}) => {
  await openPreview(page, { width: 375, height: 812 });
  await openFocus(page);
  const calendar = await boxOf(page.locator(".wt-calendar"));
  expect(calendar.width).toBeLessThan(120);
  expect(calendar.height).toBeGreaterThan(calendar.width);
  await expect(
    page.getByRole("button", { name: "Open Chronograph" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Quick log" })).toBeVisible();
  await page.getByRole("button", { name: "Quick log" }).click();
  await expect(page.locator(".wt-cycle-log-drawer")).toHaveAttribute(
    "data-open",
    "true",
  );
  await expect(page.getByRole("textbox", { name: "Cycle note" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".wt-cycle-log-drawer")).toHaveAttribute(
    "data-open",
    "false",
  );
  await page.getByRole("button", { name: "Open Chronograph" }).click();
  await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
    "data-peek",
    "true",
  );
  const headers = page.locator("[data-track-header]");
  const first = await boxOf(headers.nth(0));
  const last = await boxOf(headers.nth(4));
  expect(Math.abs(first.y - last.y)).toBeLessThan(4);
  expect(SEED.cycles.today.length).toBeGreaterThan(0);
});
