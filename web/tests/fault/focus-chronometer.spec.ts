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
  waitForBacklogSettled,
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

test("mobile Focus collapses Chronograph behind the pull handle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Ready", "");
  await openFocus(page);

  const chrono = page.locator("#chronograph");
  await expect(chrono).toBeHidden();
  await expect(page.locator("#chrono-drawer-handle")).toBeVisible();
  const focus = page.locator("#focus-panel");
  await expect(focus).toBeVisible();
  const box = await focus.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  expect(box.width).toBeGreaterThan(300);
  await expect(page.locator(".wt-topbar")).toBeVisible();

  await page.locator("#chrono-drawer-handle").click();
  await expect(chrono).toBeVisible();
  await expect(page.locator("#log-drawer-handle")).toHaveCount(0);
});

test("empty Unfinished stays hidden above Now", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addGoal(page, "Ready", "");
  await addGoal(page, "Done", "");
  await openFocus(page);
  await expect(page.getByRole("heading", { name: /^Now/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Unfinished" })).toHaveCount(
    0,
  );
});

test("overdue Focus rows sit in Unfinished above Now", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Overdue goal", "");
  await addGoal(page, "Current goal", "");
  await addGoal(page, "Quiet goal", "");
  await scheduleGoal(page, "Overdue goal");
  await scheduleGoal(page, "Current goal");
  await setDueLocal(page, "Overdue goal", naturalDate(-4));
  await openFocus(page);

  const headings = page.locator("#goal-list .wt-band-label");
  await expect(page.getByRole("heading", { name: "Unfinished" })).toHaveCount(
    1,
  );
  const names = await headings.allTextContents();
  const unfinished = names.findIndex((name) =>
    name.toLowerCase().includes("unfinished"),
  );
  const now = names.findIndex((name) => name.toLowerCase().startsWith("now"));
  const later = names.findIndex((name) => name.toLowerCase() === "later");
  expect(unfinished).toBeGreaterThanOrEqual(0);
  expect(now).toBeGreaterThan(unfinished);
  expect(later).toBeGreaterThan(now);

  const unfinishedBand = page.locator('.wt-band[data-band="unfinished"]');
  const overdue = unfinishedBand.locator("article.focus-row").filter({
    hasText: "Overdue goal",
  });
  await expect(overdue).toBeVisible();
  await expect(overdue).toHaveAttribute("data-overdue", "true");
  await expect(overdue.locator(".focus-due-tether")).toBeVisible();
  await expect(overdue.locator(".focus-due-tether")).toContainText("overdue");
  await expect(page.locator('.wt-band[data-band="now"]')).not.toContainText(
    "Overdue goal",
  );

  const nowBand = page.locator('.wt-band[data-band="now"]');
  await expect(nowBand).toContainText("Current goal");
  await expect(nowBand).not.toContainText("Quiet goal");
  await expect(page.locator('.wt-band[data-band="later"]')).toContainText(
    "Quiet goal",
  );
});

test("desktop Cycle Log reopens from the edge handle", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await openFocus(page);

  const log = page.locator("#cycle-log");
  await expect(log).toBeVisible();
  await log.getByRole("button", { name: "Collapse Cycle Log" }).click();
  await expect(log).toBeHidden();

  const reopen = page.locator("#log-reopen-handle");
  await expect(reopen).toBeVisible();
  await expect(reopen).not.toHaveCSS("display", "none");
  const box = await reopen.boundingBox();
  if (box === null) throw new Error("reopen handle has no box");
  await expect(box.width > 0 && box.height > 0).toBe(true);

  await reopen.click();
  await expect(log).toBeVisible();
  await expect(reopen).toHaveCount(0);
});

test("Unfinished Review cycle opens that cycle", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Carry", "");
  await scheduleGoal(page, "Carry");
  await endCurrentCycle(page);
  await openFocus(page);

  const unfinishedBand = page.locator('.wt-band[data-band="unfinished"]');
  await expect(
    unfinishedBand.getByRole("heading", { name: "Unfinished" }),
  ).toBeVisible();
  await expect(
    unfinishedBand.getByRole("button", { name: "Punt" }),
  ).toHaveCount(0);
  await expect(
    unfinishedBand.getByRole("button", { name: "Review cycle →" }),
  ).toHaveCount(0);
  await unfinishedBand.getByRole("button", { name: "Review cycle" }).click();
  await expect(page.locator("#review-panel")).toBeVisible();
  await expect(page.locator(".wt-topbar")).toBeVisible();
  await page.locator("#review-back").click();
  await expect(page.locator("#review-panel")).toBeHidden();
  await expect(page.locator("#focus-panel")).toBeVisible();
});

test("Close and plan next finishes the cycle once", async ({ page }) => {
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Carry", "");
  await scheduleGoal(page, "Carry");
  await endCurrentCycle(page);
  await openFocus(page);

  await page
    .locator('.wt-band[data-band="unfinished"]')
    .getByRole("button", { name: "Review cycle" })
    .click();
  const review = page.locator("#review-panel");
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Create follow-up…" }).click();
  await expect(
    review.getByRole("button", { name: "Create follow-up…" }),
  ).toHaveCount(0);
  await review.getByLabel("Cycle outcome").fill("Ship the remainder.");
  await review.locator("#review-plan-next").click();
  await expect(review).toBeHidden();
  await expect(page.locator("#focus-panel")).toBeHidden();
  await expect(page.locator(".wt-calendar-wrap")).toBeVisible();

  await openFocus(page);
  await expect(page.locator('.wt-band[data-band="unfinished"]')).toHaveCount(0);
});

async function waitForCycleApplied(page: Page, before: string): Promise<void> {
  await expect
    .poll(async () =>
      page.locator("#plan-detail").getAttribute("data-backlog-version"),
    )
    .not.toBe(before);
}

async function scheduleGoal(page: Page, title: string): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, title);
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Schedule cycle" }).click();
  const cycles = page
    .getByRole("listbox", { name: "Schedule cycle" })
    .getByRole("option");
  await cycles.nth(1).click();
  await expect(
    card.getByRole("button", { name: "Schedule cycle" }),
  ).not.toContainText("On tray");
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}

async function setDueLocal(
  page: Page,
  title: string,
  natural: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, title);
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Due" }).click();
  await card.getByLabel("Natural date").fill(natural);
  await card.getByLabel("Natural date").press("Enter");
  await expect(card.getByRole("button", { name: "Due" })).not.toContainText(
    "Add due date",
  );
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}

async function endCurrentCycle(page: Page): Promise<void> {
  await closeFocusForPlanning(page);
  await openTracks(page);
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  const row = panel.locator(".cycle-row").first();
  await row.getByLabel(/Cycle start/).fill(humanEndpoint(-10, "09:00"));
  await row.getByLabel(/Cycle end/).fill(humanEndpoint(-3, "23:59"));
  const before = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  expect(before).not.toBeNull();
  if (before === null) return;
  await row.getByRole("button", { name: "Apply interval" }).click();
  await waitForCycleApplied(page, before);
  await openTracks(page);
}

function humanEndpoint(dayOffset: number, clock: string): string {
  const instant = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(instant);
  const day = parts.find((part) => part.type === "day")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const year = parts.find((part) => part.type === "year")?.value;
  if (day === undefined || month === undefined || year === undefined) {
    return `${clock}`;
  }
  return `${day} ${month} ${year} · ${clock}`;
}

function naturalDate(dayOffset: number): string {
  const instant = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const month = months[instant.getMonth()];
  if (month === undefined) return String(instant.getFullYear());
  return `${String(instant.getDate())} ${month} ${String(instant.getFullYear())}`;
}
