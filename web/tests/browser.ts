import { createHash } from "node:crypto";
import { type BrowserContext, test as base } from "@playwright/test";

export { expect } from "@playwright/test";

export const PWNED_RANGE = "https://api.pwnedpasswords.com/range/**";

const EXPOSED = ["gatoconbotas"].map((password) =>
  createHash("sha1").update(password).digest("hex").toUpperCase(),
);

export async function mockPwnedPasswords(
  context: BrowserContext,
): Promise<void> {
  await context.route(PWNED_RANGE, async (route) => {
    const prefix = new URL(route.request().url()).pathname.split("/").pop();
    const body = EXPOSED.filter((hash) => hash.slice(0, 5) === prefix)
      .map((hash) => `${hash.slice(5)}:42`)
      .join("\r\n");
    await route.fulfill({
      status: 200,
      contentType: "text/plain",
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "Add-Padding",
        "access-control-allow-methods": "GET",
      },
      body,
    });
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await mockPwnedPasswords(context);
    await use(context);
  },
});
