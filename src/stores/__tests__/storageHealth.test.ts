import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { cashuDb } from "src/stores/dexie";
import { useStorageHealthStore } from "src/stores/storageHealth";

beforeEach(async () => {
  setActivePinia(createPinia());
  localStorage.clear();
  await cashuDb.proofs.clear();
  await cashuDb.paymentHistory.clear();
  await cashuDb.ecashHistory.clear();
  vi.unstubAllGlobals();
});

describe("storage health store", () => {
  it("finds a cleared database and remembers the warning was closed", async () => {
    const s = useStorageHealthStore();
    await cashuDb.paymentHistory.put({ id: "r1", quote: "q" });
    await s.checkDatabase();
    expect(s.lostAt).toBe(0);
    expect(s.showLostWarning).toBe(false);
    await cashuDb.paymentHistory.clear();
    await s.checkDatabase();
    expect(s.lostAt).toBeGreaterThan(0);
    expect(s.showLostWarning).toBe(true);
    s.dismissLostWarning();
    expect(s.showLostWarning).toBe(false);
  });

  it("remembers History came back from the copy for this loss only", async () => {
    const s = useStorageHealthStore();
    s.noteRestored(0);
    expect(s.historyRestored).toBe(false);
    s.lostAt = 100;
    s.noteRestored(4);
    expect(s.historyRestored).toBe(true);
    expect(s.restoredRows).toBe(4);
    s.lostAt = 200; // a later loss
    expect(s.historyRestored).toBe(false);
  });

  it("keeps the last start with data and its storage status", async () => {
    vi.stubGlobal("navigator", { storage: { persisted: async () => false } });
    const s = useStorageHealthStore();
    await cashuDb.proofs.put({ secret: "s1", id: "k", amount: 1 } as any);
    await s.checkDatabase();
    expect(s.persisted).toBe(false);
    const seen = Number(localStorage.getItem("hashu.storage.seenAt"));
    expect(seen).toBeGreaterThan(0);
    await cashuDb.proofs.clear();
    await s.checkDatabase();
    expect(s.lostSince).toBe(seen);
    expect(s.lostPersisted).toBe("0");
    expect(s.lostAt).toBeGreaterThanOrEqual(seen);
  });

  it("reads and asks for persistent storage", async () => {
    let kept = false;
    vi.stubGlobal("navigator", {
      storage: {
        persisted: async () => kept,
        persist: async () => {
          kept = true;
          return true;
        },
      },
    });
    const s = useStorageHealthStore();
    await s.refreshPersisted();
    expect(s.persisted).toBe(false);
    await s.requestPersist();
    expect(s.persisted).toBe(true);
  });
});
