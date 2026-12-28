import { expect, test } from "@playwright/test";
import { resetServer, signUpWithPlan } from "./account.ts";
import { PREVIEW_PATH } from "./builds.ts";

const LIVE_PATH = `${PREVIEW_PATH}?api=live`;

test.beforeEach(async ({ request, baseURL }) => {
  await resetServer(request, baseURL);
});

test("a preview uses the API on its own origin only when asked", async ({
  page,
  baseURL,
}) => {
  await signUpWithPlan(page.request, baseURL);
  const apiUrls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") {
      apiUrls.push(request.url());
    }
  });

  await page.goto(PREVIEW_PATH);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  expect(apiUrls).toEqual([]);

  await page.goto(LIVE_PATH);
  await expect(page.locator("[data-track-header]")).toHaveText(/Real plan/);
  await expect(page.getByText("Simulated server")).toHaveCount(0);
  expect(new Set(apiUrls)).toEqual(new Set([`${baseURL}/query`]));

  await page.goto(PREVIEW_PATH);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
});

test("a signed-out live preview shows no sample plans", async ({ page }) => {
  await page.goto(LIVE_PATH);
  await expect(
    page.getByRole("button", { name: "Sign in to sync" }),
  ).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(0);
});
