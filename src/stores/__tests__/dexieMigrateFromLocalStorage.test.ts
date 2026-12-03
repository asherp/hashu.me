// Moving proofs from the old localStorage wallet into IndexedDB: nothing to
// move, an empty list, and a real move (backup first, then clear the key).
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const backup = vi.hoisted(() => ({ exportWalletState: vi.fn(async () => {}) }));
vi.mock("src/stores/storage", () => ({ useStorageStore: () => backup }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const { useDexieStore, cashuDb } = await import("src/stores/dexie");

beforeEach(async () => {
  localStorage.clear();
  backup.exportWalletState.mockClear();
  await useDexieStore().deleteAllTables();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("migrating proofs to IndexedDB", () => {
  it("marks done when there is nothing to move", async () => {
    const dexie = useDexieStore();
    dexie.migratedToDexie = false;
    await dexie.migrateToDexie();
    expect(dexie.migratedToDexie).toBe(true);
    await dexie.migrateToDexie(); // already done: no-op

    dexie.migratedToDexie = false;
    localStorage.setItem("cashu.proofs", "[]");
    await dexie.migrateToDexie();
    expect(dexie.migratedToDexie).toBe(true);
    expect(backup.exportWalletState).not.toHaveBeenCalled();
  });

  it("backs up, moves the proofs and clears the old key", async () => {
    const dexie = useDexieStore();
    dexie.migratedToDexie = false;
    const proofs = [
      { id: "k", amount: 8, secret: "s1", C: "c", reserved: false },
      { id: "k", amount: 2, secret: "s2", C: "c", reserved: false },
    ];
    localStorage.setItem("cashu.proofs", JSON.stringify(proofs));
    await dexie.migrateToDexie();
    expect(backup.exportWalletState).toHaveBeenCalled();
    await vi.waitFor(async () => expect(await cashuDb.proofs.count()).toBe(2));
    expect(localStorage.getItem("cashu.proofs")).toBe(null);
    expect(dexie.migratedToDexie).toBe(true);
  });
});
