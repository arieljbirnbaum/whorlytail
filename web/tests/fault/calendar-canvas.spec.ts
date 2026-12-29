import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";
import { DESKTOP_CALENDAR_WIDTH } from "./calendar-geometry.ts";

const MORNING = new Date("2026-12-27T10:00:00");
const DISTINCT_FONT = readFileSync("../site/fonts/Nunito-Variable.ttf");

function canvasImage(page: Page): Promise<string> {
  return page
    .locator(".wt-calendar-canvas")
    .evaluate((canvas) =>
      canvas instanceof HTMLCanvasElement ? canvas.toDataURL() : "",
    );
}

async function repaint(page: Page): Promise<void> {
  for (const { height, painted } of [
    { height: 901, painted: "853px" },
    { height: 900, painted: "852px" },
  ]) {
    await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height });
    await expect(page.locator(".wt-calendar-canvas")).toHaveCSS(
      "height",
      painted,
    );
  }
}

test("tick labels repaint by themselves when the web font arrives", async ({
  page,
}) => {
  await page.clock.setFixedTime(MORNING);
  let deliverFont = () => {};
  const fontReleased = new Promise<void>((resolve) => {
    deliverFont = resolve;
  });
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({
      contentType: "text/css",
      body: '@font-face { font-family: Inter; font-weight: 200 1000; src: url("https://fonts.gstatic.com/late.ttf") format("truetype"); }',
    }),
  );
  await page.route("https://fonts.gstatic.com/**", async (route) => {
    await fontReleased;
    await route.fulfill({
      contentType: "font/ttf",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: DISTINCT_FONT,
    });
  });
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH, { waitUntil: "commit" });
  await expect(page.locator("[data-cycle-card]").first()).toBeVisible();
  const fallback = await canvasImage(page);

  deliverFont();
  await expect.poll(() => canvasImage(page)).not.toBe(fallback);
  const settled = await canvasImage(page);
  await repaint(page);
  expect(await canvasImage(page)).toBe(settled);
});

test("each ruler tier paints in its theme's own colors", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  for (const theme of ["peacock", "bamboo", "cobalt"]) {
    await page.evaluate((next) => {
      document.documentElement.dataset.theme = next;
    }, theme);
    await repaint(page);
    const missing = await page
      .locator(".wt-calendar-canvas")
      .evaluate((canvas) => {
        const context =
          canvas instanceof HTMLCanvasElement ? canvas.getContext("2d") : null;
        if (context === null) {
          throw new Error("no canvas");
        }
        const { data } = context.getImageData(
          0,
          0,
          context.canvas.width,
          context.canvas.height,
        );
        const painted = new Set<string>();
        for (let index = 0; index < data.length; index += 4) {
          painted.add(
            `#${[0, 1, 2]
              .map((channel) =>
                (data[index + channel] ?? 0).toString(16).padStart(2, "0"),
              )
              .join("")}`,
          );
        }
        const style = getComputedStyle(document.documentElement);
        return [
          "tick-pill-surface",
          "tick-major-border",
          "tick-major-line",
          "tick-standard-border",
          "tick-standard-line",
          "tick-minor-notch",
        ].filter(
          (token) =>
            !painted.has(
              style.getPropertyValue(`--wt-${token}`).trim().toLowerCase(),
            ),
        );
      });
    expect([theme, missing]).toEqual([theme, []]);
  }
});

test("tick pills never reach under the neighbor's cards", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await page.evaluate(() => document.fonts.load("700 11px Inter"));
  const card = page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
  await expect(card).toBeVisible();
  const before = (await card.boundingBox())?.width ?? 0;
  await page.mouse.move(720, 476);
  await page.keyboard.down("Control");
  for (let step = 0; step < 12; step += 1) {
    await page.mouse.wheel(0, 100);
  }
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await card.boundingBox())?.width ?? 0)
    .toBeLessThan(before / 2);

  const { pills, covered } = await page
    .locator(".wt-calendar-canvas")
    .evaluate((canvas) => {
      const context =
        canvas instanceof HTMLCanvasElement ? canvas.getContext("2d") : null;
      if (context === null) {
        throw new Error("no canvas");
      }
      const border = getComputedStyle(document.documentElement)
        .getPropertyValue("--wt-tick-major-border")
        .trim()
        .toLowerCase();
      const { width, height } = context.canvas;
      const { data } = context.getImageData(0, 0, width, height);
      const columns = new Set<number>();
      for (let index = 0; index < data.length; index += 4) {
        const color = [0, 1, 2]
          .map((channel) =>
            (data[index + channel] ?? 0).toString(16).padStart(2, "0"),
          )
          .join("");
        if (`#${color}` === border) {
          columns.add(((index / 4) % width) / window.devicePixelRatio);
        }
      }
      const cards = [...document.querySelectorAll("[data-cycle-card]")]
        .map((node) => node.getBoundingClientRect())
        .filter((box) => box.width > 0);
      return {
        pills: columns.size,
        covered: [...columns].filter((x) =>
          cards.some((box) => x >= Math.ceil(box.left) && x + 1 < box.right),
        ),
      };
    });
  expect(pills).toBeGreaterThan(0);
  expect(covered).toEqual([]);
});

test("a dimmed track fades its whole scale pills", async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await page.setViewportSize({ width: DESKTOP_CALENDAR_WIDTH, height: 900 });
  await page.goto(PREVIEW_PATH);
  await page.evaluate(() => document.fonts.load("700 11px Inter"));
  const header = page.locator(
    `[data-track-header="${SEED.tracks.studioWeek}"]`,
  );
  await expect(header).toBeVisible();
  await repaint(page);

  const pillPixels = await header.evaluate((node) => {
    const canvas = document.querySelector(".wt-calendar-canvas");
    const context =
      canvas instanceof HTMLCanvasElement ? canvas.getContext("2d") : null;
    if (context === null) {
      throw new Error("no canvas");
    }
    const ratio = window.devicePixelRatio;
    const edge = Math.round(node.getBoundingClientRect().left * ratio);
    const reach = Math.round(40 * ratio);
    const border = getComputedStyle(document.documentElement)
      .getPropertyValue("--wt-tick-major-border")
      .trim()
      .toLowerCase();
    const { data, width, height } = context.getImageData(
      edge - reach,
      0,
      reach * 2,
      context.canvas.height,
    );
    const outside: [number, number][] = [];
    const inside: [number, number][] = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const color = `#${[0, 1, 2]
          .map((channel) =>
            (data[index + channel] ?? 0).toString(16).padStart(2, "0"),
          )
          .join("")}`;
        if (color === border) {
          (x < reach ? outside : inside).push([edge - reach + x, y]);
        }
      }
    }
    return { outside, inside };
  });
  expect(pillPixels.outside.length).toBeGreaterThan(0);
  expect(pillPixels.inside.length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Plans", exact: true }).click();
  await page
    .getByRole("group", { name: "Studio", exact: true })
    .getByRole("button", { name: "Dim", exact: true })
    .click();
  await expect(header).toHaveAttribute("data-visibility", "dim");
  await repaint(page);

  const colors = await page.evaluate(
    (points) => {
      const canvas = document.querySelector(".wt-calendar-canvas");
      const context =
        canvas instanceof HTMLCanvasElement ? canvas.getContext("2d") : null;
      if (context === null) {
        throw new Error("no canvas");
      }
      const { data, width } = context.getImageData(
        0,
        0,
        context.canvas.width,
        context.canvas.height,
      );
      const probe = document.createElement("canvas").getContext("2d");
      if (probe === null) {
        throw new Error("no probe");
      }
      const style = getComputedStyle(document.documentElement);
      const border = style.getPropertyValue("--wt-tick-major-border").trim();
      const gutter = style.getPropertyValue("--wt-calendar-gutter").trim();
      probe.fillStyle = `color-mix(in srgb, ${border} 40%, ${gutter})`;
      probe.fillRect(0, 0, 1, 1);
      const expected = [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      return {
        expected,
        painted: points.map(([x, y]) => {
          const index = (y * width + x) * 4;
          return [...data.slice(index, index + 3)];
        }),
      };
    },
    [...pillPixels.outside, ...pillPixels.inside],
  );
  expect(new Set(colors.painted.map((painted) => painted.join(","))).size).toBe(
    1,
  );
  expect(colors.painted[0]).toEqual(colors.expected);
});
