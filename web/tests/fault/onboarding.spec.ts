import { expect, type Page, test } from "@playwright/test";
import {
  addFirstTrack,
  calendarSurface,
  chooseAddGoalFromFab,
  focusSurface,
  markTrigger,
  plansTrigger,
  resetHarness,
  retryLoad,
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

test("plans landing uses plain language and first goal is title-first", async ({
  page,
}) => {
  await signUp(page, "ada");
  await expect(page.locator(".plan-setup-copy")).toHaveText(
    "Open a plan to view your calendar, or create one to start.",
  );
  await expect(page.getByText("calendar scene")).toHaveCount(0);

  await createPlan(page, "Home");
  await expect(page.locator(".wt-topbar .wt-beacon")).toBeVisible();
  await chooseAddGoalFromFab(page);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page
    .locator(".wt-modal-layer .wt-modal-scrim")
    .click({ position: { x: 8, y: 8 } });
  await expect(page.locator("#goal-edit-modal")).toBeHidden();
  await chooseAddGoalFromFab(page);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
  await page.locator("#goal-edit-title-input").fill("Ship the draft");
  await page.keyboard.press("Enter");
  await page
    .locator("#goal-edit-modal")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(page.locator("#goal-edit-modal")).toBeHidden();
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "1",
  );

  await chooseAddGoalFromFab(page);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
});

test("empty Focus offers a path back to Plan", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await openFocus(page);
  await expect(page.locator("#goal-empty")).toBeVisible();
  await expect(page.locator("#goal-empty")).toContainText(
    "Nothing scheduled right now",
  );
  await expect(page.locator(".wt-topbar-center .wt-beacon")).toBeVisible();
  await calendarSurface(page).click();
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#board-empty")).toBeVisible();
});

test("an empty track does not cover populated tracks", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();

  await plansTrigger(page).click();
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);
  const second = panel.locator(".tracks-row").nth(1);
  await second.getByRole("button", { name: "Remove cycle" }).click();
  await expect(second.locator(".cycle-row")).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();

  await expect(page.locator("#board-empty")).toBeHidden();
  await expect(page.locator("#empty-track-hints")).toBeVisible();
  await expect(page.locator("#plan-board")).toBeVisible();
  const hint = page.locator(".empty-track-hint");
  await expect(hint).toBeVisible();
  await expect(hint.getByRole("button", { name: "+ Add cycle" })).toHaveCount(
    0,
  );
  const populated = await page.locator("#plan-board").boundingBox();
  const hintBox = await hint.boundingBox();
  expect(populated).not.toBeNull();
  expect(hintBox).not.toBeNull();
  if (populated === null || hintBox === null) return;
  expect(hintBox.x).toBeGreaterThan(populated.x + 80);
  expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(
    populated.x + populated.width + 1,
  );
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

async function createPlan(page: Page, name: string): Promise<void> {
  const form = page.getByRole("form", { name: "Create plan" });
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Create plan" }).click();
  await closeFocusForPlanning(page);
}

async function closeFocusForPlanning(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) === "true")
    await calendarSurface(page).dispatchEvent("click");
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
}

async function openFocus(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) !== "true")
    await focus.dispatchEvent("click");
  await expect(focus).toHaveAttribute("aria-pressed", "true");
}
