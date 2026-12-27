import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { DEFAULT_PATH } from "./builds.ts";

const PLAN =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-00000000000a";

async function post(
  request: APIRequestContext,
  baseURL: string | undefined,
  path: string,
  data: unknown,
): Promise<void> {
  const response = await request.post(path, {
    data,
    headers: { origin: baseURL ?? "" },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

test.beforeEach(async ({ request, baseURL }) => {
  await post(request, baseURL, "/__test/reset", {});
});

async function signUpWithPlan(
  page: Page,
  baseURL: string | undefined,
): Promise<void> {
  const rpc = (data: unknown) => post(page.request, baseURL, "/rpc", data);
  await rpc({
    account: {
      command: "signUp",
      username: "ada",
      password: "correct horse battery",
      timeZone: "Europe/Berlin",
      invite: "test-invite",
      deliverSessionAs: "cookie",
    },
  });
  await rpc({
    plans: {
      command: "createPlan",
      plan: PLAN,
      name: "Real plan",
      idempotencyKey: "create",
      version: 0,
    },
  });
  await rpc({
    plan: {
      plan: PLAN,
      command: "addTrack",
      track: `${PLAN}/track/00000000-0000-4000-8000-00000000000b`,
      index: 0,
      idempotencyKey: "track",
      version: 0,
    },
  });
}

test("a signed-out client never shows sample plans", async ({ page }) => {
  await page.goto(DEFAULT_PATH);
  await expect(
    page.getByRole("button", { name: "Sign in to sync" }),
  ).toBeVisible();
  await expect(page.locator(".wt-skeleton-track").first()).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(0);
  await expect(page.getByText("Simulated server")).toHaveCount(0);
});

test("the client shows the server's plans and keeps them offline", async ({
  page,
  context,
  baseURL,
}) => {
  await signUpWithPlan(page, baseURL);
  await page.goto(DEFAULT_PATH);
  await expect(page.locator("[data-track-header]")).toHaveText(/Real plan/);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
  await context.setOffline(true);
  await expect(page.locator(".wt-sync-pill")).toContainText("Offline");
  await context.setOffline(false);
  await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
});

for (const { fault, text } of [
  { fault: "rateLimited", text: "Too many requests" },
  { fault: "serverBusy", text: "Server error" },
  { fault: "sessionExpired", text: "Sign in to sync" },
  { fault: "originNotAllowed", text: "Sync failed" },
]) {
  test(`stored plans stay while the server answers ${fault}`, async ({
    page,
    baseURL,
  }) => {
    await signUpWithPlan(page, baseURL);
    await page.goto(DEFAULT_PATH);
    await expect(page.locator("[data-track-header]")).toHaveCount(1);
    await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
    await post(page.request, baseURL, "/__test/arm", { fault });
    await page.reload();
    await expect(page.locator(".wt-sync-pill")).toContainText(text);
    await expect(page.locator("[data-track-header]")).toHaveCount(1);
  });
}
