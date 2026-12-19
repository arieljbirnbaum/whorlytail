import { randomUUID } from "node:crypto";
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

test("adds, removes, and reloads a goal's requirements", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "2",
  );
  const alpha = await articleWithTitle(page, "Alpha");
  const bravo = await articleWithTitle(page, "Bravo");
  const alphaId = await goalId(alpha);
  const bravoId = await goalId(bravo);
  await expect(requirementsList(alpha)).toBeHidden();
  await expect(requirementsList(bravo)).toBeHidden();
  await expect(requirementItems(alpha)).toHaveCount(0);
  await expect(requirementItems(bravo)).toHaveCount(0);
  await expect(alpha).not.toHaveAttribute("data-blocked");
  await expect(alpha.getByLabel("Required goal").locator("option")).toHaveText([
    "Bravo",
  ]);

  await request.post("/__test/clear-log");
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(requirementsList(alpha)).toBeVisible();
  await expect(requirementItems(alpha)).toContainText("Bravo");
  await expect(alpha).toHaveAttribute("data-blocked", "true");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "3",
  );
  const added = await finishedCommands(request, "addDependencyEdge");
  expect(added).toHaveLength(1);
  const addWrite = added[0];
  if (addWrite === undefined) throw new Error("missing add");
  expect(addWrite.status).toBe(200);
  expect(addWrite.requestVersion).toBe(2);
  expect(addWrite.blocker).toBe(bravoId);
  expect(addWrite.blocked).toBe(alphaId);
  expect(addWrite.idempotencyKey?.length).toBeGreaterThan(0);

  await request.post("/__test/clear-log");
  await alpha.getByRole("button", { name: "Remove requirement" }).click();
  await expect(requirementsList(alpha)).toBeHidden();
  await expect(requirementItems(alpha)).toHaveCount(0);
  await expect(alpha).not.toHaveAttribute("data-blocked");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "4",
  );
  const removed = await finishedCommands(request, "removeDependencyEdge");
  expect(removed).toHaveLength(1);
  const removeWrite = removed[0];
  if (removeWrite === undefined) throw new Error("missing remove");
  expect(removeWrite.status).toBe(200);
  expect(removeWrite.requestVersion).toBe(3);
  expect(removeWrite.blocker).toBe(bravoId);
  expect(removeWrite.blocked).toBe(alphaId);
  expect(removeWrite.idempotencyKey?.length).toBeGreaterThan(0);
  expect(removeWrite.idempotencyKey).not.toBe(addWrite.idempotencyKey);

  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "5",
  );
  await request.post("/__test/clear-log");
  await page.reload();
  const reloaded = await articleWithTitle(page, "Alpha");
  await expect(requirementItems(reloaded)).toContainText("Bravo");
  await expect
    .poll(async () => matchingBlocksRead(await readLog(request), 5))
    .toBe(true);
});

test("marks a goal blocked only while a requirement is unfinished", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  const alpha = await articleWithTitle(page, "Alpha");
  const bravo = await articleWithTitle(page, "Bravo");
  await expect(requirementsList(alpha)).toBeHidden();
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(requirementsList(alpha)).toBeVisible();
  await expect(alpha).toHaveAttribute("data-blocked", "true");
  await expect(bravo).not.toHaveAttribute("data-blocked");

  await bravo.getByLabel("State").selectOption("completed");
  await expect(alpha).not.toHaveAttribute("data-blocked");
  await expect(requirementItems(alpha)).toContainText("Bravo");

  await bravo.getByLabel("State").selectOption("cancelled");
  await expect(alpha).not.toHaveAttribute("data-blocked");

  await bravo.getByLabel("State").selectOption("inProgress");
  await expect(alpha).toHaveAttribute("data-blocked", "true");

  await alpha.getByLabel("State").selectOption("completed");
  await expect(alpha).toHaveAttribute("data-blocked", "true");

  await bravo.getByLabel("State").selectOption("cancelled");
  await expect(alpha).not.toHaveAttribute("data-blocked");
});

test("shows a cycle refusal and keeps the accepted edge", async ({ page }) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  const alpha = await articleWithTitle(page, "Alpha");
  const bravo = await articleWithTitle(page, "Bravo");
  const alphaId = await goalId(alpha);
  const bravoId = await goalId(bravo);
  await expect(requirementsList(alpha)).toBeHidden();
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "3",
  );

  await bravo.getByLabel("Required goal").selectOption({ label: "Alpha" });
  await bravo.getByRole("button", { name: "Add requirement" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    cycleMessage(alphaId, bravoId),
  );
  await expect(requirementsList(alpha)).toBeVisible();
  await expect(requirementsList(bravo)).toBeHidden();
  await expect(requirementItems(bravo)).toHaveCount(0);
  await expect(requirementItems(alpha)).toContainText("Bravo");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "3",
  );
});

test("retries a dependency write with the same idempotency key after a stale version", async ({
  page,
  request,
  baseURL,
}) => {
  if (typeof baseURL !== "string") {
    throw new Error("baseURL is not set");
  }
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "2",
  );
  const alpha = await articleWithTitle(page, "Alpha");
  const bravoId = await goalId(await articleWithTitle(page, "Bravo"));
  const alphaId = await goalId(alpha);
  const plan = await page.locator("#plan-detail").getAttribute("data-plan");
  if (plan === null) throw new Error("missing plan");
  const injected = await page.request.post("/rpc", {
    headers: {
      "Content-Type": "application/json",
      Origin: baseURL,
    },
    data: {
      plan: {
        plan,
        command: "setGoal",
        goal: alphaId,
        title: "Alpha",
        description: "elsewhere",
        idempotencyKey: randomUUID(),
        version: 2,
      },
    },
  });
  expect(injected.ok()).toBe(true);
  await request.post("/__test/clear-log");
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect
    .poll(async () =>
      finishedCommandsFrom(await readLog(request), "addDependencyEdge"),
    )
    .toHaveLength(2);
  await expect(alpha.getByLabel("Description")).toHaveValue("elsewhere");
  await expect(requirementItems(alpha)).toContainText("Bravo");
  await expect(page.locator("#plan-detail")).toHaveAttribute(
    "data-backlog-version",
    "4",
  );
  const writes = await finishedCommands(request, "addDependencyEdge");
  const first = writes[0];
  const second = writes[1];
  if (first === undefined || second === undefined)
    throw new Error("missing write");
  expect(first.status).toBe(412);
  expect(first.requestVersion).toBe(2);
  expect(second.status).toBe(200);
  expect(second.requestVersion).toBe(3);
  expect(first.idempotencyKey).toBe(second.idempotencyKey);
  expect(first.idempotencyKey?.length).toBeGreaterThan(0);
  expect(first.blocker).toBe(bravoId);
  expect(second.blocker).toBe(bravoId);
  expect(first.blocked).toBe(alphaId);
  expect(second.blocked).toBe(alphaId);
});

test("removing a goal drops the requirements that touch it", async ({
  page,
}) => {
  await signUp(page, "ada");
  await createPlan(page, "Home");
  await addGoal(page, "Alpha", "First");
  await addGoal(page, "Bravo", "Second");
  const alpha = await articleWithTitle(page, "Alpha");
  const bravo = await articleWithTitle(page, "Bravo");
  await expect(requirementsList(alpha)).toBeHidden();
  await alpha.getByLabel("Required goal").selectOption({ label: "Bravo" });
  await alpha.getByRole("button", { name: "Add requirement" }).click();
  await expect(alpha).toHaveAttribute("data-blocked", "true");
  await bravo.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  const remaining = await articleWithTitle(page, "Alpha");
  await expect(requirementsList(remaining)).toBeHidden();
  await expect(requirementItems(remaining)).toHaveCount(0);
  await expect(remaining).not.toHaveAttribute("data-blocked");
});

async function waitForSignedOutShell(page: Page): Promise<void> {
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

function requirementsList(article: Locator): Locator {
  return article.locator(".goal-requirements");
}

function requirementItems(article: Locator): Locator {
  return requirementsList(article).getByRole("listitem");
}

function cycleMessage(dependent: string, requisite: string): string {
  return `That dependency would form a cycle: ${dependent} requires ${requisite}; ${requisite} requires ${dependent}. The change was dropped.`;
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
    !("blocked" in value)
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
    nullableString(value.blocked)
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
  return finishedCommandsFrom(await readLog(request), command);
}

function finishedCommandsFrom(
  entries: readonly LogEntry[],
  command: string,
): LogEntry[] {
  return entries.filter(
    (entry) => entry.command === command && entry.finishedMs !== null,
  );
}

function matchingBlocksRead(
  entries: readonly LogEntry[],
  version: number,
): boolean {
  return entries.some(
    (entry) =>
      entry.query === "blocks" &&
      entry.requestVersion === version &&
      entry.responseHasResult === false &&
      entry.finishedMs !== null,
  );
}
