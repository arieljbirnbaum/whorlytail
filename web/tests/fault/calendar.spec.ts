import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import {
  boxOf,
  DESKTOP_CALENDAR_WIDTH,
  referenceY,
} from "./calendar-geometry.ts";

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
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(
    page.getByRole("button", { name: "Whorlytail", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await expect(page.locator("[data-cycle-card]").first()).toBeVisible();
  await expect(page.locator(".wt-now-hud")).toHaveAttribute(
    "data-dir",
    "attached",
  );
  expect(errors).toEqual([]);
});

test("the now pill rides the line, clamps to an edge, and jumps back", async ({
  page,
}) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  const hud = page.locator(".wt-now-hud");
  const pill = page.locator(".wt-now-pill");
  const arrow = page.locator(".wt-now-arrow");
  await expect(pill).toHaveText(/^Now · \d{2}:\d{2}$/);
  await expect(hud).toHaveAccessibleName(/^Now · \d{2}:\d{2}$/);
  await expect(hud).toHaveAttribute("data-dir", "attached");
  await expect(arrow).toBeHidden();

  const host = await page.locator(".wt-calendar").boundingBox();
  const line = await page.locator(".wt-now-line").boundingBox();
  const attached = await pill.boundingBox();
  if (host === null || line === null || attached === null) {
    throw new Error("calendar has no box");
  }
  expect(attached.y + attached.height / 2).toBeCloseTo(
    line.y + line.height / 2,
    0,
  );
  expect(attached.x + attached.width).toBeCloseTo(host.x + host.width - 12, 0);

  await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2);
  await page.mouse.wheel(0, 24000);
  await expect(hud).toHaveAttribute("data-dir", "up");
  await expect(arrow).toBeVisible();
  const up = await pill.boundingBox();
  await page.mouse.wheel(0, -48000);
  await expect(hud).toHaveAttribute("data-dir", "down");
  await expect(arrow).toBeVisible();
  const down = await pill.boundingBox();
  if (up === null || down === null) {
    throw new Error("clamped pill has no box");
  }
  expect(up.y).toBeCloseTo(host.y + 36 + 8, 0);
  expect(down.y + down.height).toBeCloseTo(host.y + host.height - 8, 0);
  expect(down.x).toBeCloseTo(attached.x, 0);

  await hud.click();
  await expect(hud).toHaveAttribute("data-dir", "attached");
  await expect(arrow).toBeHidden();
});

test("tracks run coarse to fine with equal cards and a mobile peek", async ({
  page,
}) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(page.locator(".wt-track-scale")).toHaveText([
    "Quarters",
    "Months",
    "Weeks",
    "Weeks",
    "Days",
  ]);
  const cards = page.locator("[data-cycle-card]");
  await expect(cards.first()).toBeAttached();
  const visibleCards = cards.filter({ visible: true });
  await expect(visibleCards.first()).toBeVisible();
  expect(await visibleCards.count()).toBeGreaterThan(0);
  expect(await cards.count()).toBeGreaterThan(await visibleCards.count());
  const widths = await visibleCards.evaluateAll((nodes) =>
    nodes.map((card) => Math.round(card.getBoundingClientRect().width)),
  );
  expect(new Set(widths)).toEqual(new Set([252 - 44 - 12]));

  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  const days = page.locator(`[data-track-header="${SEED.tracks.studioDay}"]`);
  await expect(days).toBeInViewport({ ratio: 1 });
  await expect(
    page.locator(`[data-track-header="${SEED.tracks.studioWeek}"]`),
  ).toBeInViewport();
});

test("mobile viewport keeps the calendar usable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(PREVIEW_PATH);
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(page.locator("[data-track-header]").first()).toBeVisible();
});

test("clock ticks and now pill changes keep each card's level of detail", async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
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
  await expect(page.locator(".wt-now-hud")).toHaveAttribute("data-dir", "up");
  expect(await cardLods(page)).toEqual(zoomedOut);
});

test("the first view fits three cycles to the styled calendar", async ({
  page,
}) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  const card = page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
  await expect(card).toHaveAttribute("data-lod", "full");
  const host = await page.locator(".wt-calendar").boundingBox();
  const box = await card.boundingBox();
  if (host === null || box === null) {
    throw new Error("calendar has no box");
  }
  expect(box.height).toBeCloseTo((host.height - 48) / 3 - 2, 0);
});

test("the now line paints above cards and below headers", async ({ page }) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await expect(page.locator(".wt-now-line")).toHaveAttribute("points", /\d/);
  const layers = await page.evaluate(() =>
    [
      ".wt-cycle-overlay",
      ".wt-crosshair",
      ".wt-now-overlay",
      ".wt-track-headers",
    ].map((selector) => {
      const node = document.querySelector(selector);
      return node === null ? "" : getComputedStyle(node).zIndex;
    }),
  );
  expect(layers).toEqual(["3", "4", "5", "6"]);
  await expect(page.locator(".wt-now-overlay")).toHaveCSS(
    "pointer-events",
    "none",
  );
  await expect(page.locator(".wt-now-overlay")).toHaveCSS("opacity", "1");
});

test("a translucent crosshair marks the viewed time over the cards", async ({
  page,
}) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  const crosshair = page.locator(".wt-crosshair");
  const line = page.locator(".wt-crosshair-line");
  await expect(line).toHaveAttribute("y1", /\d/);
  await expect(crosshair).toHaveCSS("opacity", "0.22");
  await expect(crosshair).toHaveCSS("pointer-events", "none");
  await page.mouse.move(1_000, 600);
  await page.mouse.wheel(0, 120);
  await expect(page.locator(".wt-viewed-pill")).toBeVisible();
  const host = await boxOf(page.locator(".wt-calendar"));
  const y = host.y + Number(await line.getAttribute("y1"));
  expect(y).toBeCloseTo(await referenceY(page), 0);
  const left = await boxOf(page.locator('.wt-crosshair-jaw[data-side="left"]'));
  const right = await boxOf(
    page.locator('.wt-crosshair-jaw[data-side="right"]'),
  );
  expect(left.centerY).toBeCloseTo(y, 0);
  expect(right.centerY).toBeCloseTo(y, 0);
  expect(right.x).toBeGreaterThan(left.right);
  await page.locator(".wt-now-hud").click();
  await expect(crosshair).toBeHidden();
});

test("dragging from a card pans the calendar", async ({ page }) => {
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  const card = page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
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

test("the now pill says less as the track under it gets coarser", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(PREVIEW_PATH);
  const hud = page.locator(".wt-now-hud");
  const pill = page.locator(".wt-now-pill");
  await expect(pill).toHaveText(/^Now · \d{2}:\d{2}$/);
  await page.mouse.move(180, 300);
  const steps = [
    { dx: -280, label: /^Now · \d{1,2} [A-Z][a-z]{2}$/ },
    { dx: -560, label: /^Now · [A-Z][a-z]{2} \d{4}$/ },
    { dx: -280, label: /^Now · Q[1-4] \d{4}$/ },
  ];
  for (const { dx, label } of steps) {
    await page.mouse.wheel(dx, 0);
    await expect(pill).toHaveText(label);
    await expect(hud).toHaveAttribute("data-dir", "attached");
    const box = await pill.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeCloseTo(375 - 12, 0);
  }
});

/** Lines of card text that a card or its own box cuts through. */
function slicedLines(page: Page): Promise<string[]> {
  return page.locator("[data-cycle-card]").evaluateAll((cards) => {
    // A line's box is a little taller than its letters.
    const slack = 2;
    const sliced: string[] = [];
    for (const card of cards) {
      const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(texts.currentNode);
        for (const line of range.getClientRects()) {
          const top = line.top + slack;
          const bottom = line.bottom - slack;
          const clips = [
            range.startContainer.parentElement?.parentElement,
            card,
          ]
            .concat(range.startContainer.parentElement)
            .flatMap((element) =>
              element instanceof Element
                ? [element.getBoundingClientRect()]
                : [],
            );
          const hidden = clips.some(
            (clip) =>
              bottom <= clip.top ||
              top >= clip.bottom ||
              line.left >= clip.right,
          );
          if (
            !hidden &&
            clips.some((clip) => top < clip.top || bottom > clip.bottom)
          ) {
            const height = card.getBoundingClientRect().height.toFixed(1);
            sliced.push(`${String(range)} in a ${height}px card`);
          }
        }
      }
    }
    return sliced;
  });
}

test("card text is never sliced at any zoom", async ({ page }) => {
  test.slow();
  for (const viewport of [
    { width: 375, height: 812 },
    { width: DESKTOP_CALENDAR_WIDTH, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(PREVIEW_PATH);
    const card = page.locator(`[data-cycle-card="${SEED.cycles.today}"]`);
    await expect(card).toHaveAttribute("data-lod", "full");
    const calendar = await page.locator(".wt-calendar").boundingBox();
    if (calendar === null) {
      throw new Error("calendar host has no box");
    }
    await page.mouse.move(
      calendar.x + calendar.width / 2,
      calendar.y + calendar.height / 2,
    );
    const seen = new Set<string | undefined>();
    await page.keyboard.down("Control");
    for (let step = 0; step < 120; step += 1) {
      expect(await slicedLines(page)).toEqual([]);
      for (const lod of await cardLods(page)) {
        seen.add(lod);
      }
      await page.mouse.wheel(0, 12);
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            requestAnimationFrame(resolve);
          }),
      );
    }
    await page.keyboard.up("Control");
    expect([...seen]).toEqual(
      expect.arrayContaining(["full", "compact", "title"]),
    );
  }
});
