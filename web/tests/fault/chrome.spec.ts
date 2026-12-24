import { expect, type Page, test } from "@playwright/test";
import {
  addFirstTrack,
  calendarSurface,
  createPlan,
  deleteDatabase,
  focusSurface,
  markTrigger,
  openMarkMenu,
  openPlansMenu,
  openSettings,
  plansTrigger,
  resetHarness,
  retryLoad,
  signUp,
  undoButton,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("theme switch persists, repaints the board, and undoes", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "peacock");
  const peacock = await canvasShot(page);

  await openSettings(page);
  await page.getByRole("button", { name: "Bamboo Canopy" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "bamboo");
  await expect
    .poll(async () => (await canvasShot(page)).equals(peacock))
    .toBe(false);
  const bamboo = await canvasShot(page);

  await undoButton(page).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "peacock");
  await expect
    .poll(async () => (await canvasShot(page)).equals(bamboo))
    .toBe(false);

  await page
    .locator(".wt-topbar")
    .getByRole("button", { name: "Redo" })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "bamboo");
  await expect
    .poll(async () => (await canvasShot(page)).equals(peacock))
    .toBe(false);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "bamboo");
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
});

test("Settings traps focus inside the modal and restores it", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await openMarkMenu(page);
  await page.locator("#show-settings").click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await expect(page.locator("#settings-panel")).not.toHaveAttribute(
    "role",
    "dialog",
  );
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        const modal = document.querySelector(".wt-modal");
        return modal !== null && active !== null && modal.contains(active);
      }),
    )
    .toBe(true);

  await page.keyboard.press("Tab");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        const modal = document.querySelector(".wt-modal");
        return modal !== null && active !== null && modal.contains(active);
      }),
    )
    .toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(markTrigger(page)).toBeFocused();
});

test("MarkMenu focuses, traps, and closes with Escape", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await markTrigger(page).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("button", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        const menuNode = document.querySelector("#mark-menu");
        return (
          menuNode !== null && active !== null && menuNode.contains(active)
        );
      }),
    )
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(markTrigger(page)).toBeFocused();
});

test("PlansMenu Show Dim Hide updates the open plan", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await openPlansMenu(page);
  const row = page.locator("#plans-menu-panel .wt-plan-row").first();
  await row.getByRole("button", { name: "Dim" }).click();
  await expect(row.getByRole("button", { name: "Dim" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".scene-host")).toHaveAttribute(
    "data-plan-visibility",
    "dim",
  );
  await row.getByRole("button", { name: "Hide" }).click();
  await expect(page.locator(".scene-host")).toHaveAttribute(
    "data-plan-visibility",
    "hide",
  );
  await row.getByRole("button", { name: "Show" }).click();
  await expect(page.locator(".scene-host")).toHaveAttribute(
    "data-plan-visibility",
    "show",
  );
  await expect(plansTrigger(page)).toBeVisible();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(focusSurface(page)).toHaveAttribute("aria-pressed", "false");
});

test("toast and banner dismiss clear the notice", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Added");
  await toast.getByRole("button", { name: "Dismiss" }).click();
  await expect(toast).toBeHidden();

  await page.route("**/query", (route) => route.abort());
  await page.reload();
  const banner = page.getByRole("alert");
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(retryLoad(page)).toBeVisible();
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toBeHidden();
});

async function canvasShot(page: Page): Promise<Buffer> {
  const canvas = page.locator("canvas.plan-board-canvas");
  await expect(canvas).toBeVisible();
  return canvas.screenshot();
}
