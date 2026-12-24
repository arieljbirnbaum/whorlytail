import { expect, type Page, test } from "@playwright/test";
import { resetHarness } from "../helpers/harness.ts";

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

test("Plan Tracks panel adds a track and keeps edit after structure exists", async ({
  page,
}) => {
  await signUp(page, "ada");
  await expect(
    page.getByText(
      "Open a plan to view your calendar, or create one to start.",
    ),
  ).toBeVisible();
  await expect(page.getByText("calendar scene")).toHaveCount(0);
  await createPlan(page, "Home");
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await page.locator("#plans-trigger").click();
  await expect(page.locator("#show-tracks")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add track" })).toBeVisible();

  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Tracks" })).toBeVisible();

  const before = Number(
    (await page.locator("#plan-detail").getAttribute("data-backlog-version")) ??
      "0",
  );
  await panel.locator("#tracks-add-track").click();
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
  await expect(page.locator("#board-empty")).toBeHidden();
  await expect(panel.locator(".tracks-row")).toHaveCount(1);
  await expect(panel.locator(".tracks-row-label")).not.toHaveText(/Track \d/);
  await expect(panel.locator(".cycle-row")).toHaveCount(1);
  await expect(panel.getByRole("button", { name: "Add cycle" })).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Apply interval" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Remove cycle" }),
  ).toBeVisible();

  // Persistent edit path remains after empty-state CTAs hide.
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
  await page.locator("#plans-trigger").click();
  await page.locator("#show-tracks").click();
  await expect(page.locator("#tracks-panel")).toBeVisible();
  await expect(page.locator("#tracks-panel .tracks-row")).toHaveCount(1);

  await openFocus(page);
  await page.locator("#plans-trigger").click();
  await expect(page.locator("#show-tracks")).toBeHidden();
  await expect(page.locator("#tracks-panel")).toBeHidden();
  await page.keyboard.press("Escape");
  await closeFocusForPlanning(page);
  await page.locator("#plans-trigger").click();
  await expect(page.locator("#show-tracks")).toBeVisible();
});

test("Tracks panel can add a second track and remove an empty track", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await page.locator("#plans-trigger").click();
  await page.locator("#show-tracks").click();
  const panel = page.locator("#tracks-panel");
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(1);

  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);

  const second = panel.locator(".tracks-row").nth(1);
  await second.getByRole("button", { name: "Remove cycle" }).click();
  await expect(second.locator(".cycle-row")).toHaveCount(0);
  await expect(
    second.getByRole("button", { name: "Remove empty track" }),
  ).toBeVisible();
  await expect(
    second.getByRole("button", { name: "Move empty track earlier" }),
  ).toBeVisible();
  await second.getByRole("button", { name: "Remove empty track" }).click();
  await expect(panel.locator(".tracks-row")).toHaveCount(1);
});

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.locator("#mark-trigger")).toBeVisible({
    timeout: 60_000,
  });
}

async function createPlan(page: Page, name: string): Promise<void> {
  const form = page.getByRole("form", { name: "Create plan" });
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Create plan" }).click();
  await closeFocusForPlanning(page);
}

async function closeFocusForPlanning(page: Page): Promise<void> {
  const focus = page.locator("#focus-surface");
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) === "true")
    await page.locator("#calendar-surface").dispatchEvent("click");
  await expect(page.locator("#calendar-surface")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#add-goal-fab")).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const focus = page.locator("#focus-surface");
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) !== "true")
    await focus.dispatchEvent("click");
  await expect(focus).toHaveAttribute("aria-pressed", "true");
}

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.locator(".shell")).toHaveAttribute("data-mode", "auth");
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
}

async function deleteDatabase(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    await Promise.all(
      databases.map(
        (database) =>
          new Promise<void>((resolve, reject) => {
            if (database.name === undefined) {
              resolve();
              return;
            }
            const request = indexedDB.deleteDatabase(database.name);
            request.onsuccess = () => {
              resolve();
            };
            request.onerror = () => {
              reject(request.error ?? new Error("deleteDatabase failed"));
            };
            request.onblocked = () => {
              resolve();
            };
          }),
      ),
    );
  });
}
