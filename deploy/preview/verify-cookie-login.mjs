#!/usr/bin/env node
// Cookie log-in against a live preview site and API, then write screenshots.
//   node verify-cookie-login.mjs SITE_URL API_ORIGIN USERNAME OUT_DIR
// Reads the account password as one line from stdin. Never prints it.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE =
  "usage: verify-cookie-login.mjs SITE_URL API_ORIGIN USERNAME OUT_DIR";

function die(message) {
  console.error(`verify-cookie-login.mjs: ${message}`);
  process.exit(1);
}

function originHost(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    die("API_ORIGIN must be an absolute https URL");
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) {
    die("API_ORIGIN must be https://host with no path, query, or fragment");
  }
  return url.host;
}

function readPasswordLine() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("error", reject);
    process.stdin.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (text.includes("\n") && text.indexOf("\n") !== text.length - 1) {
        die("password must be a single non-empty line on stdin");
      }
      const password = text.replace(/\n$/, "");
      if (password === "") {
        die("password must be a single non-empty line on stdin");
      }
      if (password.includes("\n")) {
        die("password must be a single non-empty line on stdin");
      }
      resolve(password);
    });
  });
}

async function main(argv) {
  const args = argv.slice(2);
  if (args.length !== 4) {
    die(USAGE);
  }
  const [siteUrl, apiOrigin, username, outDir] = args;
  if (!siteUrl.startsWith("https://")) {
    die("SITE_URL must be an https URL");
  }
  const apiHost = originHost(apiOrigin);
  if (username === "" || /[^a-z0-9._-]/.test(username)) {
    die("USERNAME must be a lowercase account name");
  }
  if (outDir === "") {
    die("OUT_DIR is required");
  }

  const password = await readPasswordLine();
  await mkdir(outDir, { recursive: true });

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    die("playwright is not installed (npm install playwright)");
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const apiCalls = [];
  page.on("response", (response) => {
    const url = response.url();
    if (!url.startsWith(apiOrigin)) {
      return;
    }
    apiCalls.push({
      path: url.slice(apiOrigin.length),
      status: response.status(),
    });
  });

  try {
    await page.goto(siteUrl, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForSelector("#login-form", { timeout: 30_000 });
    await page.locator('#login-form input[name="username"]').fill(username);
    await page.locator('#login-form input[name="password"]').fill(password);
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === `${apiOrigin}/rpc` &&
          response.request().method() === "POST",
        { timeout: 30_000 },
      ),
      page.locator('#login-form button[type="submit"]').click(),
    ]);

    await page.waitForFunction(
      (expected) => {
        const who = document.querySelector("#who");
        const workspace = document.querySelector("#workspace");
        const signedIn =
          who instanceof HTMLElement &&
          who.textContent === `Signed in as ${expected}`;
        const open =
          workspace instanceof HTMLElement && !workspace.hasAttribute("hidden");
        return signedIn && open;
      },
      username,
      { timeout: 30_000 },
    );

    const cookies = await context.cookies(`https://${apiHost}/`);
    const session = cookies.find((cookie) => cookie.name === "__Host-session");
    if (session === undefined) {
      die("log-in did not set an HttpOnly __Host-session cookie on the API host");
    }
    if (!session.httpOnly || !session.secure) {
      die("__Host-session must be HttpOnly and Secure");
    }
    if (session.path !== "/") {
      die("__Host-session must have Path=/");
    }

    const query = await page.evaluate(async (origin) => {
      const response = await fetch(`${origin}/query`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: { query: "account" } }),
      });
      const body = await response.json();
      return { status: response.status, body };
    }, apiOrigin);

    if (
      query.status !== 200 ||
      typeof query.body !== "object" ||
      query.body === null
    ) {
      die(`authenticated /query failed: HTTP ${query.status}`);
    }
    const profile = query.body.result;
    if (
      typeof profile !== "object" ||
      profile === null ||
      profile.username !== username
    ) {
      die("authenticated /query did not return the signed-in profile");
    }

    await page.screenshot({
      path: join(outDir, "seeded-login.png"),
      fullPage: false,
    });

    const demoPlan = page.locator("#plan-list button").filter({ hasText: "Demo" });
    if ((await demoPlan.count()) > 0) {
      await demoPlan.first().click();
      await page.waitForSelector("#plan-detail:not([hidden])", {
        timeout: 30_000,
      });
    }
    await page.screenshot({
      path: join(outDir, "cookie-verify.png"),
      fullPage: false,
    });

    const report = {
      ok: true,
      username,
      siteUrl,
      apiOrigin,
      cookie: {
        name: "__Host-session",
        host: apiHost,
        httpOnly: session.httpOnly,
        secure: session.secure,
        sameSite: session.sameSite,
        path: session.path,
        present: true,
      },
      query: {
        status: query.status,
        profileUsername: profile.username,
        timeZone: profile.timeZone,
        version: query.body.version,
      },
      apiCalls: apiCalls.filter(
        (call) => call.path === "/rpc" || call.path === "/query",
      ),
      screenshots: ["seeded-login.png", "cookie-verify.png"],
    };
    await writeFile(
      join(outDir, "report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    );
    console.log(`cookiePresent=true`);
    console.log(`queryStatus=${query.status}`);
    console.log(`profileUsername=${profile.username}`);
    console.log(`screenshot=seeded-login.png`);
    console.log(`screenshot=cookie-verify.png`);
  } finally {
    await browser.close();
  }
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] === thisFile) {
  main(process.argv).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    die(message);
  });
}
