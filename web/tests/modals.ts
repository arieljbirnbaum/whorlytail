import { expect, type Locator, type Page } from "@playwright/test";

export const modal = (page: Page): Locator => page.locator(".wt-modal");
export const popover = (page: Page, name: string): Locator =>
  page.locator(".wt-popover").and(page.getByRole("dialog", { name }));
export const undoToast = (page: Page): Locator =>
  page.locator(".wt-undo-toast");
export const confirmation = (page: Page): Locator =>
  page.getByRole("alertdialog");

export async function openGoal(page: Page, goal: string): Promise<Locator> {
  const row = page.locator(`.wt-tray [data-goal="${goal}"]`);
  await row.locator(".wt-goal-body").click();
  await page.getByRole("button", { name: "Goal details" }).click();
  await expect(
    modal(page).getByRole("region", { name: "Subgoals", exact: true }),
  ).toBeVisible();
  return modal(page);
}

export async function openCycle(page: Page, cycle: string): Promise<Locator> {
  const card = page.locator(`[data-cycle-card="${cycle}"]`);
  await expect(card).toBeVisible();
  await card.locator(".wt-cycle-open").click();
  await expect(
    modal(page).getByRole("region", { name: "Goals", exact: true }),
  ).toBeVisible();
  return modal(page);
}

export async function openPlansMenu(page: Page): Promise<Locator> {
  await page.locator(".wt-plans-trigger").click();
  const menu = page.locator(".wt-plans-menu");
  await expect(menu).toBeVisible();
  return menu;
}

export async function openPlan(page: Page, name: string): Promise<Locator> {
  const menu = await openPlansMenu(page);
  await menu.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
  await expect(
    modal(page).getByRole("region", { name: "Tracks", exact: true }),
  ).toBeVisible();
  return modal(page);
}

export async function choose(
  page: Page,
  trigger: Locator,
  menu: string,
  option: string,
): Promise<void> {
  await trigger.click();
  const list = popover(page, menu);
  await list.getByRole("button", { name: option, exact: true }).click();
  await expect(list).toHaveCount(0);
}

export async function fillAndSave(field: Locator, text: string): Promise<void> {
  await field.fill(text);
  await field.blur();
  await expect(field).toHaveValue(text);
}

export async function pickDay(
  page: Page,
  picker: Locator,
  year: number,
  month: string,
  day: number,
): Promise<void> {
  const yearButton = picker.getByRole("button", { name: "Year", exact: true });
  if ((await yearButton.textContent()) !== String(year)) {
    await choose(page, yearButton, "Year", String(year));
  }
  const monthButton = picker.getByRole("button", {
    name: "Month",
    exact: true,
  });
  await choose(
    page,
    monthButton,
    "Month",
    month === "September" ? "Sept" : month.slice(0, 3),
  );
  await picker
    .getByRole("button", {
      name: `${String(day)} ${month} ${String(year)}`,
      exact: true,
    })
    .click();
}

export async function setTime(
  picker: Locator,
  hour: number,
  minute: number,
): Promise<void> {
  for (const [name, value] of [
    ["Hour", hour],
    ["Minute", minute],
  ] satisfies readonly (readonly [string, number])[]) {
    const field = picker.getByRole("spinbutton", { name });
    await field.fill(String(value));
    await field.press("Enter");
    await expect(field).toHaveAttribute("aria-valuenow", String(value));
  }
}

export async function closeModal(page: Page): Promise<void> {
  await modal(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(modal(page)).toHaveCount(0);
}
