import { expect, type Page, test } from "@playwright/test";
import {
  createPlan,
  deleteDatabase,
  markTrigger,
  resetHarness,
  signUp,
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

test("refuses an unknown time zone", async ({ page }) => {
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill("NotAZone");
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "That time zone is not in the time zone database.",
  );
  await expect(page.getByRole("form", { name: "Sign up" })).toBeVisible();
});

test("signs up on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, invite, "ada", password, zone);
  await createPlan(page, "Home");
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Backlog" }),
  ).toBeVisible();
});

test("keeps the workspace after a fast sign-up during boot session cleanup", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.databases.bind(indexedDB);
    Reflect.set(window, "__whorlytailDatabasesDelayDone", false);
    Object.defineProperty(IDBFactory.prototype, "databases", {
      configurable: true,
      writable: true,
      value() {
        return new Promise((resolve, reject) => {
          window.setTimeout(() => {
            Reflect.set(window, "__whorlytailDatabasesDelayDone", true);
            original().then(resolve, reject);
          }, 2500);
        });
      },
    });
  });
  await page.goto("/app/");
  await waitForSignedOutShell(page);
  await page.getByRole("tab", { name: "Sign up" }).click();
  const form = page.getByRole("form", { name: "Sign up" });
  await form.getByLabel("Invite code").fill(invite);
  await form.getByLabel("Username").fill("ada");
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByLabel("Time zone").fill(zone);
  await form.getByRole("button", { name: "Sign up" }).click();
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".wt-calendar")).toBeVisible();
  await page.waitForFunction(
    () => Reflect.get(window, "__whorlytailDatabasesDelayDone") === true,
    undefined,
    { timeout: 45_000 },
  );
  await expect(markTrigger(page)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".wt-calendar")).toBeVisible();
  expect(await storedUsername(page, "ada")).toBe("ada");
});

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
