import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  disposeSession,
  enqueuePlanCreation,
  openNewSession,
  type SessionSink,
} from "../../src/app/session.ts";

const memory = new Map<string, string>();

const localStorageStub = {
  getItem(key: string): string | null {
    const value = memory.get(key);
    return value === undefined ? null : value;
  },
  setItem(key: string, value: string): void {
    memory.set(key, value);
  },
  removeItem(key: string): void {
    memory.delete(key);
  },
  clear(): void {
    memory.clear();
  },
  key(): string | null {
    return null;
  },
  get length(): number {
    return memory.size;
  },
};

Object.defineProperty(globalThis, "localStorage", {
  value: localStorageStub,
  configurable: true,
});

afterEach(() => {
  memory.clear();
});

test("dispose stops plan retry loops after a permanent session failure", async () => {
  let fetches = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (): Promise<Response> => {
    fetches += 1;
    return new Response(JSON.stringify({ error: { sessionExpired: {} } }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  };

  const session = openNewSession(
    { apiOrigin: "https://example.test", serverName: "whorlytail.test" },
    { username: "ada", timeZone: "Europe/Berlin" },
  );
  const sink: SessionSink = {
    changed: () => undefined,
    notice: () => undefined,
    ended: () => {
      void disposeSession(session).catch(() => undefined);
    },
    backlogRefused: () => undefined,
    loadFailed: () => undefined,
    loadSucceeded: () => undefined,
  };

  enqueuePlanCreation(session, sink, "Home");

  await waitFor(() => session.disposed);
  const afterDispose = fetches;
  await delay(80);
  assert.equal(session.disposed, true);
  assert.equal(session.planRunning, false);
  assert.equal(fetches, afterDispose);

  globalThis.fetch = originalFetch;
});

test("dispose marks the session before the cache wipe finishes", async () => {
  const session = openNewSession(
    { apiOrigin: "https://example.test", serverName: "whorlytail.test" },
    { username: "ada", timeZone: "Europe/Berlin" },
  );
  const wiping = disposeSession(session);
  assert.equal(session.disposed, true);
  await wiping.catch(() => undefined);
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  throw new Error("timed out");
}
