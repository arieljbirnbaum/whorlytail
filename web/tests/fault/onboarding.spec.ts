import { expect, type Page, test } from "@playwright/test";
import { markTrigger, resetHarness, retryLoad } from "../helpers/harness.ts";

const password = "long-enough-password";
const zone = "Europe/Berlin";

let invite = "";

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("auth screen separates Log in and Sign up and can reveal a password", async ({
  page,
}) => {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Sign up" })).toBeHidden();
  await expect(page.getByText("At least 8 characters.")).toBeHidden();

  await page.getByRole("tab", { name: "Sign up" }).click();
  await expect(page.getByRole("form", { name: "Sign up" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
  await expect(page.getByText("At least 8 characters.")).toBeVisible();

  const signupPassword = page
    .getByRole("form", { name: "Sign up" })
    .getByLabel("Password", { exact: true });
  await expect(signupPassword).toHaveAccessibleName("Password");
  await expect(signupPassword).toHaveAttribute("type", "password");
  const showPassword = page
    .getByRole("form", { name: "Sign up" })
    .getByRole("button", { name: "Show password" });
  await expect(showPassword).toBeVisible();
  await showPassword.click();
  await expect(signupPassword).toHaveAttribute("type", "text");
  await expect(
    page
      .getByRole("form", { name: "Sign up" })
      .getByRole("button", { name: "Hide password" }),
  ).toBeVisible();
});

test("auth tabs move with arrow keys", async ({ page }) => {
  await page.getByRole("tab", { name: "Log in" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Sign up" })).toBeFocused();
  await expect(page.getByRole("form", { name: "Sign up" })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: "Log in" })).toBeFocused();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Sign up" })).toBeFocused();
});

test("reloading a signed-in session does not flash the login form", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  const delayed = await request.post("/__test/settings", {
    data: { writeDelayMs: 0, queryDelayMs: 1500 },
  });
  expect(delayed.ok()).toBe(true);
  await page.addInitScript(() => {
    Reflect.set(window, "__whorlytailSawAuth", false);
    const markIfAuth = (): void => {
      const shell = document.querySelector(".shell");
      if (shell !== null && shell.getAttribute("data-mode") === "auth") {
        Reflect.set(window, "__whorlytailSawAuth", true);
      }
    };
    const observer = new MutationObserver(markIfAuth);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-mode", "hidden"],
    });
    document.addEventListener("DOMContentLoaded", markIfAuth);
  });
  await page.reload();
  await expect(markTrigger(page)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
  expect(
    await page.evaluate(() => Reflect.get(window, "__whorlytailSawAuth")),
  ).toBe(false);
});

test("a failed boot query offers Retry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/query", (route) => route.abort());
  await page.goto("/app/");
  await expect(retryLoad(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Could not reach the server.");
  await expect(retryLoad(page)).toBeVisible();
  await expect(page.locator("#session-boot .boot-copy")).toBeHidden();
  await expect(page.locator("#notice")).not.toContainText(
    "Loading Whorlytail…",
  );
  const alertBox = await page.locator("#notice").boundingBox();
  const retryBox = await retryLoad(page).boundingBox();
  expect(alertBox).not.toBeNull();
  expect(retryBox).not.toBeNull();
  if (alertBox === null || retryBox === null) return;
  expect(retryBox.y).toBeGreaterThanOrEqual(alertBox.y);
  expect(retryBox.y + retryBox.height).toBeLessThanOrEqual(
    alertBox.y + alertBox.height,
  );
  await page.unroute("**/query");
  await retryLoad(page).click();
  await waitForSignedOutShell(page);
});

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible({
    timeout: 15_000,
  });
}

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible();
}
