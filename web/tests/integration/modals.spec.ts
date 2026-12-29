import { test } from "../browser.ts";
import { liveModalsPersist } from "../liveModals.ts";

test("modal edits reach the server", async ({ page, baseURL }) => {
  test.slow();
  await liveModalsPersist(page, baseURL ?? "", "/app/");
});
