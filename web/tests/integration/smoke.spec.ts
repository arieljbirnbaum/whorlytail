import { expect, test } from "@playwright/test";
import {
  createPlan,
  deleteDatabase,
  logIn,
  markTrigger,
  openSettings,
  readHarnessMail,
  resetHarness,
  signOut,
  signUp,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

const password = "long-enough-password";
const nextPassword = "another-long-password";
const zone = "Europe/Berlin";

let invite = "";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("signs up, verifies email, logs in, and lands on the calendar", async ({
  page,
  request,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(page.locator(".plan-setup")).toHaveCount(0);
  await expect(page.locator("canvas.plan-board-canvas")).toHaveCount(0);
  await openSettings(page);
  const security = page.locator("#settings-panel");
  await expect(security).toBeVisible();
  await security
    .getByRole("textbox", { name: "Email" })
    .fill("ada@example.com");
  await security.getByRole("button", { name: "Send confirmation" }).click();
  await expect(page.locator("#notice")).toContainText("confirmation link");

  const messages = await readHarnessMail(request);
  const verify = messages.find((item) => item.kind === "verifyEmail");
  expect(verify).toBeDefined();
  if (verify === undefined) return;

  await signOut(page);
  await page.goto(`/app/?verify=${verify.token}`);
  await waitForSignedOutShell(page);
  await expect(page.locator("#notice")).toContainText("Email confirmed");

  await logIn(page, "ada", password);
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await createPlan(page, "Home");
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(page.locator(".wt-tray")).toBeVisible();

  await signOut(page);
  await logIn(page, "ada", password);
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".wt-calendar")).toBeVisible();
});

test("changes the password and rejects the old one", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await openSettings(page);
  const form = page.getByRole("form", { name: "Change password" });
  await form.getByLabel("Current password").fill(password);
  await form.getByLabel("New password").fill(nextPassword);
  await form.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toHaveText("Password changed.");
  await signOut(page);
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "That username and password did not match.",
  );
  await logIn(page, "ada", nextPassword);
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".wt-calendar")).toBeVisible();
});
