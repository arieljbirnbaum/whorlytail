import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, test, vi } from "vitest";
import { createIndexedDbReplicaStore } from "../../src/replica/indexedDbReplicaStore.ts";
import type { OutboxEntry } from "../../src/replica/replica.ts";

type Open = (
  name: string,
  version: number,
  callbacks: { readonly blocked: () => void },
) => Promise<unknown>;

const { openDatabase } = vi.hoisted(() => ({ openDatabase: vi.fn<Open>() }));

vi.mock("idb", async (importOriginal) => {
  const idb = await importOriginal<typeof import("idb")>();
  openDatabase.mockImplementation(idb.openDB);
  return { ...idb, openDB: openDatabase };
});

const PROFILE = { username: "ada", timeZone: "UTC", email: null };

test("edits that cannot be read are counted and kept", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const store = createIndexedDbReplicaStore("unreadable");
  await store.activateAccount(PROFILE);

  const connection = await openDB("unreadable", 1);
  await connection.put("outbox", {
    account: "ada",
    value: { idempotencyKey: "from-another-version" },
  });
  await connection.put("conflicts", {
    account: "ada",
    value: { id: "from-another-version" },
  });

  expect(await store.load()).toMatchObject({
    outbox: [],
    conflicts: [],
    unreadableEditCount: 2,
  });
  expect(await connection.count("outbox")).toBe(1);
  expect(logged).toHaveBeenCalledTimes(2);
  connection.close();
  await store.close();
  logged.mockRestore();
});

async function rowCount(name: string): Promise<number> {
  const connection = await openDB(name);
  const counts = await Promise.all(
    [...connection.objectStoreNames].map((store) => connection.count(store)),
  );
  connection.close();
  return counts.reduce((total, count) => total + count, 0);
}

const EDIT: OutboxEntry = {
  idempotencyKey: "key",
  sequence: 1,
  enqueuedAtMs: 0,
  change: {
    scope: "plans",
    command: { command: "clearPlanTimeZone", plan: "plan" },
  },
};

test("clearing leaves no row in any store", async () => {
  const store = createIndexedDbReplicaStore("cleared");
  await store.activateAccount(PROFILE);
  await store.transact(() => [{ kind: "enqueue", entry: EDIT }]);
  expect(await rowCount("cleared")).toBeGreaterThan(0);
  expect(await store.clear()).toMatchObject({ account: null, outbox: [] });
  expect(await rowCount("cleared")).toBe(0);
  await store.close();
});

test("only another account loses the stored edits", async () => {
  const store = createIndexedDbReplicaStore("switched");
  await store.activateAccount(PROFILE);
  await store.transact(() => [{ kind: "enqueue", entry: EDIT }]);
  expect((await store.activateAccount(PROFILE)).outbox).toHaveLength(1);
  await store.activateAccount({ ...PROFILE, username: "eve" });
  expect((await store.activateAccount(PROFILE)).outbox).toEqual([]);
  await store.close();
});

test("storage held at an older version by another tab fails, then recovers", async () => {
  const held = await openDB("held", 1);
  const close = vi.spyOn(held, "close");
  openDatabase.mockImplementationOnce((_name, _version, callbacks) => {
    callbacks.blocked();
    return Promise.resolve(held);
  });
  const store = createIndexedDbReplicaStore("released");
  await expect(store.load()).rejects.toThrow("Another tab");
  await vi.waitFor(() => {
    expect(close).toHaveBeenCalledOnce();
  });
  expect((await store.activateAccount(PROFILE)).account?.username).toBe("ada");
  await store.close();
});
