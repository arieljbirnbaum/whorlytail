import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openFocus,
  openGoalEdit,
  openTracks,
  resetHarness,
  signUp,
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

test("landing and tracks copy stays human", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await expect(
    page.getByText(
      "Open a plan to view your calendar, or create one to start.",
    ),
  ).toBeVisible();
  await expect(page.getByText("calendar scene")).toHaveCount(0);
  await expect(page.getByText(/Track \d/)).toHaveCount(0);

  await createPlan(page, "Home");
  await openTracks(page);
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(1);
  const trackLabel = panel.locator(".tracks-row-label");
  await expect(trackLabel).toBeVisible();
  await expect(trackLabel).not.toHaveText(/Track \d/);
  await expect(page.getByText(/Track \d/)).toHaveCount(0);
  await panel.locator("#tracks-add-track").click();
  await expect(panel.locator(".tracks-row")).toHaveCount(2);
  const second = panel.locator(".tracks-row").nth(1);
  await second.getByRole("button", { name: "Remove cycle" }).click();
  await expect(second.locator(".cycle-row")).toHaveCount(0);
  await expect(
    second.getByRole("button", { name: "Remove empty track" }),
  ).toBeVisible();
  await expect(page.getByText("Remove No cycles yet")).toHaveCount(0);
});

test("Focus copy uses Later and Open details", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Ready", "");
  await addGoal(page, "Next up", "");
  await addGoal(page, "Later one", "");
  await addGoal(page, "Later two", "");
  await addBlocker(page, "Next up", "Ready");
  await addBlocker(page, "Later one", "Next up");
  await addBlocker(page, "Later two", "Later one");
  await openFocus(page);
  await expect(page.getByText("Further · depth")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Later" })).toHaveCount(1);
  await expect(page.getByText("Open depth")).toHaveCount(0);
  const later = page.locator('.do-band[data-band="further"]');
  const laterSignpost = later.locator(".do-signpost");
  if ((await laterSignpost.count()) > 0) {
    await laterSignpost.click();
  }
  await expect(later.locator(".focus-row-title")).toHaveText([
    "Later one",
    "Later two",
  ]);
  const row = page.locator("article.focus-row").filter({ hasText: "Ready" });
  await row.getByRole("button", { name: "More actions" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Open details" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Open depth" })).toHaveCount(
    0,
  );
});

test("untitled goals stay muted and details say Goal title", async ({
  page,
}) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Ready", "");
  await addGoal(page, "Scratch", "");
  await clearGoalTitle(page, "Scratch");
  await openFocus(page);
  const untitled = page
    .locator(".focus-row-title")
    .filter({ hasText: "Untitled goal" });
  await expect(untitled).toHaveClass(/goal-title-untitled/);
  const muted = await untitled.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-ink-muted)";
    element.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(untitled).toHaveCSS("color", muted);
  await expect(untitled).toHaveCSS("font-style", "italic");
  await expect(untitled).toHaveCSS("font-weight", "500");
  const named = page.locator(".focus-row-title").filter({ hasText: "Ready" });
  await expect(named).not.toHaveClass(/goal-title-untitled/);
  await untitled.click();
  await expect(page.getByLabel("Goal title")).toBeVisible();
  await expect(page.getByLabel("Depth title")).toHaveCount(0);
});

async function clearGoalTitle(page: Page, title: string): Promise<void> {
  await closeFocusForPlanning(page);
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  const before = raw === null ? 0 : Number(raw);
  await openGoalEdit(page, title);
  const modal = page.locator("#goal-edit-modal");
  await modal.getByLabel("Goal title").fill("");
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
}

async function addBlocker(
  page: Page,
  blockedTitle: string,
  blockerTitle: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  const before = raw === null ? 0 : Number(raw);
  await openGoalEdit(page, blockedTitle);
  const modal = page.locator("#goal-edit-modal");
  await modal.getByRole("button", { name: "Add blocker" }).click();
  await page
    .getByRole("listbox", { name: "Add blocker" })
    .getByRole("option", { name: blockerTitle })
    .click();
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}
