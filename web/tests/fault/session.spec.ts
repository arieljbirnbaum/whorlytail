import { createHash } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import {
  SEED,
  SEED_INVITE,
  SEED_PASSWORD,
  SEED_USERNAME,
} from "../../src/preview/seed.ts";
import { expect, PWNED_RANGE, test } from "../browser.ts";
import { modal, openCycle } from "../modals.ts";
import { post, resetServer, signUpWithPlan } from "./account.ts";
import { DEFAULT_PATH, PREVIEW_PATH } from "./builds.ts";

const DEBUG_PATH = `${PREVIEW_PATH}?debug=sync`;
const NEW_PASSWORD = "another sample password";

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function field(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true });
}

function tracks(page: Page): Locator {
  return page.locator("[data-track-header]");
}

function rows(page: Page, database: string): Promise<number> {
  return page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => {
          reject(new Error("Cannot open the client's database"));
        };
        request.onsuccess = () => {
          const { result } = request;
          const stores = [...result.objectStoreNames];
          const transaction = result.transaction(stores);
          const counts = stores.map((store) =>
            transaction.objectStore(store).count(),
          );
          transaction.oncomplete = () => {
            result.close();
            resolve(counts.reduce((total, count) => total + count.result, 0));
          };
        };
      }),
    database,
  );
}

async function openPreview(page: Page): Promise<void> {
  await page.goto(DEBUG_PATH);
  await expect(tracks(page)).toHaveCount(5);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
}

async function chooseSignOut(page: Page): Promise<void> {
  await button(page, "Whorlytail").click();
  await button(page, "Sign out").click();
}

async function signOut(page: Page): Promise<void> {
  await chooseSignOut(page);
  await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
}

async function logIn(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(password);
  await button(page, "Log in").click();
}

test.describe("against an API", () => {
  test.beforeEach(async ({ request, baseURL }) => {
    await resetServer(request, baseURL);
  });

  test("logging in opens the plans, and signing out deletes them", async ({
    page,
    request,
    baseURL,
  }) => {
    await signUpWithPlan(request, baseURL);
    await page.goto(DEFAULT_PATH);
    await logIn(page, "ada", "wrong password");
    await expect(page.getByRole("alert")).toHaveText(
      "Wrong username or password.",
    );
    await logIn(page, "ada", "correct horse battery");
    await expect(tracks(page)).toHaveText(/Real plan/);
    expect(await rows(page, "whorlytail:/app/")).toBeGreaterThan(0);

    await signOut(page);
    await expect(tracks(page)).toHaveCount(0);
    expect(await rows(page, "whorlytail:/app/")).toBe(0);
    await page.reload();
    await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
  });

  test("a rate limit counts down and blocks the button", async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto(DEFAULT_PATH);
    await expect(page.getByRole("tab", { name: "Log in" })).toBeVisible();
    await post(request, baseURL, "/__test/arm", { fault: "rateLimited" });
    await logIn(page, "ada", "correct horse battery");
    await expect(page.getByRole("timer")).toHaveText(/^Try again in \d+s\.$/);
    await expect(button(page, "Log in")).toBeDisabled();
  });

  test("signing out in one tab signs out the other", async ({
    page,
    context,
    baseURL,
  }) => {
    await signUpWithPlan(page.request, baseURL);
    const other = await context.newPage();
    for (const tab of [page, other]) {
      await tab.goto(DEFAULT_PATH);
      await expect(tracks(tab)).toHaveCount(1);
    }
    await signOut(page);
    await expect(other.getByRole("tab", { name: "Log in" })).toBeVisible();
  });
});

test("failures of the simulated server read plainly", async ({ page }) => {
  await openPreview(page);
  await signOut(page);
  for (const { fault, message } of [
    {
      fault: "Offline",
      message: "Can't reach the server. Check your connection.",
    },
    {
      fault: "5xx",
      message: "The server has a problem. Try again in a moment.",
    },
  ]) {
    await button(page, fault).click();
    await logIn(page, SEED_USERNAME, SEED_PASSWORD);
    await expect(page.getByRole("alert")).toHaveText(message);
  }
  await button(page, "Healthy").click();
  await button(page, "Log in").click();
  await expect(tracks(page)).toHaveCount(5);
});

test("signing up opens My Plan, and its mailed link verifies the email", async ({
  page,
}) => {
  await openPreview(page);
  await signOut(page);
  await page.getByRole("tab", { name: "Sign up" }).click();

  await button(page, "Create account").click();
  await expect(field(page, "Username")).toBeFocused();
  await expect(page.getByText("Enter your invite code.")).toBeVisible();

  await field(page, "Username").fill("a".repeat(65));
  await field(page, "Email").fill("ada@example.com");
  await field(page, "Password").fill("correct horse 9");
  await expect(page.getByLabel("Password strength")).toHaveText("Very strong");
  await field(page, "Invite code").fill("wrong");
  await button(page, "Create account").click();
  await expect(field(page, "Username")).toHaveAttribute("aria-invalid", "true");
  await field(page, "Username").fill("ada");
  await button(page, "Create account").click();
  await expect(field(page, "Invite code")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await field(page, "Invite code").fill(SEED_INVITE);

  const timeZone = field(page, "Time zone");
  await timeZone.click();
  await timeZone.pressSequentially("new york");
  await expect(page.getByRole("option")).toHaveCount(1);
  await timeZone.press("Enter");
  await expect(timeZone).toHaveValue(/^America\/New_York \(UTC−[45]\)$/);
  await button(page, "Create account").click();

  await expect(tracks(page)).toHaveCount(4);
  await expect(tracks(page).first()).toContainText("My Plan");
  await expect(page.getByText("Verification link sent to")).toContainText(
    "ada@example.com",
  );

  await button(page, "Open verification link").click();
  await expect(
    page.getByRole("heading", { name: "Email verified" }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.has("verify")).toBe(false);
  await button(page, "Continue").click();
  await expect(tracks(page)).toHaveCount(4);
});

test("a used verification link says so and offers another", async ({
  page,
}) => {
  await openPreview(page);
  await page.goto(`${DEBUG_PATH}&verify=used`);
  await expect(page.getByRole("alert")).toHaveText(
    "This link has expired or was already used.",
  );
  await button(page, "Send a new link").click();
  await field(page, "Email").fill("new@example.com");
  await button(page, "Send link").click();
  await expect(page.getByText("Verification link sent to")).toContainText(
    "new@example.com",
  );
});

test("a mailed link resets the password", async ({ page }) => {
  await openPreview(page);
  await signOut(page);
  await button(page, "Forgot password?").click();
  await field(page, "Username").fill(SEED_USERNAME);
  await button(page, "Send reset link").click();
  await expect(page.getByRole("status")).toContainText("a reset link");

  await button(page, "Open reset link").click();
  await field(page, "New password").fill("short");
  await button(page, "Set password").click();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await field(page, "New password").fill(NEW_PASSWORD);
  await button(page, "Set password").click();
  await expect(
    page.getByRole("heading", { name: "Password changed" }),
  ).toBeVisible();
  await button(page, "Log in").click();

  await logIn(page, SEED_USERNAME, SEED_PASSWORD);
  await expect(page.getByRole("alert")).toHaveText(
    "Wrong username or password.",
  );
  await logIn(page, SEED_USERNAME, NEW_PASSWORD);
  await expect(tracks(page)).toHaveCount(5);
});

test("an expired session keeps queued edits until the next log-in", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Expire session").click();
  const card = page.getByRole("region", { name: "Session expired" });
  await expect(card).toBeVisible();
  await button(page, "Queue sample edit").click();
  await expect(page.locator(".wt-sync-pill")).toContainText("1 queued");
  await expect(tracks(page)).toHaveCount(5);

  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card).toHaveCount(0);
  await button(page, "Log in to sync").click();
  await card.getByLabel(`Password for ${SEED_USERNAME}`).fill(SEED_PASSWORD);
  await card.getByRole("button", { name: "Log in" }).click();
  await expect(card).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => Object.values(localStorage).join()))
    .toContain("Land calendar preview · ");
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
  await button(page, "Clear L2 & reload").click();
  await expect(
    page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`),
  ).toContainText("Land calendar preview · ");
});

test("choosing a time zone needs Enter or a click", async ({ page }) => {
  await openPreview(page);
  await signOut(page);
  await page.getByRole("tab", { name: "Sign up" }).click();
  const timeZone = field(page, "Time zone");
  const own = await timeZone.inputValue();
  const options = page.getByRole("option");

  await timeZone.click();
  await expect(options.first()).toBeVisible();
  await timeZone.pressSequentially("tokyo");
  await expect(options).toHaveCount(1);
  await timeZone.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(timeZone).toHaveValue(own);

  await timeZone.press("ArrowDown");
  await timeZone.pressSequentially("tokyo");
  await field(page, "Invite code").focus();
  await expect(timeZone).toHaveValue(own);

  await timeZone.click();
  await timeZone.pressSequentially("atlantis");
  await expect(page.getByText("No match")).toBeVisible();
  await timeZone.press("Enter");
  await expect(timeZone).toHaveValue("atlantis");
  await timeZone.fill("tokyo");
  await options.first().click();
  await expect(timeZone).toHaveValue("Asia/Tokyo (UTC+9)");

  await timeZone.click();
  await expect(timeZone).toHaveValue("");
  await expect(options.first()).toHaveText("Africa/Abidjan (UTC)");
  await timeZone.pressSequentially("paris");
  await expect(options).toHaveCount(1);
  await timeZone.press("Enter");
  await expect(timeZone).toHaveValue(/^Europe\/Paris \(UTC\+[12]\)$/);

  await field(page, "Invite code").focus();
  await timeZone.focus();
  await timeZone.pressSequentially("berlin");
  await expect(options).toHaveCount(1);
  await expect(timeZone).toHaveValue("berlin");
});

test("signing out with unsent edits asks first", async ({ page }) => {
  await openPreview(page);
  await button(page, "Offline").click();
  await button(page, "Queue sample edit").click();
  await expect(page.locator(".wt-sync-pill")).toContainText("1 queued");

  await chooseSignOut(page);
  const dialog = page.getByRole("dialog", { name: "Sign out" });
  await expect(dialog).toContainText("1 unsent edit will be lost.");
  await dialog.getByRole("button", { name: "Sign out" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Can't reach the server.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.locator(`[data-cycle-card="${SEED.cycles.thisWeek}"]`),
  ).toContainText("Land calendar preview · ");
});

test("Start over brings back the sample account", async ({ page }) => {
  await openPreview(page);
  await signOut(page);
  await button(page, "Start over").click();
  await expect(tracks(page)).toHaveCount(5);
});

test("Start over restores the sample goals after emptying the Backlog", async ({
  page,
}) => {
  await openPreview(page);
  const goals = page.locator("[data-goal]");
  await expect(goals).toHaveCount(17);
  await button(page, "Empty backlog").click();
  await expect(page.getByText("No goals yet")).toBeVisible();
  await Promise.all([
    page.waitForEvent("load"),
    button(page, "Start over").click(),
  ]);
  await expect(goals).toHaveCount(17);
  await page.reload();
  await expect(goals).toHaveCount(17);
});

test("the sign-up form fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(PREVIEW_PATH);
  await signOut(page);
  await page.getByRole("tab", { name: "Sign up" }).click();
  await button(page, "Create account").scrollIntoViewIfNeeded();
  await expect(button(page, "Create account")).toBeInViewport();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("loading the page keeps the fragment and history state", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.history.replaceState({ restored: true }, "");
  });
  await page.goto(`${PREVIEW_PATH}?debug=sync#calendar`);
  await expect(tracks(page)).toHaveCount(5);
  expect(new URL(page.url()).hash).toBe("#calendar");
  expect(await page.evaluate(() => window.history.state)).toEqual({
    restored: true,
  });

  await page.goto(
    `${PREVIEW_PATH}?debug=sync&verify=unknown&reset=unknown#calendar`,
  );
  await expect(tracks(page)).toHaveCount(5);
  const url = new URL(page.url());
  expect(url.search).toBe("?debug=sync");
  expect(url.hash).toBe("#calendar");
  expect(await page.evaluate(() => window.history.state)).toEqual({
    restored: true,
  });
});

test("Escape cancels sign-out and dismisses the expired-session card", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Expire session").click();
  const card = page.getByRole("region", { name: "Session expired" });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText("saved on this device");
  await button(page, "Queue sample edit").click();
  await expect(card).toContainText("Your unsent edit is saved on this device.");

  await chooseSignOut(page);
  const signOutDialog = page.getByRole("dialog", { name: "Sign out" });
  await expect(
    signOutDialog.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(signOutDialog).toHaveCount(0);
  await expect(button(page, "Whorlytail")).toBeFocused();
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "Use another account" }).click();
  const switchDialog = page.getByRole("dialog", { name: "Switch accounts" });
  await expect(
    switchDialog.getByRole("heading", { name: "Switch accounts?" }),
  ).toBeVisible();
  await expect(
    switchDialog.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(switchDialog).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Use another account" }),
  ).toBeFocused();

  await card.getByLabel(`Password for ${SEED_USERNAME}`).focus();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(button(page, "Log in to sync")).toBeFocused();
  await expect(page.locator(".wt-sync-pill")).toContainText("1 queued");
});

test("the expired-session card stays usable with a modal open", async ({
  page,
}) => {
  await openPreview(page);
  await button(page, "Expire session").click();
  const card = page.getByRole("region", { name: "Session expired" });
  await expect(card).toBeVisible();
  await openCycle(page, SEED.cycles.today);
  await expect(card).toBeVisible();
  await expect(modal(page)).toBeVisible();
  await card.getByLabel(`Password for ${SEED_USERNAME}`).fill(SEED_PASSWORD);
  await expect(card.getByRole("button", { name: "Log in" })).toBeEnabled();
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card).toHaveCount(0);
  await expect(modal(page)).toBeVisible();
});

test("Escape dismisses the expired-session card beside the closed mobile drawer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openPreview(page);
  await expect(button(page, "Open Backlog")).toBeVisible();
  await button(page, "Expire session").click();
  const card = page.getByRole("region", { name: "Session expired" });
  await expect(card).toBeVisible();
  await card.getByLabel(`Password for ${SEED_USERNAME}`).focus();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
});

test("a new account with a Unicode username can resend its verification link", async ({
  page,
}) => {
  await openPreview(page);
  await signOut(page);
  await page.getByRole("tab", { name: "Sign up" }).click();
  const username = "Zoë @/%";
  await field(page, "Username").fill(username);
  await field(page, "Email").fill("zoe@example.com");
  const password = field(page, "Password");
  await password.fill("gatoconbotas");
  const strength = page.getByLabel("Password strength");
  await expect(strength).toHaveText("Exposed in a breach");
  await expect(
    page.locator(".wt-field-heading").filter({ has: strength }),
  ).toHaveCount(1);
  await expect(
    page.locator('.wt-strength-segment[data-filled="true"]'),
  ).toHaveCount(1);
  await field(page, "Invite code").fill(SEED_INVITE);
  await button(page, "Create account").click();
  await expect(tracks(page)).toHaveCount(4);

  const card = page.getByRole("region", { name: "Verify your email" });
  await expect(card).toContainText("Verification link sent to zoe@example.com");
  await card.getByRole("button", { name: "Send a new link" }).click();
  await expect(card).toContainText(
    "New verification link sent to zoe@example.com",
  );
  await button(page, "Open verification link").click();
  await expect(
    page.getByRole("heading", { name: "Email verified" }),
  ).toBeVisible();
});

test("a password reset still works when the breach check is blocked", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route(PWNED_RANGE, async (route) => {
    requests.push(route.request().url());
    await route.abort();
  });
  await page.goto(`${PREVIEW_PATH}?reset=unknown`);
  const password = field(page, "New password");
  await password.pressSequentially("correct horse 9", { delay: 10 });
  await expect(page.getByLabel("Password strength")).toHaveText("Very strong");
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByLabel("Password strength")).toHaveText("Very strong");

  await page.route(PWNED_RANGE, async (route) => {
    const digest = createHash("sha1")
      .update("gatoconbotas")
      .digest("hex")
      .toUpperCase();
    await route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "Add-Padding",
      },
      body: `${digest.slice(5)}:42`,
    });
  });
  await password.fill("gatoconbotas");
  await expect(page.getByLabel("Password strength")).toHaveText(
    "Exposed in a breach",
  );
  await password.fill("");
  await expect(page.getByLabel("Password strength")).toHaveText("");
});
