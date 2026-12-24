import { expect, test } from "@playwright/test";
import {
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  logIn,
  openFocus,
  openGoalEdit,
  openNamedPlan,
  openSettings,
  queryGoals,
  readHarnessMail,
  resetHarness,
  signOut,
  signUp,
  waitForBacklogSettled,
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

test("signs up, verifies email, logs in, loads a plan, and edits a goal", async ({
  page,
  request,
}) => {
  await signUp(page, invite, "ada", password, zone);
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
  await expect(page.locator("#mark-trigger")).toBeVisible({
    timeout: 60_000,
  });
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await waitForBacklogSettled(page);
  await expect
    .poll(async () => {
      const listed = await queryGoals(page);
      const row = listed.find((goal) => goal.title === "Alpha");
      return row === undefined ? null : row.description;
    })
    .toBe("First");
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
  await expect(
    page.locator("#goal-list article[data-goal] .focus-row-title"),
  ).toHaveText("Alpha");

  await closeFocusForPlanning(page);
  await openGoalEdit(page, "Alpha");
  const modal = page.locator("#goal-edit-modal");
  await expect(modal.getByLabel("Goal title")).toHaveValue("Alpha");
  const description = modal.getByRole("textbox", { name: "Goal description" });
  await description.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Changed");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(async () => {
      const listed = await queryGoals(page);
      const row = listed.find((goal) => goal.title === "Alpha");
      return row === undefined ? null : row.description;
    })
    .toBe("Changed");

  await signOut(page);
  await logIn(page, "ada", password);
  await expect(page.locator("#mark-trigger")).toBeVisible({
    timeout: 60_000,
  });
  await openNamedPlan(page, "Home");
  await openFocus(page);
  await expect(page.locator("#goal-list")).toHaveAttribute(
    "data-goal-count",
    "1",
  );
  await expect(
    page.locator("#goal-list article[data-goal] .focus-row-title"),
  ).toHaveText("Alpha");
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
  await expect(page.locator("#mark-trigger")).toBeVisible({
    timeout: 60_000,
  });
});
