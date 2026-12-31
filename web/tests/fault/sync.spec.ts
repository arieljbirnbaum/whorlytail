import type { Locator, Page } from "@playwright/test";
import { SEED } from "../../src/preview/seed.ts";
import { expect, test } from "../browser.ts";
import { PREVIEW_PATH } from "./builds.ts";

const DEBUG_PATH = `${PREVIEW_PATH}?debug=sync`;

function pill(page: Page): Locator {
  return page.locator(".wt-sync-pill");
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function sampleGoal(page: Page): Locator {
  return page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`);
}

function icon(within: Locator, name: string): Locator {
  return within.locator(`use[href$="#wt-icon-${name}"]`);
}

async function expectSpinning(within: Locator): Promise<void> {
  await expect(icon(within, "sync")).toHaveCount(1);
  await expect(within.locator(".wt-sync-icon").last()).toHaveCSS(
    "animation-name",
    "wt-sync-spin",
  );
}

async function openPreview(page: Page): Promise<void> {
  await page.goto(DEBUG_PATH);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await expect(pill(page)).toHaveCount(0);
}

/** Resolves a token to the color that the browser computes for it. */
function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);
}

test("the fault switcher starts collapsed", async ({ page }) => {
  await page.goto(PREVIEW_PATH);
  const chip = page.getByRole("button", { name: /^Simulated server/ });
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(button(page, "Offline")).toBeHidden();
  await chip.click();
  await expect(button(page, "Offline")).toBeVisible();
});

test("a slow sync shows only after a moment and never blocks the calendar", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Slow (2.5s)").click();
  await page.waitForTimeout(400);
  await expect(pill(page)).toHaveCount(0);
  await expect(pill(page)).toHaveText("Syncing…");
  await expectSpinning(pill(page));
  const card = sampleGoal(page);
  const before = await card.boundingBox();
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 120);
  await expect
    .poll(async () => (await card.boundingBox())?.y)
    .not.toBe(before?.y);
  await expect(pill(page)).toHaveCount(0);
});

test("offline edits survive a reload and drain when the server returns", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Offline").click();
  await expect(pill(page)).toContainText("Offline");
  await button(page, "Queue sample edit").click();
  await expect(pill(page)).toContainText("Offline · 1 queued");
  await expect(sampleGoal(page)).toContainText("Land calendar preview · ");

  await page.reload();
  await expect(sampleGoal(page)).toContainText("Land calendar preview · ");
  await expect(pill(page)).toContainText("Offline · 1 queued");

  await button(page, "Healthy").click();
  await expect(pill(page)).toHaveCount(0);
  await page.reload();
  await expect(sampleGoal(page)).toContainText("Land calendar preview · ");
  await expect(pill(page)).toHaveCount(0);
});

test("a server error pauses with a way to retry", async ({ page }) => {
  await openPreview(page);
  await button(page, "5xx").click();
  await expect(pill(page)).toContainText("Server error");
  await expect(pill(page)).toHaveCSS(
    "background-color",
    await tokenColor(page, "--wt-spark"),
  );
  await expect(icon(pill(page), "pause")).toHaveCount(1);
  await expect(button(page, "Retry")).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
});

test("a retry under way takes the place of Retry", async ({ page }) => {
  await openPreview(page);
  await button(page, "5xx").click();
  await expect(button(page, "Retry")).toBeVisible();
  await button(page, "Slow (2.5s)").click();
  const retrying = button(page, "Retrying…");
  await expect(retrying).toBeDisabled();
  await expect(retrying).toHaveAttribute("aria-busy", "true");
  await expectSpinning(retrying);
  await expect(button(page, "Retry")).toHaveCount(0);
  await expect(pill(page)).toHaveCount(0);
});

test("reduced motion pulses the sync icon instead of turning it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPreview(page);
  await button(page, "Slow (2.5s)").click();
  await expect(pill(page).locator(".wt-sync-icon")).toHaveCSS(
    "animation-name",
    "wt-sync-pulse",
  );
});

test("the pill sits at the right end of the top bar before undo", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Offline").click();
  await expect(pill(page)).toBeVisible();
  const gaps = await pill(page).evaluate((element) => {
    const bar = element.closest(".wt-topbar");
    const history = bar?.querySelector(".wt-history");
    const content = element.parentElement;
    if (
      bar === null ||
      history === null ||
      history === undefined ||
      content === null
    ) {
      return [Number.NaN];
    }
    return [
      bar.getBoundingClientRect().right -
        Number.parseFloat(getComputedStyle(bar).paddingRight) -
        history.getBoundingClientRect().right,
      history.getBoundingClientRect().left -
        Number.parseFloat(getComputedStyle(content).columnGap) -
        element.getBoundingClientRect().right,
    ];
  });
  for (const gap of gaps) {
    expect(Math.abs(gap)).toBeLessThan(1);
  }
});

test("the conflict pill closes and reopens the card", async ({ page }) => {
  await openPreview(page);
  await button(page, "VersionMismatch").click();
  const card = page.locator(".wt-conflict-card");
  const toggle = button(page, "1 conflict");
  await expect(card).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(icon(toggle, "conflict")).toHaveCount(1);
  await expect(toggle.locator(".wt-chevron")).toHaveAttribute(
    "data-open",
    "true",
  );
  await toggle.click();
  await expect(card).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle.locator(".wt-chevron")).toHaveAttribute(
    "data-open",
    "false",
  );

  await button(page, "Offline").click();
  await expect(pill(page)).toContainText("Offline");
  await expect(card).toBeVisible();
  await button(page, "Healthy").click();
  await expect(card).toHaveCount(0);
  await toggle.click();
  await button(page, "Use server's").click();
  await expect(card).toHaveCount(0);

  await button(page, "VersionMismatch").click();
  await expect(card).toBeVisible();
});

test("the switcher spells 5xx with a plain x", async ({ page }) => {
  await openPreview(page);
  await expect(button(page, "5xx")).toHaveCSS(
    "font-variant-ligatures",
    "no-contextual",
  );
});

test("a signed-out session keeps the plans and asks to sign in", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Expire session").click();
  const signIn = button(page, "Log in to sync");
  await expect(signIn).toBeVisible();
  await expect(icon(signIn, "lock")).toHaveCount(1);
  await expect(signIn).toHaveCSS(
    "background-color",
    await tokenColor(page, "--wt-primary"),
  );
  await button(page, "Queue sample edit").click();
  await expect(pill(page)).toContainText("1 queued");
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
});

test("a rate limit counts down and then recovers alone", async ({ page }) => {
  await openPreview(page);
  await button(page, "429").click();
  await expect(pill(page)).toHaveText(/^Too many requests\d+s$/);
  await expect(icon(pill(page), "pause")).toHaveCount(1);
  await expect(button(page, "Retry")).toHaveCount(0);
  await button(page, "Healthy").click();
  await expect(pill(page)).toContainText("Too many requests");
  await expect(pill(page)).toHaveCount(0, { timeout: 20_000 });
});

test("a rejected edit is undone with a toast", async ({ page }) => {
  await openPreview(page);
  const cards = page.locator("[data-cycle-card]");
  const count = await cards.count();
  await button(page, "Rejected").click();
  const toast = page.locator(".wt-rollback-toast");
  await expect(toast).toContainText("It overlaps another cycle");
  await expect(toast).toHaveCSS(
    "border-left-color",
    await tokenColor(page, "--wt-spark"),
  );
  await expect(cards).toHaveCount(count + 1);
  await expect(pill(page)).toHaveCount(0);
  await button(page, "Dismiss").click();
  await expect(toast).toHaveCount(0);
});

for (const choice of ["Keep mine", "Use server's"]) {
  test(`a conflict is settled by ${choice}`, async ({ page }) => {
    await openPreview(page);
    await button(page, "VersionMismatch").click();
    const card = page.locator(".wt-conflict-card");
    await expect(card.locator(".wt-conflict-count")).toHaveText("1 of 1");
    await expect(pill(page)).toHaveText("1 conflict");
    await expect(pill(page)).toHaveCSS(
      "background-color",
      await tokenColor(page, "--wt-danger"),
    );
    await expect(card.locator('[data-side="mine"]').first()).toContainText(
      "this device",
    );
    await expect(card.locator('[data-side="server"]').first()).toContainText(
      "other device",
    );
    await expect(sampleGoal(page)).toContainText("other device");

    await page.reload();
    await expect(card).toBeVisible();
    await button(page, choice).click();
    await expect(card).toHaveCount(0);
    await expect(pill(page)).toHaveCount(0);
    await expect(sampleGoal(page)).toContainText(
      choice === "Keep mine" ? "this device" : "other device",
    );
  });
}

test("both sides of a conflict stay distinct in every theme", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "VersionMismatch").click();
  const mine = page.locator('.wt-conflict-version[data-side="mine"]');
  const server = page.locator('.wt-conflict-version[data-side="server"]');
  await expect(mine).toBeVisible();
  for (const theme of ["peacock", "bamboo", "cobalt"]) {
    await page.evaluate((name) => {
      document.documentElement.dataset.theme = name;
    }, theme);
    await expect(mine).toHaveCSS(
      "background-color",
      await tokenColor(page, "--wt-primary-soft"),
    );
    await expect(mine).toHaveCSS("border-left-width", "3px");
    await expect(mine).toHaveCSS(
      "border-left-color",
      await tokenColor(page, "--wt-primary"),
    );
    await expect(server).toHaveCSS(
      "background-color",
      await tokenColor(page, "--wt-surface"),
    );
    await expect(server).toHaveCSS("border-left-width", "1px");
    await expect(server).toHaveCSS(
      "border-left-color",
      await tokenColor(page, "--wt-border-strong"),
    );
  }
});

test("a cold boot shows skeleton tracks until the plans arrive", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Clear L2 & reload").click();
  await expect(page.locator(".wt-skeleton-track").first()).toBeVisible();
  await expect(pill(page)).toHaveText("Loading…");
  await expectSpinning(pill(page));
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  await expect(page.locator(".wt-skeleton-track")).toHaveCount(0);
});

test("a collapsed top bar still reports the sync", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(DEBUG_PATH);
  await expect(button(page, "Top bar")).toBeVisible();
  await button(page, "VersionMismatch").click();
  await expect(button(page, "Top bar, 1 conflict")).toBeVisible();
  const keepMine = button(page, "Keep mine");
  await keepMine.click();
  await expect(button(page, "Top bar")).toBeVisible();
});
