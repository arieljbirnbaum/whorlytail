import { afterEach, describe, expect, test, vi } from "vitest";
import { profileQueryRequest } from "../../src/protocol/requests.ts";
import { createHttpConnection } from "../../src/protocol/transport.ts";

const NOW = Date.UTC(2026, 6, 15, 10);
const CONFIG = JSON.stringify({
  apiOrigin: "https://api.whorlytail.test",
  serverName: "whorlytail.test",
});

function serve(responses: readonly (() => Response)[]) {
  const pending = [...responses];
  const fetched: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    fetched.push(url);
    const respond = pending.shift();
    return respond === undefined
      ? Promise.reject(new TypeError("Failed to fetch"))
      : Promise.resolve(respond());
  });
  const { transport, serverName } = createHttpConnection(
    "/app/config.json",
    "page.whorlytail.test",
    () => NOW,
  );
  return {
    fetched,
    serverName,
    ask: () => transport("/query", profileQueryRequest(null)),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("host settings", () => {
  test("are read once and name the server", async () => {
    const { ask, fetched } = serve([
      () => new Response(CONFIG),
      () => new Response("{}"),
      () => new Response("{}"),
    ]);
    await ask();
    await ask();
    expect(fetched).toEqual([
      "/app/config.json",
      "https://api.whorlytail.test/query",
      "https://api.whorlytail.test/query",
    ]);
  });

  test.each([
    ["whorlytail.test", "whorlytail.test"],
    ["", "page.whorlytail.test"],
  ])("with the server name %o", async (configured, expected) => {
    const { ask, serverName } = serve([
      () =>
        new Response(JSON.stringify({ apiOrigin: "", serverName: configured })),
      () => new Response("{}"),
    ]);
    expect(serverName()).toBeNull();
    await ask();
    expect(serverName()).toBe(expected);
  });

  test.each([
    ["missing", () => new Response("Not found", { status: 404 })],
    ["another page", () => new Response("<html>")],
    ["incomplete", () => new Response('{"apiOrigin":""}')],
  ])(
    "that are %s are reported as such, then read again",
    async (_name, bad) => {
      const { ask, fetched } = serve([bad, () => new Response(CONFIG)]);
      expect(await ask()).toEqual({ kind: "misconfigured" });
      await ask();
      expect(fetched[1]).toBe("/app/config.json");
    },
  );

  test("that cannot be fetched count as a lost connection", async () => {
    expect(await serve([]).ask()).toEqual({ kind: "unreachable" });
  });
});

describe("Retry-After", () => {
  test.each([
    ["120", 120],
    ["Wed, 15 Jul 2026 10:00:30 GMT", 30],
    ["Wed, 15 Jul 2026 09:00:00 GMT", 0],
    ["soon", null],
  ])("%s", async (header, retryAfterSeconds) => {
    const { ask } = serve([
      () => new Response(CONFIG),
      () =>
        new Response("", { status: 503, headers: { "Retry-After": header } }),
    ]);
    expect(await ask()).toMatchObject({ status: 503, retryAfterSeconds });
  });
});
