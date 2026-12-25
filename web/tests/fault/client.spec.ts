import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  deleteDatabase,
  markTrigger,
  resetHarness,
  waitForSignedOutShell,
} from "../helpers/harness.ts";

const password = "long-enough-password";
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

test("shows session, rate-limit, busy, and origin errors", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await expect
    .poll(async () => {
      const entries = await readLog(request);
      return entries.some(
        (entry) => entry.query === "listPlans" && entry.finishedMs !== null,
      );
    })
    .toBe(true);
  await request.post("/__test/arm", { data: { fault: "sessionExpired" } });
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText(
    "Your session has ended. Sign in again.",
  );
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await expect(page.locator("#workspace")).toBeHidden();
  await expect(page.locator(".wt-calendar")).toBeHidden();
  expect(await storedUsername(page, "ada")).toBeNull();

  await request.post("/__test/arm", { data: { fault: "rateLimited" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "Too many attempts. Try again in 12 seconds.",
  );

  await request.post("/__test/arm", { data: { fault: "serverBusy" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "The server is busy. Try again in 1 second.",
  );

  await request.post("/__test/arm", { data: { fault: "originNotAllowed" } });
  await logIn(page, "ada", password);
  await expect(page.getByRole("alert")).toHaveText(
    "This page is not allowed to call the server from here.",
  );
  await expect(markTrigger(page)).toHaveCount(0);
});

test("keeps the signed-out shell hidden until a delayed boot query finishes", async ({
  page,
  request,
}) => {
  const delayed = await request.post("/__test/settings", {
    data: { writeDelayMs: 0, queryDelayMs: 2500 },
  });
  expect(delayed.ok()).toBe(true);
  await page.goto("/app/");
  await expect(page.locator("#session-boot")).toBeVisible();
  await expect(page.locator("#session-boot")).toContainText(
    "Loading Whorlytail…",
  );
  await expect(page.locator("#notice")).toBeHidden();
  await expect(page.getByRole("form", { name: "Log in" })).toBeHidden();
  await expect(page.getByRole("tab", { name: "Sign up" })).toBeHidden();
  await waitForSignedOutShell(page);
  await expect(page.locator("#session-boot")).toBeHidden();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
});

async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible();
}

async function logIn(
  page: Page,
  username: string,
  secret: string,
): Promise<void> {
  const form = page.getByRole("form", { name: "Log in" });
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill(secret);
  await form.getByRole("button", { name: "Log in" }).click();
}

async function storedUsername(
  page: Page,
  username: string,
): Promise<string | null> {
  const prefix = `whorlytail:whorlytail.test:${username}:`;
  return page.evaluate(
    async ({ databasePrefix, expected }) => {
      const databases = await indexedDB.databases();
      const name = databases
        .map((info) => info.name)
        .find((candidate) => candidate?.startsWith(databasePrefix));
      if (name === undefined) return null;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => {
          const error = opening.error;
          reject(error === null ? new Error("open failed") : error);
        };
      });
      try {
        if (!db.objectStoreNames.contains("meta")) return null;
        const stored = await new Promise<unknown>((resolve, reject) => {
          const request = db
            .transaction("meta")
            .objectStore("meta")
            .get("account");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => {
            const error = request.error;
            reject(error === null ? new Error("read failed") : error);
          };
        });
        if (stored === undefined) return null;
        return expected;
      } finally {
        db.close();
      }
    },
    { databasePrefix: prefix, expected: username },
  );
}

interface LogEntry {
  readonly command: string | null;
  readonly query: string | null;
  readonly requestVersion: number | null;
  readonly arrivedMs: number;
  readonly finishedMs: number | null;
  readonly responseHasResult: boolean | null;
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
  return "arrivedMs" in value && "command" in value && "query" in value;
}
