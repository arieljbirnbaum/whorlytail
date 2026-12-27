import { expect, test } from "@playwright/test";

test("preview calendar loads against the integration front", async ({
  page,
}) => {
  await page.goto("/app/");
  await expect(page.getByText("Whorlytail")).toBeVisible();
  await expect(page.locator("[data-track-header]")).toHaveCount(5);
});
