import { expect, type Page, test } from "@playwright/test";

function cardLods(page: Page): Promise<(string | undefined)[]> {
  return page
    .locator("[data-cycle-card]")
    .evaluateAll((cards) =>
      cards.map((card) =>
        card instanceof HTMLElement ? card.dataset.lod : undefined,
      ),
    );
}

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

test("clock ticks and hud toggles keep each card's level of detail", async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  await expect(page.locator("[data-cycle-card]").first()).toBeVisible();
  const box = await page.locator(".wt-calendar").boundingBox();
  if (box === null) {
    throw new Error("calendar host has no box");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 1200);
  await page.keyboard.up("Control");
  await expect.poll(() => cardLods(page)).toContain("title");
  const zoomedOut = await cardLods(page);

  await page.clock.runFor(31_000);
  expect(await cardLods(page)).toEqual(zoomedOut);

  await page.mouse.wheel(0, 24000);
  await expect(page.locator(".wt-now-hud")).toBeVisible();
  expect(await cardLods(page)).toEqual(zoomedOut);
});

test("the first view fits three cycles to the styled calendar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  const card = page.locator('[data-cycle-card="cycle-this-week"]');
  await expect(card).toHaveAttribute("data-lod", "full");
  const host = await page.locator(".wt-calendar").boundingBox();
  const box = await card.boundingBox();
  if (host === null || box === null) {
    throw new Error("calendar has no box");
  }
  expect(box.height).toBeCloseTo((host.height - 48) / 3, 0);
});

test("the now line paints above cards and below headers", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  await expect(page.locator(".wt-now-line")).toHaveAttribute("points", /\d/);
  const layers = await page.evaluate(() =>
    [".wt-cycle-overlay", ".wt-now-overlay", ".wt-track-headers"].map(
      (selector) => {
        const node = document.querySelector(selector);
        return node === null ? "" : getComputedStyle(node).zIndex;
      },
    ),
  );
  expect(layers).toEqual(["3", "4", "5"]);
  await expect(page.locator(".wt-now-overlay")).toHaveCSS(
    "pointer-events",
    "none",
  );
});

test("dragging from a card pans the calendar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
  const card = page.locator('[data-cycle-card="cycle-this-week"]');
  const before = await card.boundingBox();
  if (before === null) {
    throw new Error("card has no box");
  }
  const x = before.x + before.width / 2;
  const y = before.y + 60;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y + 50, { steps: 8 });
  await page.mouse.up();
  const after = await card.boundingBox();
  if (after === null) {
    throw new Error("card has no box after the drag");
  }
  expect(after.x - before.x).toBeCloseTo(70, 0);
  expect(after.y - before.y).toBeCloseTo(50, 0);
  expect(after.height).toBeCloseTo(before.height, 1);
});
