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
  await page.waitForTimeout(320);
}

async function chronographFill(page: Page): Promise<readonly number[]> {
  return page.locator(".wt-calendar-canvas").evaluate((node) => {
    if (!(node instanceof HTMLCanvasElement)) {
      return [];
    }
    const context = node.getContext("2d");
    if (context === null || node.clientWidth === 0) {
      return [];
    }
    const ratio = node.width / node.clientWidth;
    const data = context.getImageData(
      Math.round(2 * ratio),
      Math.round((node.clientHeight - 4) * ratio),
      1,
      1,
    ).data;
    return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0];
  });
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
  await expect
    .poll(async () => (await boxOf(page.locator(".wt-calendar"))).width)
    .toBeLessThan(calendarWidth);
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
  expect(lanes).toEqual(["finished", "unfinished", "now", "next", "later"]);
  await expect(page.locator(".wt-focus-lane-title")).toHaveText([
    "Finished",
    "Unfinished",
    "Now",
    "Next",
    "Later",
  ]);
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
  await expect(page.locator(".wt-new-cycle")).toHaveCount(0);
  await expect(page.locator(".wt-chronograph-spill")).toHaveCount(0);
  await expect(page.locator(".wt-chronograph-handle")).toHaveCount(0);
  const visibleScales = await page
    .locator(".wt-track-header")
    .evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const rect = node.getBoundingClientRect();
        const scale = node.querySelector(".wt-track-scale");
        if (
          rect.right <= 0 ||
          rect.left >= window.innerWidth ||
          !(scale instanceof HTMLElement) ||
          getComputedStyle(scale).display === "none"
        ) {
          return [];
        }
        return [scale.textContent];
      }),
    );
  expect(visibleScales).toEqual(expect.arrayContaining(["Q", "M", "W", "· D"]));
  await expect(
    page.locator('.wt-cycle-card[data-legible="true"] .wt-cycle-goal').first(),
  ).toBeVisible();
  const clippedLabels = await page
    .locator(".wt-cycle-card")
    .evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        if (!(node instanceof HTMLElement) || node.dataset.legible !== "true") {
          return [];
        }
        const labels = [
          ...node.querySelectorAll(
            ".wt-cycle-title, .wt-cycle-when, .wt-cycle-items",
          ),
        ];
        return labels.flatMap((label) => {
          if (
            !(label instanceof HTMLElement) ||
            getComputedStyle(label).display === "none"
          ) {
            return [];
          }
          return label.scrollWidth > label.clientWidth + 1
            ? [label.textContent]
            : [];
        });
      }),
    );
  expect(clippedLabels).toEqual([]);
  await expect(page.locator(".wt-now-pill")).toBeVisible();
  await expect(page.locator(".wt-now-pill")).toContainText("Now ·");
  expect(await chronographFill(page)).toEqual([242, 238, 229]);
  await expect(page.locator(".wt-now-line")).toHaveAttribute("points", /\d/);
  const dayCards = page.locator('.wt-cycle-card[data-legible="true"]');
  expect(await dayCards.count()).toBeGreaterThan(0);
  await expect(
    page.getByRole("button", { name: "Collapse Cycle Log" }),
  ).toHaveCount(1);
  await expect(page.locator(".wt-cycle-log-rail-toggle")).toHaveCount(0);
  const openChronograph = page.getByRole("button", {
    name: "Open Chronograph",
  });
  await openChronograph.focus();
  await page.keyboard.press("Enter");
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

test.describe("mobile touch", () => {
  test.use({ hasTouch: true });

  test("mobile Focus keeps a horizontal Chronograph sliver and Cycle Log drawer", async ({
    page,
  }) => {
    await openPreview(page, { width: 375, height: 812 });
    await openFocus(page);
    await expect
      .poll(async () => (await boxOf(page.locator(".wt-calendar"))).width)
      .toBeLessThan(48);
    const calendar = await boxOf(page.locator(".wt-calendar"));
    expect(calendar.width).toBeLessThan(48);
    expect(calendar.height).toBeGreaterThan(calendar.width);
    expect(await chronographFill(page)).toEqual([240, 236, 227]);
    await expect(page.locator(".wt-new-cycle")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Quick log" })).toHaveCount(
      0,
    );
    const logTab = await boxOf(
      page.getByRole("button", { name: "Open Cycle Log" }),
    );
    expect(logTab.x).toBeGreaterThanOrEqual(0);
    expect(logTab.x + logTab.width).toBeLessThanOrEqual(375);
    expect(logTab.width).toBeGreaterThanOrEqual(28);
    expect(logTab.height).toBeGreaterThanOrEqual(54);
    await expect(
      page.getByRole("button", { name: "Open Cycle Log" }).locator("svg"),
    ).toHaveCount(2);
    await expect
      .poll(async () =>
        page.locator("[data-track-header]").evaluateAll((nodes) =>
          nodes
            .flatMap((node) => {
              if (!(node instanceof HTMLElement)) {
                return [];
              }
              const width = Number.parseFloat(node.style.width);
              return width > 0 ? [width] : [];
            })
            .sort((left, right) => left - right),
        ),
      )
      .toEqual([4, 5, 6, 8]);
    const handle = await boxOf(
      page.getByRole("button", { name: "Open Chronograph" }),
    );
    expect(handle.width).toBe(24);
    expect(handle.height).toBe(24);
    expect(handle.x).toBeGreaterThanOrEqual(4);
    expect(handle.y + handle.height).toBeLessThanOrEqual(812);
    await expect(
      page.getByRole("button", { name: "Open Chronograph" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Open Cycle Log" }).click();
    await expect(page.locator(".wt-cycle-log-drawer")).toHaveAttribute(
      "data-open",
      "true",
    );
    await expect(
      page.getByRole("textbox", { name: "Cycle note" }),
    ).toBeFocused();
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
    await expect(page.locator(".wt-focus-lane-title").first()).toBeHidden();
    await expect(page.getByText("Unfinished", { exact: true })).toBeHidden();
    await page
      .getByRole("button", { name: "Close Chronograph" })
      .first()
      .click();
    await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
      "data-peek",
      "false",
    );
    await page.getByRole("button", { name: "Open Chronograph" }).tap();
    await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
      "data-peek",
      "true",
    );
    await page.locator(".wt-chronograph-scrim").click({
      position: { x: 350, y: 400 },
    });
    await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
      "data-peek",
      "false",
    );
    await page.getByRole("button", { name: "Open Chronograph" }).tap();
    await expect(page.locator("[data-track-header]")).toHaveCount(5);
    await expect
      .poll(async () => {
        const headers = page.locator("[data-track-header]");
        const first = await boxOf(headers.nth(0));
        const last = await boxOf(headers.nth(4));
        return Math.abs(first.y - last.y);
      })
      .toBeLessThan(4);
    const headers = page.locator("[data-track-header]");
    const first = await boxOf(headers.nth(0));
    const last = await boxOf(headers.nth(4));
    expect(Math.abs(first.y - last.y)).toBeLessThan(4);
    expect(SEED.cycles.today.length).toBeGreaterThan(0);
  });
});

async function viewedLabel(page: Page): Promise<string> {
  return page
    .locator(".wt-viewed-pill")
    .evaluate((node) => node.textContent ?? "");
}

test("Chronograph peek pans vertically on desktop and stays put", async ({
  page,
}) => {
  await openPreview(page, { width: 1440, height: 900 });
  await openFocus(page);
  const openChronograph = page.getByRole("button", {
    name: "Open Chronograph",
  });
  await openChronograph.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
    "data-peek",
    "true",
  );
  await expect
    .poll(async () => (await boxOf(page.locator(".wt-calendar"))).width)
    .toBeGreaterThan(248);
  await page.waitForTimeout(320);
  const calendar = page.locator(".wt-calendar");
  const box = await boxOf(calendar);
  const before = await viewedLabel(page);
  const headerBefore = await boxOf(page.locator("[data-track-header]").last());
  await calendar.hover({
    position: { x: Math.round(box.width * 0.7), y: Math.round(box.height / 2) },
  });
  await page.mouse.wheel(0, 240);
  await expect.poll(async () => viewedLabel(page)).not.toBe(before);
  const wheeled = await viewedLabel(page);
  await page.waitForTimeout(400);
  expect(await viewedLabel(page)).toBe(wheeled);
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width * 0.7 + 36,
    box.y + box.height / 2 + 160,
  );
  await page.mouse.up();
  await expect.poll(async () => viewedLabel(page)).not.toBe(wheeled);
  const dragged = await viewedLabel(page);
  const headerAfter = await boxOf(page.locator("[data-track-header]").last());
  expect(Math.abs(headerAfter.x - headerBefore.x)).toBeLessThan(2);
  await page.waitForTimeout(400);
  expect(await viewedLabel(page)).toBe(dragged);
});

test.describe("mobile peek pan", () => {
  test.use({ hasTouch: true });

  test("Chronograph peek pans vertically on mobile and stays put", async ({
    page,
  }) => {
    await openPreview(page, { width: 360, height: 800 });
    await openFocus(page);
    await page.getByRole("button", { name: "Open Chronograph" }).tap();
    await expect(page.locator(".wt-focus-workspace")).toHaveAttribute(
      "data-peek",
      "true",
    );
    await expect
      .poll(async () => (await boxOf(page.locator(".wt-calendar"))).width)
      .toBeGreaterThan(100);
    await page.waitForTimeout(320);
    const calendar = page.locator(".wt-calendar");
    const box = await boxOf(calendar);
    const before = await viewedLabel(page);
    const headerBefore = await boxOf(
      page.locator("[data-track-header]").last(),
    );
    const startX = box.x + box.width * 0.55;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 28, startY + 150);
    await page.mouse.up();
    await expect.poll(async () => viewedLabel(page)).not.toBe(before);
    const panned = await viewedLabel(page);
    const headerAfter = await boxOf(page.locator("[data-track-header]").last());
    expect(Math.abs(headerAfter.x - headerBefore.x)).toBeLessThan(2);
    await page.waitForTimeout(400);
    expect(await viewedLabel(page)).toBe(panned);
  });
});

test("narrow toolbar keeps Calendar and Focus without horizontal overflow", async ({
  page,
}) => {
  for (const width of [360, 375]) {
    await openPreview(page, { width, height: 812 });
    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
    const calendar = page.getByRole("button", {
      name: "Calendar",
      exact: true,
    });
    const focus = page.getByRole("button", { name: "Focus", exact: true });
    await expect(calendar).toBeVisible();
    await expect(focus).toBeVisible();
    await expect(calendar.locator(".wt-surface-switch-label")).toBeVisible();
    await expect(focus.locator(".wt-surface-switch-label")).toBeHidden();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Redo" })).toBeVisible();
    await focus.click();
    await expect(calendar.locator(".wt-surface-switch-label")).toBeHidden();
    await expect(focus.locator(".wt-surface-switch-label")).toBeVisible();
    const logTab = await boxOf(
      page.getByRole("button", { name: "Open Cycle Log" }),
    );
    expect(logTab.x + logTab.width).toBeLessThanOrEqual(width);
    expect(logTab.x).toBeGreaterThanOrEqual(0);
  }
});
