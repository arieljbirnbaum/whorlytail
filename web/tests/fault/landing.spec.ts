import { expect, test } from "@playwright/test";
import {
  calendarSurface,
  createPlan,
  focusSurface,
  markTrigger,
  openPlansMenu,
  plansTrigger,
  resetHarness,
  signOut,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

const password = "long-enough-password";
const zone = "Europe/Berlin";

let invite = "";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("after login the calendar shell is the workspace", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".plan-setup")).toHaveCount(0);
  await expect(page.locator("canvas.plan-board-canvas")).toHaveCount(0);
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".wt-tray")).toBeVisible();
  await expect(page.getByText("No tracks yet")).toBeVisible();
});

test("creating a plan stays on the calendar", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await createPlan(page, "Home");
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await openPlansMenu(page);
  await expect(
    page.locator("#plans-menu-panel").getByRole("button", { name: "Home" }),
  ).toBeVisible();
});

test("Focus and Calendar switch on the promoted surfaces", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await focusSurface(page).click();
  await expect(focusSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".wt-focus")).toBeVisible();
  await calendarSurface(page).click();
  await expect(page.locator(".wt-calendar")).toBeVisible();
});

test("sign out returns to the auth form", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await signOut(page);
  await expect(plansTrigger(page)).toHaveCount(0);
});

test("sign out from Settings closes the modal", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "App menu" }).click();
  await page.locator("#show-settings").click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page
    .locator("#settings-panel")
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
});

test("narrow calendar starts with the tray closed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Backlog" }),
  ).toBeVisible();
  await expect(page.locator(".wt-tray")).toHaveCount(0);
});
