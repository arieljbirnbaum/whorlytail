import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, test, vi } from "vitest";
import { createIndexedDbReplicaStore } from "../../src/replica/indexedDbReplicaStore.ts";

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
