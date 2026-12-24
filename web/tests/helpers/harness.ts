import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { z } from "zod";

const resetBodySchema = z.object({
  invite: z.string().min(1),
});

const mailMessageSchema = z.object({
  kind: z.string(),
  token: z.string(),
});
const mailSchema = z.array(mailMessageSchema);

export async function resetHarness(
  request: APIRequestContext,
): Promise<string> {
  const reset = await request.post("/__test/reset");
  expect(reset.ok()).toBe(true);
  return resetBodySchema.parse(await reset.json()).invite;
}

export async function readHarnessMail(
  request: APIRequestContext,
): Promise<ReadonlyArray<z.infer<typeof mailMessageSchema>>> {
  const response = await request.get("/__test/mail");
  expect(response.ok()).toBe(true);
  return mailSchema.parse(await response.json());
}

export async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator("#session-boot")).toBeHidden();
  const bootNotice = page.getByText("Loading…", { exact: true });
  await expect(bootNotice).toHaveCount(0);
}

export async function deleteDatabase(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    for (const info of databases) {
      const name = info.name;
      if (name === undefined || !name.startsWith("whorlytail:")) continue;
      await new Promise<void>((resolve, reject) => {
        const deleting = indexedDB.deleteDatabase(name);
        deleting.onsuccess = () => resolve();
        deleting.onerror = () => {
          const error = deleting.error;
          reject(error === null ? new Error("delete failed") : error);
        };
        deleting.onblocked = () => reject(new Error("delete blocked"));
      });
    }
  });
}

export async function signUp(
  page: Page,
  invite: string,
  username: string,
  password: string,
  zone: string,
): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await waitForWorkspace(page);
}

export function markTrigger(page: Page) {
  return page.getByRole("button", { name: "App menu" });
}

export function plansTrigger(page: Page) {
  return page.getByRole("button", { name: "Plans", exact: true });
}

export function calendarSurface(page: Page) {
  return page.getByRole("button", { name: "Calendar", exact: true });
}

export function focusSurface(page: Page) {
  return page.getByRole("button", { name: "Focus", exact: true });
}

export function undoButton(page: Page) {
  return page.locator(".wt-topbar").getByRole("button", { name: "Undo" });
}

export function redoButton(page: Page) {
  return page.locator(".wt-topbar").getByRole("button", { name: "Redo" });
}

export function toastUndo(page: Page) {
  return page.locator(".wt-toast").getByRole("button", { name: "Undo" });
}

export function retryLoad(page: Page) {
  return page.getByRole("button", { name: "Retry now" });
}

export async function waitForWorkspace(page: Page): Promise<void> {
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
}

export async function openMarkMenu(page: Page): Promise<void> {
  const menu = page.locator("#mark-menu");
  if (await menu.isVisible()) return;
  await markTrigger(page).click();
  await expect(menu).toBeVisible();
}

export async function openSettings(page: Page): Promise<void> {
  await openMarkMenu(page);
  await page.locator("#show-settings").click();
  await expect(page.locator("#settings-panel")).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  const settingsSignOut = page
    .locator("#settings-panel")
    .getByRole("button", { name: "Sign out" });
  if (await settingsSignOut.isVisible()) {
    await settingsSignOut.click();
  } else {
    await openMarkMenu(page);
    await page.locator("#logout").click();
  }
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
}

export async function openPlansMenu(page: Page): Promise<void> {
  const panel = page.locator("#plans-menu-panel");
  if (await panel.isVisible()) return;
  await plansTrigger(page).click();
  await expect(panel).toBeVisible();
}

export async function openTracks(page: Page): Promise<void> {
  await openPlansMenu(page);
  await page.locator("#show-tracks").click();
  await expect(page.locator("#tracks-panel")).toBeVisible();
}

export async function addFirstTrack(page: Page): Promise<void> {
  await closeFocusForPlanning(page);
  await openTracks(page);
  const panel = page.locator("#tracks-panel");
  if ((await panel.locator(".tracks-row").count()) === 0) {
    await panel.locator("#tracks-add-track").click();
    await expect(panel.locator(".tracks-row")).toHaveCount(1);
  }
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
}

export async function openNamedPlan(page: Page, name: string): Promise<void> {
  if (await page.locator("#plan-detail").isVisible()) return;
  await openPlansMenu(page);
  await page.locator("#plans-menu-panel").getByRole("button", { name }).click();
  await expect(page.locator("#plan-detail")).toBeVisible();
}

export async function logIn(
  page: Page,
  username: string,
  secret: string,
): Promise<void> {
  const form = page.getByRole("form", { name: "Log in" });
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(secret);
  await form.getByRole("button", { name: "Log in" }).click();
}

export async function ensureBacklogOpen(page: Page): Promise<void> {
  const fab = page.locator("#add-goal-fab");
  if (await fab.isVisible()) return;
  const mobile = await page.evaluate(
    () => window.matchMedia("(max-width: 767px)").matches,
  );
  if (mobile) {
    const handle = page.locator("#tray-drawer-handle");
    await expect(handle).toBeVisible();
    if (await fab.isVisible()) return;
    await handle.click();
  }
  await expect(fab).toBeVisible();
}

export async function closeMobileBacklog(page: Page): Promise<void> {
  const handle = page.locator("#tray-drawer-handle");
  if (!(await handle.isVisible())) return;
  const tray = page.locator("#backlog-tray");
  if (await tray.isVisible()) await handle.click();
  await expect(tray).toBeHidden();
}

export async function chooseAddGoalFromFab(page: Page): Promise<void> {
  await ensureBacklogOpen(page);
  await page.locator("#add-goal-fab").click();
  const item = page.getByRole("menuitem", { name: "Add standalone goal" });
  await expect(item).toBeVisible();
  await item.click();
}

export async function clickCycleBody(page: Page): Promise<void> {
  const board = page.locator("#plan-board");
  const canvas = page.locator("canvas.plan-board-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const occupantX = await board.getAttribute("data-occupant-x");
  const occupantY = await board.getAttribute("data-occupant-y");
  if (
    occupantX !== null &&
    occupantX.length > 0 &&
    occupantY !== null &&
    occupantY.length > 0
  ) {
    await page.mouse.click(
      box.x + Number(occupantX),
      box.y + Number(occupantY) - 22,
    );
    return;
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 28);
}

export async function dragTrayGoalToCanvasCenter(
  page: Page,
  title: string,
): Promise<void> {
  await ensureBacklogOpen(page);
  const goal = page
    .locator("#backlog-tray .wt-goal")
    .filter({ hasText: title });
  await expect(goal).toBeVisible();
  const canvas = page.locator("canvas.plan-board-canvas");
  const goalBox = await goal.boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(goalBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  if (goalBox === null || canvasBox === null) return;
  await page.mouse.move(
    goalBox.x + goalBox.width / 2,
    goalBox.y + goalBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    canvasBox.x + canvasBox.width / 2,
    canvasBox.y + canvasBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
}

export async function closeFocusForPlanning(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) === "true")
    await calendarSurface(page).dispatchEvent("click");
  await expect(calendarSurface(page)).toHaveAttribute("aria-pressed", "true");
}

export async function openFocus(page: Page): Promise<void> {
  const focus = focusSurface(page);
  await expect(focus).toBeVisible();
  if ((await focus.getAttribute("aria-pressed")) !== "true")
    await focus.dispatchEvent("click");
  await expect(focus).toHaveAttribute("aria-pressed", "true");
}

export async function createPlan(page: Page, name: string): Promise<void> {
  const form = page.getByRole("form", { name: "Create plan" });
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Create plan" }).click();
  await closeFocusForPlanning(page);
}

export async function addGoal(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  const before = raw === null ? 0 : Number(raw);
  await captureNewGoalFromFab(page, title, description);
  await expect
    .poll(async () => {
      const next = await page
        .locator("#plan-detail")
        .getAttribute("data-backlog-version");
      return next === null ? 0 : Number(next);
    })
    .toBeGreaterThan(before);
  await closeMobileBacklog(page);
}

export async function captureNewGoalFromFab(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  await chooseAddGoalFromFab(page);
  const modal = page.locator("#goal-edit-modal");
  await expect(modal).toBeVisible();
  await modal.getByLabel("Goal title").fill(title);
  if (description.length > 0) {
    await modal.getByRole("textbox", { name: "Goal description" }).click();
    await page.keyboard.type(description);
  }
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
  await writeGoalDescription(page, title, description);
  await waitForGoalDescription(page, title, description);
}

async function writeGoalDescription(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  if (description.length === 0) return;
  await expect.poll(async () => goalTitlePresent(page, title)).toBe(true);
  await openGoalEdit(page, title);
  const modal = page.locator("#goal-edit-modal");
  const body = modal.getByRole("textbox", { name: "Goal description" });
  await body.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(description);
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toBeHidden();
}

async function waitForGoalDescription(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  if (description.length === 0) return;
  await expect
    .poll(async () => {
      const listed = await queryGoals(page);
      const row = listed.find((goal) => goal.title === title);
      return row === undefined ? null : row.description;
    })
    .toBe(description);
}

export async function readBacklogVersion(page: Page): Promise<number> {
  const raw = await page
    .locator("#plan-detail")
    .getAttribute("data-backlog-version");
  return raw === null ? 0 : Number(raw);
}

export async function waitForBacklogSettled(page: Page): Promise<number> {
  let previous = -1;
  let stableHits = 0;
  await expect
    .poll(async () => {
      const current = await readBacklogVersion(page);
      if (current === previous) stableHits += 1;
      else {
        previous = current;
        stableHits = 0;
      }
      return stableHits;
    })
    .toBeGreaterThanOrEqual(3);
  return previous;
}

async function goalTitlePresent(page: Page, title: string): Promise<boolean> {
  return page.evaluate((wantedTitle) => {
    const root = document.querySelector("#app-root");
    if (root === null) return false;
    const app = Reflect.get(root, "__vue_app__");
    if (app === null || typeof app !== "object") return false;
    const context = Reflect.get(app, "_context");
    if (context === null || typeof context !== "object") return false;
    const provides = Reflect.get(context, "provides");
    if (provides === null || typeof provides !== "object") return false;
    for (const key of Reflect.ownKeys(provides)) {
      const value: unknown = Reflect.get(provides, key);
      if (value === null || typeof value !== "object") continue;
      if (!("goals" in value)) continue;
      const goalsRef = Reflect.get(value, "goals");
      if (goalsRef === null || typeof goalsRef !== "object") continue;
      const goals = Reflect.get(goalsRef, "value");
      if (!(goals instanceof Map)) continue;
      for (const record of goals.values()) {
        if (record === null || typeof record !== "object") continue;
        if (Reflect.get(record, "title") === wantedTitle) return true;
      }
    }
    return false;
  }, title);
}

export async function openGoalEdit(page: Page, title: string): Promise<void> {
  const opened = await page.evaluate((wantedTitle) => {
    const root = document.querySelector("#app-root");
    if (root === null) return false;
    const app = Reflect.get(root, "__vue_app__");
    if (app === null || typeof app !== "object") return false;
    const context = Reflect.get(app, "_context");
    if (context === null || typeof context !== "object") return false;
    const provides = Reflect.get(context, "provides");
    if (provides === null || typeof provides !== "object") return false;
    for (const key of Reflect.ownKeys(provides)) {
      const value: unknown = Reflect.get(provides, key);
      if (value === null || typeof value !== "object") continue;
      if (!("openGoalEdit" in value) || !("goals" in value)) continue;
      const openGoalEditFn = Reflect.get(value, "openGoalEdit");
      const goalsRef = Reflect.get(value, "goals");
      if (typeof openGoalEditFn !== "function") continue;
      if (goalsRef === null || typeof goalsRef !== "object") continue;
      const goals = Reflect.get(goalsRef, "value");
      if (!(goals instanceof Map)) continue;
      for (const [goalId, record] of goals) {
        if (typeof goalId !== "string") continue;
        if (record === null || typeof record !== "object") continue;
        const recordTitle = Reflect.get(record, "title");
        if (recordTitle !== wantedTitle) continue;
        openGoalEditFn(goalId);
        return true;
      }
    }
    return false;
  }, title);
  expect(opened).toBe(true);
  await expect(page.locator("#goal-edit-modal")).toBeVisible();
}

type ListedGoal = {
  readonly goal: string;
  readonly title: string;
  readonly description: string;
};

export async function queryGoals(page: Page): Promise<readonly ListedGoal[]> {
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  if (plan === null) return [];
  const body: unknown = await page.evaluate(async (planId) => {
    const response = await fetch("/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ plan: { plan: planId, query: "goals" } }),
    });
    return response.json();
  }, plan);
  if (
    body === null ||
    typeof body !== "object" ||
    !("result" in body) ||
    !Array.isArray(body.result)
  )
    return [];
  const rows: ListedGoal[] = [];
  for (const entry of body.result) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      !("goal" in entry) ||
      !("title" in entry) ||
      !("description" in entry) ||
      typeof entry.goal !== "string" ||
      typeof entry.title !== "string" ||
      typeof entry.description !== "string"
    )
      continue;
    rows.push({
      goal: entry.goal,
      title: entry.title,
      description: entry.description,
    });
  }
  return rows;
}
