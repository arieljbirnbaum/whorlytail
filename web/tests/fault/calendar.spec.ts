import { expect, test } from "@playwright/test";

test("calendar paints now, tracks, and cycle cards without console errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  await expect(page.getByText("Whorlytail")).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await expect(page.locator("[data-cycle-card]").first()).toBeVisible();
  await expect(page.locator(".wt-now-hud")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("panning away from now reveals the now hud", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  const host = page.locator(".wt-calendar");
  const box = await host.boundingBox();
  if (box === null) {
    throw new Error("calendar host has no box");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 24000);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".wt-now-hud")).toBeVisible();
  await expect(page.locator(".wt-now-pill")).toContainText("Now ·");
  await expect(page.locator(".wt-now-arrow")).toBeVisible();
  await page.locator(".wt-now-hud").click();
  await expect(page.locator(".wt-now-hud")).toHaveCount(0);
});

test("mobile viewport keeps the calendar usable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/app/");
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(page.locator("[data-track-header]").first()).toBeVisible();
});
