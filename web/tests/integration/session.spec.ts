import type { Locator, Page } from "@playwright/test";
import { z } from "zod";
import { expect, mockPwnedPasswords, test } from "../browser.ts";

const APP_PATH = "/app/";
const DATABASE = "whorlytail:/app/";
const USERNAME = "grace";
const EMAIL = "grace@example.com";
const PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "another long password";

const inviteSchema = z.object({ invite: z.string() });
const mailSchema = z.array(
  z.object({ kind: z.string(), to: z.string(), token: z.string() }),
);
const planListSchema = z.object({ result: z.array(z.unknown()) });

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function field(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true });
}

function tracks(page: Page): Locator {
  return page.locator("[data-track-header]");
}

function loginTab(page: Page): Locator {
  return page.getByRole("tab", { name: "Log in" });
}

async function signUp(page: Page): Promise<void> {
  const reset = await page.request.post("/__test/reset", { data: {} });
  const { invite } = inviteSchema.parse(await reset.json());
  await page.goto(APP_PATH);
  await page.getByRole("tab", { name: "Sign up" }).click();
  await field(page, "Username").fill(USERNAME);
  await field(page, "Email").fill(EMAIL);
  await field(page, "Password").fill(PASSWORD);
  await field(page, "Invite code").fill(invite);
  await button(page, "Create account").click();
  await expect(tracks(page)).toHaveCount(4);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
}

async function logIn(page: Page, password: string): Promise<void> {
  await field(page, "Username").fill(USERNAME);
  await field(page, "Password").fill(password);
  await button(page, "Log in").click();
}

async function signOut(page: Page): Promise<void> {
  await button(page, "Whorlytail").click();
  await button(page, "Sign out").click();
  await expect(loginTab(page)).toBeVisible();
}

async function mailedToken(page: Page, kind: string): Promise<string> {
  let token = "";
  await expect
    .poll(async () => {
      const response = await page.request.get("/__test/mail");
      const mail = mailSchema
        .parse(await response.json())
        .findLast((candidate) => candidate.kind === kind);
      token = mail?.token ?? "";
      return mail?.to;
    })
    .toBe(EMAIL);
  return token;
}

function storedText(page: Page): Promise<string> {
  return page.evaluate(
    (name) =>
      new Promise<string>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => {
          reject(new Error("Cannot open the client's database"));
        };
        request.onsuccess = () => {
          const { result } = request;
          const stores = [...result.objectStoreNames];
          const transaction = result.transaction(stores);
          const reads = stores.map((store) =>
            transaction.objectStore(store).getAll(),
          );
          transaction.oncomplete = () => {
            result.close();
            resolve(JSON.stringify(reads.flatMap((read) => read.result)));
          };
        };
      }),
    DATABASE,
  );
}

test("a new account starts with My Plan, once, on every device", async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page);
  await expect(tracks(page).first()).toContainText("My Plan");
  await expect(page.locator("[data-cycle-card]").first()).toBeVisible();

  const context = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
  });
  await mockPwnedPasswords(context);
  const other = await context.newPage();
  await other.goto(APP_PATH);
  await logIn(other, PASSWORD);
  await expect(tracks(other)).toHaveCount(4);
  const response = await other.request.post("/query", {
    data: { plans: { query: "listPlans" } },
    headers: { origin: baseURL ?? "" },
  });
  expect(planListSchema.parse(await response.json()).result).toHaveLength(1);
  await context.close();
});

test("the mailed links verify the email and reset the password", async ({
  page,
}) => {
  await signUp(page);
  await expect(page.getByText("Verification link sent to")).toContainText(
    EMAIL,
  );
  const firstToken = await mailedToken(page, "verifyEmail");
  await button(page, "Send a new link").click();
  await expect(page.getByText("New verification link sent to")).toContainText(
    EMAIL,
  );
  const resentToken = await mailedToken(page, "verifyEmail");
  expect(resentToken).not.toBe(firstToken);
  const verifyPath = `${APP_PATH}?verify=${resentToken}`;
  await page.goto(verifyPath);
  await expect(
    page.getByRole("heading", { name: "Email verified" }),
  ).toBeVisible();
  await page.goto(verifyPath);
  await expect(page.getByRole("alert")).toHaveText(
    "This link has expired or was already used.",
  );
  await button(page, "Continue").click();
  await expect(tracks(page)).toHaveCount(4);

  await signOut(page);
  await button(page, "Forgot password?").click();
  await field(page, "Username").fill(USERNAME);
  await button(page, "Send reset link").click();
  await expect(page.getByRole("status")).toContainText("a reset link");
  await page.goto(
    `${APP_PATH}?reset=${await mailedToken(page, "passwordReset")}`,
  );
  await field(page, "New password").fill(NEW_PASSWORD);
  await button(page, "Set password").click();
  await expect(
    page.getByRole("heading", { name: "Password changed" }),
  ).toBeVisible();
  await button(page, "Log in").click();
  await logIn(page, PASSWORD);
  await expect(page.getByRole("alert")).toHaveText(
    "Wrong username or password.",
  );
  await logIn(page, NEW_PASSWORD);
  await expect(tracks(page)).toHaveCount(4);
});

test("signing out ends the session and deletes the stored account", async ({
  page,
}) => {
  await signUp(page);
  expect(await storedText(page)).toContain(USERNAME);
  await signOut(page);
  expect(await storedText(page)).toBe("[]");
  expect(await page.context().cookies()).toEqual([]);
  await page.reload();
  await expect(loginTab(page)).toBeVisible();
});

test("a username with spaces and reserved characters gets its own plans", async ({
  page,
  baseURL,
}) => {
  const username = "Zoë @/%";
  const reset = await page.request.post("/__test/reset", { data: {} });
  const { invite } = inviteSchema.parse(await reset.json());
  await page.goto(APP_PATH);
  await page.getByRole("tab", { name: "Sign up" }).click();
  await field(page, "Username").fill(username);
  await field(page, "Email").fill(EMAIL);
  await field(page, "Password").fill(PASSWORD);
  await field(page, "Invite code").fill(invite);
  await button(page, "Create account").click();
  await expect(tracks(page)).toHaveCount(4);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);

  const response = await page.request.post("/query", {
    data: { plans: { query: "listPlans" } },
    headers: { origin: baseURL ?? "" },
  });
  const plans = planListSchema.parse(await response.json()).result;
  expect(plans).toHaveLength(1);
  expect(JSON.stringify(plans)).toContain(
    "whorlytail://Zo%C3%AB%20%40%2F%25@whorlytail.test/plan/",
  );

  await signOut(page);
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(PASSWORD);
  await button(page, "Log in").click();
  await expect(tracks(page)).toHaveCount(4);
});
