import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { z } from "zod";

const invite = "test-invite";
const password = "long-enough-password";
const nextPassword = "another-long-password";
const zone = "Europe/Berlin";

const stubMailMessageSchema = z.object({
  kind: z.string(),
  token: z.string(),
});
const stubMailSchema = z.array(stubMailMessageSchema);

test.beforeEach(async ({ page, request }) => {
  const reset = await request.post("/__test/reset");
  expect(reset.ok()).toBe(true);
  await page.context().clearCookies();
  await page.goto("/app/");
  await waitForSignedOutShell(page);
});

test("verifies email and resets password from the auth screen", async ({
  page,
  request,
}) => {
  await signUp(page, "ada");
  await page.getByRole("button", { name: "Account" }).click();
  const security = page.locator("#password-panel");
  await expect(security).toBeVisible();
  await security
    .getByRole("textbox", { name: "Email" })
    .fill("ada@example.com");
  await security.getByRole("button", { name: "Send confirmation" }).click();
  await expect(page.locator("#notice")).toContainText("confirmation link");

  const messages = await readStubMail(request);
  const verify = messages.find((item) => item.kind === "verifyEmail");
  expect(verify).toBeDefined();
  if (verify === undefined) return;

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible();
  await page.goto(`/app/?verify=${verify.token}`);
  await waitForSignedOutShell(page);
  await expect(page.locator("#notice")).toContainText("Email confirmed");

  await page.getByRole("button", { name: "Forgot password" }).click();
  await page.locator("#reset-request-form").getByLabel("Username").fill("ada");
  await page
    .locator("#reset-request-form")
    .getByRole("button", { name: "Send reset link" })
    .click();
  await expect(page.locator("#notice")).toContainText("verified email");

  const resetMessages = await readStubMail(request);
  const reset = resetMessages.find((item) => item.kind === "passwordReset");
  expect(reset).toBeDefined();
  if (reset === undefined) return;

  await page.goto(`/app/?reset=${reset.token}`);
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.locator("#reset-complete-form")).toBeVisible({
    timeout: 15_000,
  });
  await page
    .locator("#reset-complete-form")
    .getByLabel("New password")
    .fill(nextPassword);
  await page
    .locator("#reset-complete-form")
    .getByRole("button", { name: "Save new password" })
    .click();
  await expect(page.locator("#notice")).toContainText("Password updated");

  await page
    .getByRole("form", { name: "Log in" })
    .getByLabel("Username")
    .fill("ada");
  await page
    .getByRole("form", { name: "Log in" })
    .getByLabel("Password")
    .fill(nextPassword);
  await page
    .getByRole("form", { name: "Log in" })
    .getByRole("button", { name: "Log in" })
    .click();
  await expect(page.getByText("Signed in as ada")).toBeVisible();
});

async function readStubMail(
  request: APIRequestContext,
): Promise<ReadonlyArray<z.infer<typeof stubMailMessageSchema>>> {
  const response = await request.get("/__test/mail");
  expect(response.ok()).toBe(true);
  return stubMailSchema.parse(await response.json());
}

async function signUp(page: Page, username: string): Promise<void> {
  await page
    .getByRole("form", { name: "Sign up" })
    .getByLabel("Invite code")
    .fill(invite);
  await page
    .getByRole("form", { name: "Sign up" })
    .getByLabel("Username")
    .fill(username);
  await page
    .getByRole("form", { name: "Sign up" })
    .getByLabel("Password")
    .fill(password);
  await page
    .getByRole("form", { name: "Sign up" })
    .getByLabel("Time zone")
    .fill(zone);
  await page
    .getByRole("form", { name: "Sign up" })
    .getByRole("button", { name: "Sign up" })
    .click();
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible();
}

async function waitForSignedOutShell(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Whorlytail" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Log in" })).toBeVisible({
    timeout: 15_000,
  });
}
