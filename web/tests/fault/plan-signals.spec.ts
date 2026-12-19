import { expect, type Page, test } from "@playwright/test";
import {
  addGoal,
  closeFocusForPlanning,
  createPlan,
  deleteDatabase,
  openGoalEdit,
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
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await page.locator("#add-track").click();
  await expect(page.locator("#board-empty")).toBeHidden();
  await waitForBacklogSettled(page);
  await addGoal(page, "Overdue goal", "");
  await addGoal(page, "Tray parent", "");
  await addGoal(page, "Tray child", "");
  await scheduleGoal(page, "Overdue goal");
  await setDueLocal(page, "Overdue goal", naturalDate(-4));
  await setParent(page, "Tray child", "Tray parent");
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
    .poll(async () => {
      const raw = await board.getAttribute("data-tray-components");
      return raw === null
        ? 0
        : raw.split(",").filter((id) => id.length > 0).length;
    })
    .toBeGreaterThan(0);

  const canvas = board.locator("canvas.plan-board-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  await canvas.click({
    position: { x: box.width / 2, y: box.height - 8 },
  });
  await expect
    .poll(async () => board.getAttribute("data-tray-collapsed"))
    .toBe("false");
});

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
