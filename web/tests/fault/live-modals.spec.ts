import { test } from "../browser.ts";
import { liveModalsPersist } from "../liveModals.ts";
import { PREVIEW_PATH } from "./builds.ts";

test("modal edits reach the server", async ({ page, baseURL }) => {
  test.slow();
  await liveModalsPersist(page, baseURL ?? "", `${PREVIEW_PATH}?api=live`);
});
