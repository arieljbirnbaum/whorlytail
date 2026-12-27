import { expect, test } from "@playwright/test";
import { post, resetServer, signUpWithPlan } from "./account.ts";
import { DEFAULT_PATH } from "./builds.ts";

test.beforeEach(async ({ request, baseURL }) => {
  await resetServer(request, baseURL);
});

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
  await signUpWithPlan(page.request, baseURL, "");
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
    await signUpWithPlan(page.request, baseURL, "");
    await page.goto(DEFAULT_PATH);
    await expect(page.locator("[data-track-header]")).toHaveCount(1);
    await expect(page.locator(".wt-sync-pill")).toHaveCount(0);
    await post(page.request, baseURL, "/__test/arm", { fault });
    await page.reload();
    await expect(page.locator(".wt-sync-pill")).toContainText(text);
    await expect(page.locator("[data-track-header]")).toHaveCount(1);
  });
}
