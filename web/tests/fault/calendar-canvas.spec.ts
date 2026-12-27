import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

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
    await page.setViewportSize({ width: 1440, height });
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/", { waitUntil: "commit" });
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/");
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
