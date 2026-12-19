import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { resetHarness } from "../helpers/harness.ts";

let invite = "";
const password = "long-enough-password";
const zone = "Europe/Berlin";

test.beforeEach(() => {
  test.skip(true, "Focus band CRUD deferred to a later web-client slice");
});

test.beforeEach(async ({ page, request }) => {
  invite = await resetHarness(request);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await deleteDatabase(page);
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("sets, unsets, and reloads a goal's parent", async ({ page, request }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Child", "First");
  await addGoal(page, "Parent", "Second");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "2",
  );
  const child = await articleWithTitle(page, "Child");
  const parent = await articleWithTitle(page, "Parent");
  const childId = await goalId(child);
  const parentId = await goalId(parent);
  await expect(parentSummary(child)).toBeHidden();
  await expect(
    child.getByRole("button", { name: "Unset parent" }),
  ).toBeHidden();

  await request.post("/__test/clear-log");
  await child.getByLabel("Parent goal").selectOption({ label: "Parent" });
  await child.getByRole("button", { name: "Set parent" }).click();
  await expect(parentSummary(child)).toBeVisible();
  await expect(parentSummary(child)).toHaveText("Parent: Parent");
  await expect(parentSummary(child)).toHaveAttribute("data-parent", parentId);
  await expect(requirementItems(parent)).toContainText("Child");
  await expect(parent).toHaveAttribute("data-blocked", "true");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "3",
  );
  const setWrites = await finishedCommands(request, "setParent");
  expect(setWrites).toHaveLength(1);
  const setWrite = setWrites[0];
  if (setWrite === undefined) throw new Error("missing setParent");
  expect(setWrite.status).toBe(200);
  expect(setWrite.requestVersion).toBe(2);
  expect(setWrite.child).toBe(childId);
  expect(setWrite.parent).toBe(parentId);
  expect(setWrite.idempotencyKey?.length).toBeGreaterThan(0);

  await request.post("/__test/clear-log");
  await child.getByRole("button", { name: "Unset parent" }).click();
  await expect(parentSummary(child)).toBeHidden();
  await expect(requirementItems(parent)).toContainText("Child");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "4",
  );
  const unsetWrites = await finishedCommands(request, "unsetParent");
  expect(unsetWrites).toHaveLength(1);
  const unsetWrite = unsetWrites[0];
  if (unsetWrite === undefined) throw new Error("missing unsetParent");
  expect(unsetWrite.status).toBe(200);
  expect(unsetWrite.requestVersion).toBe(3);
  expect(unsetWrite.idempotencyKey).not.toBe(setWrite.idempotencyKey);

  await child.getByLabel("Parent goal").selectOption({ label: "Parent" });
  await child.getByRole("button", { name: "Set parent" }).click();
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "5",
  );
  await request.post("/__test/clear-log");
  await page.reload();
  const reloaded = await articleWithTitle(page, "Child");
  await expect(parentSummary(reloaded)).toHaveText("Parent: Parent");
  await expect
    .poll(async () => matchingParentsRead(await readLog(request), 5))
    .toBe(true);
});

test("removing a requirement that carried a parent clears the parent paint", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Child", "First");
  await addGoal(page, "Parent", "Second");
  const child = await articleWithTitle(page, "Child");
  const parent = await articleWithTitle(page, "Parent");
  await child.getByLabel("Parent goal").selectOption({ label: "Parent" });
  await child.getByRole("button", { name: "Set parent" }).click();
  await expect(parentSummary(child)).toHaveText("Parent: Parent");
  await expect(requirementItems(parent)).toContainText("Child");

  await parent.getByRole("button", { name: "Remove requirement" }).click();
  await expect(requirementItems(parent)).toHaveCount(0);
  await expect(parentSummary(child)).toBeHidden();
  await expect(
    child.getByRole("button", { name: "Unset parent" }),
  ).toBeHidden();
});

test("setParent that would cycle is refused and the paint rolls back", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  const alpha = await articleWithTitle(page, "Alpha");
  const bravo = await articleWithTitle(page, "Bravo");
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(requirementItems(alpha)).toContainText("Bravo");

  await alpha.getByLabel("Parent goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Set parent" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "That dependency would form a cycle",
  );
  await expect(parentSummary(alpha)).toBeHidden();
  await expect(requirementItems(alpha)).toContainText("Bravo");
  await expect(requirementItems(bravo)).toHaveCount(0);
});

test("removing a goal clears parent links that touch it", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Child", "First");
  await addGoal(page, "Parent", "Second");
  const child = await articleWithTitle(page, "Child");
  const parent = await articleWithTitle(page, "Parent");
  await child.getByLabel("Parent goal").selectOption({ label: "Parent" });
  await child.getByRole("button", { name: "Set parent" }).click();
  await expect(parentSummary(child)).toHaveText("Parent: Parent");
  await expect(requirementItems(parent)).toContainText("Child");

  await parent.getByRole("button", { name: "Remove", exact: true }).click();
  const remaining = await articleWithTitle(page, "Child");
  await expect(parentSummary(remaining)).toBeHidden();
  await expect(requirementItems(remaining)).toHaveCount(0);
});

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.locator("#session-boot")).toBeHidden();
  const bootNotice = page.getByText("Loading…", { exact: true });
  await expect(bootNotice).toHaveCount(0);
}

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password").fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible({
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
  const toggle = page.locator("#focus-toggle");
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-pressed")) === "true")
    await toggle.click();
  await expect(page.locator("#plan-mode")).toHaveText("Plan");
  await expect(page.locator("#add-goal-fab")).toBeVisible();
}

async function openFocus(page: Page): Promise<void> {
  const toggle = page.locator("#focus-toggle");
  if ((await toggle.getAttribute("aria-pressed")) !== "true")
    await toggle.click();
  await expect(page.locator("#plan-mode")).toHaveText("Focus");
}

async function addGoal(
  page: Page,
  title: string,
  description: string,
): Promise<void> {
  await closeFocusForPlanning(page);
  await page.locator("#add-goal-fab").click();
  const firstGoal = page.locator("#first-goal-prompt");
  if (await firstGoal.isVisible()) {
    await firstGoal.getByLabel("Goal title").fill(title);
    await firstGoal.getByRole("button", { name: "Add goal" }).click();
    await expect(firstGoal).toBeHidden();
  } else {
    const modal = page.locator("#goal-edit-modal");
    await expect(modal).toBeVisible();
    await modal.getByLabel("Goal title").fill(title);
    if (description.length > 0) {
      await modal.getByRole("textbox", { name: "Goal description" }).click();
      await page.keyboard.type(description);
    }
    await modal.getByRole("button", { name: "Close" }).click();
    await expect(modal).toBeHidden();
  }
  await expect.poll(async () => titles(page)).toContain(title);
  await openFocus(page);
}

async function articleWithTitle(page: Page, title: string): Promise<Locator> {
  const articles = page.getByRole("article");
  await expect.poll(async () => titles(page)).toContain(title);
  const count = await articles.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = articles.nth(index);
    if ((await candidate.getByLabel("Title").inputValue()) === title) {
      const id = await candidate.getAttribute("data-goal");
      if (id === null) throw new Error(`missing goal id for ${title}`);
      return page.locator(`article[data-goal="${id}"]`);
    }
  }
  throw new Error(`missing goal ${title}`);
}

async function goalId(article: Locator): Promise<string> {
  const id = await article.getAttribute("data-goal");
  if (id === null) throw new Error("missing goal id");
  return id;
}

function parentSummary(article: Locator): Locator {
  return article.locator(".goal-parent");
}

function requirementItems(article: Locator): Locator {
  return article.locator(".goal-requirements").getByRole("listitem");
}

async function titles(page: Page): Promise<string[]> {
  return page
    .locator("#goal-list article.goal .goal-title")
    .evaluateAll((elements) =>
      elements.map((element) =>
        element instanceof HTMLInputElement ? element.value : "",
      ),
    );
}

async function deleteDatabase(page: Page): Promise<void> {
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

interface LogEntry {
  readonly command: string | null;
  readonly query: string | null;
  readonly requestVersion: number | null;
  readonly status: number | null;
  readonly finishedMs: number | null;
  readonly responseHasResult: boolean | null;
  readonly idempotencyKey: string | null;
  readonly blocker: string | null;
  readonly blocked: string | null;
  readonly child: string | null;
  readonly parent: string | null;
}

async function readLog(request: APIRequestContext): Promise<LogEntry[]> {
  const response = await request.get("/__test/log");
  const body: unknown = await response.json();
  if (!Array.isArray(body)) return [];
  const entries: LogEntry[] = [];
  for (const entry of body) {
    if (!isLogEntry(entry)) continue;
    entries.push(entry);
  }
  return entries;
}

function isLogEntry(value: unknown): value is LogEntry {
  if (typeof value !== "object" || value === null) return false;
  if (
    !("command" in value) ||
    !("query" in value) ||
    !("requestVersion" in value)
  )
    return false;
  if (
    !("status" in value) ||
    !("finishedMs" in value) ||
    !("responseHasResult" in value)
  )
    return false;
  if (
    !("idempotencyKey" in value) ||
    !("blocker" in value) ||
    !("blocked" in value) ||
    !("child" in value) ||
    !("parent" in value)
  )
    return false;
  return (
    nullableString(value.command) &&
    nullableString(value.query) &&
    nullableNumber(value.requestVersion) &&
    nullableNumber(value.status) &&
    nullableNumber(value.finishedMs) &&
    nullableBoolean(value.responseHasResult) &&
    nullableString(value.idempotencyKey) &&
    nullableString(value.blocker) &&
    nullableString(value.blocked) &&
    nullableString(value.child) &&
    nullableString(value.parent)
  );
}

function nullableString(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function nullableNumber(value: unknown): boolean {
  return value === null || typeof value === "number";
}

function nullableBoolean(value: unknown): boolean {
  return value === null || typeof value === "boolean";
}

async function finishedCommands(
  request: APIRequestContext,
  command: string,
): Promise<LogEntry[]> {
  return (await readLog(request)).filter(
    (entry) => entry.command === command && entry.finishedMs !== null,
  );
}

function matchingParentsRead(
  entries: readonly LogEntry[],
  version: number,
): boolean {
  return entries.some(
    (entry) =>
      entry.query === "parents" &&
      entry.requestVersion === version &&
      entry.responseHasResult === false &&
      entry.finishedMs !== null,
  );
}
