import { expect, test } from "@playwright/test";
import { resetServer, signUpWithPlan } from "./account.ts";
import { PREVIEW_API_PREFIX, PREVIEW_PATH } from "./builds.ts";

const LIVE_PATH = `${PREVIEW_PATH}?api=live`;

test.beforeEach(async ({ request, baseURL }) => {
  await resetServer(request, baseURL);
});

test("a preview uses its own API only when asked", async ({
  page,
  baseURL,
}) => {
  await signUpWithPlan(page.request, baseURL, PREVIEW_API_PREFIX);
  const apiPaths: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") {
      apiPaths.push(new URL(request.url()).pathname);
    }
  });

  await page.goto(PREVIEW_PATH);
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
  expect(apiPaths).toEqual([]);

  await page.goto(LIVE_PATH);
  await expect(page.locator("[data-track-header]")).toHaveText(/Real plan/);
  await expect(page.getByText("Simulated server")).toHaveCount(0);
  expect(new Set(apiPaths)).toEqual(new Set([`${PREVIEW_API_PREFIX}/query`]));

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
