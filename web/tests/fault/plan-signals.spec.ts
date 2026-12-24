import { expect, type Page, test } from "@playwright/test";
import {
  addFirstTrack,
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  ensureBacklogOpen,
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

test("Plan surfaces due strain, unfinished business, and tray components", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await addFirstTrack(page);
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Overdue goal", "");
  await addGoal(page, "Tray parent", "");
  await addGoal(page, "Tray child", "");
  await addGoal(page, "Second parent", "");
  await addGoal(page, "Second child", "");
  await addGoal(page, "Blocker goal", "");
  await addGoal(page, "Blocked goal", "");
  await addGoal(page, "Spare one", "");
  await addGoal(page, "Spare two", "");
  await addGoal(page, "Spare three", "");
  await addGoal(page, "Spare four", "");
  await addGoal(page, "Spare five", "");
  await addGoal(page, "Spare six", "");
  await addGoal(page, "Spare seven", "");
  await addGoal(page, "Spare eight", "");
  await scheduleGoal(page, "Overdue goal", "later");
  await setDueLocal(page, "Overdue goal", naturalDate(-4));
  await setParent(page, "Tray child", "Tray parent");
  await setParent(page, "Second child", "Second parent");
  await shiftCurrentCycleToPastAndAddCurrent(page);
  await scheduleGoal(page, "Blocker goal", "later");
  await scheduleGoal(page, "Blocked goal", "earlier");
  await setBlockedBy(page, "Blocked goal", "Blocker goal");
  await closeFocusForPlanning(page);

  const board = page.locator("#plan-board");
  await expect(board).toHaveAttribute("data-mode", "calendar");
  await expect(board).toHaveAttribute("data-plan-id", /.+/);
  await expect
    .poll(async () => board.getAttribute("data-due-anchors"))
    .toBe("1");
  await expect
    .poll(async () => board.getAttribute("data-due-strain"))
    .toBe("1");
  await expect
    .poll(async () => Number(await board.getAttribute("data-ub-trackers")))
    .toBeGreaterThan(0);
  await expect
    .poll(async () => board.getAttribute("data-tension-edges"))
    .toBe("1");
  await expect
    .poll(async () => {
      const raw = await board.getAttribute("data-tray-components");
      return raw === null
        ? 0
        : raw.split(",").filter((id) => id.length > 0).length;
    })
    .toBeGreaterThan(1);

  await expect(page.locator("#backlog-tray")).toBeVisible();
  await expect(page.locator(".scene-frame")).toHaveAttribute(
    "data-tray-dock",
    "right",
  );
  await expect(page.locator("#backlog-tray .wt-goal")).toHaveCount(12);
  await page.locator("#tray-search-toggle").click();
  await page.locator("#tray-search-input").fill("Tray");
  await expect(
    page.locator("#backlog-tray .wt-goal[data-matched='true']"),
  ).not.toHaveCount(0);

  await page.setViewportSize({ width: 420, height: 820 });
  await closeFocusForPlanning(page);
  await ensureBacklogOpen(page);
  await expect(page.locator("#backlog-tray")).toBeVisible();
  const trayBody = page.locator("#backlog-tray .wt-tray-body");
  await trayBody.evaluate((node) => {
    node.scrollTop = 40;
  });
  await expect
    .poll(async () => trayBody.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0);
});

async function waitForCycleApplied(page: Page, before: string): Promise<void> {
  await expect
    .poll(async () =>
      page.locator("#plan-detail").getAttribute("data-backlog-version"),
    )
    .not.toBe(before);
}

async function shiftCurrentCycleToPastAndAddCurrent(page: Page): Promise<void> {
  await closeFocusForPlanning(page);
  await openTracks(page);
  const panel = page.locator("#tracks-panel");
  await expect(panel).toBeVisible();
  const row = panel.locator(".cycle-row").first();
  await row.getByLabel(/Cycle start/).fill(humanEndpoint(-10, "09:00"));
  await row.getByLabel(/Cycle end/).fill(humanEndpoint(-3, "23:59"));
  const beforeShift = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  expect(beforeShift).not.toBeNull();
  if (beforeShift === null) return;
  await row.getByLabel(/Cycle end/).blur();
  await waitForCycleApplied(page, beforeShift);
  const beforeAdd = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  expect(beforeAdd).not.toBeNull();
  if (beforeAdd === null) return;
  await panel.getByRole("button", { name: "Add cycle" }).click();
  await waitForCycleApplied(page, beforeAdd);
  await expect(panel.locator(".cycle-row")).toHaveCount(2);
  await page
    .locator("#tracks-panel")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(panel).toBeHidden();
}

async function scheduleGoal(
  page: Page,
  title: string,
  cycle: "earlier" | "later",
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, title);
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Schedule cycle" }).click();
  const cycles = page
    .getByRole("listbox", { name: "Schedule cycle" })
    .getByRole("option");
  await expect(cycles.nth(1)).toBeVisible();
  const labels = (await cycles.allTextContents()).map((label) => label.trim());
  const dated = labels
    .map((label, index) => ({ label, index, start: cycleLabelStart(label) }))
    .filter((row) => row.start !== null);
  expect(dated.length).toBeGreaterThan(0);
  dated.sort((left, right) => {
    const leftStart = left.start;
    const rightStart = right.start;
    if (leftStart === null || rightStart === null) return 0;
    return leftStart - rightStart;
  });
  const picked = cycle === "earlier" ? dated[0] : dated[dated.length - 1];
  expect(picked).toBeDefined();
  if (picked === undefined) return;
  await cycles.nth(picked.index).click();
  await expect(
    card.getByRole("button", { name: "Schedule cycle" }),
  ).not.toContainText("On tray");
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}

function cycleLabelStart(label: string): number | null {
  const match = /^(\d{1,2}) ([A-Z][a-z]{2})/.exec(label);
  if (match === null) return null;
  const dayText = match[1];
  const monthText = match[2];
  if (dayText === undefined || monthText === undefined) return null;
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
  const month = months.indexOf(monthText);
  if (month < 0) return null;
  return month * 32 + Number(dayText);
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

async function setParent(
  page: Page,
  childTitle: string,
  parentTitle: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, childTitle);
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Parent goal" }).click();
  await card
    .getByRole("listbox", { name: "Choose parent" })
    .getByRole("option", { name: parentTitle })
    .click();
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
}

async function setBlockedBy(
  page: Page,
  blockedTitle: string,
  blockerTitle: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await openGoalEdit(page, blockedTitle);
  const card = page.locator("#goal-edit-modal");
  await card.getByRole("button", { name: "Add blocker" }).click();
  await page
    .getByRole("listbox", { name: "Add blocker" })
    .getByRole("option", { name: blockerTitle })
    .click();
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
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
    return clock;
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
